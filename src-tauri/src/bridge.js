// Pear Desktop — Tauri bridge (Electron preload equivalent).
// Injected into the YT Music page via WebviewWindowBuilder.initialization_script,
// BEFORE page load. Recreates the window.* globals the renderer plugins expect.
//
// Design: config is hydrated synchronously from a JSON snapshot that Rust embeds
// just above this script (window.__PEAR_CONFIG__). Reads are sync against that
// cache; writes go async to Rust (invoke) for persistence, and also update the
// cache immediately so subsequent reads see the new value.
(function () {
  'use strict';

  // ---- Trusted Types (must run before YT's scripts) ----------------------
  // YT Music enforces Trusted Types: innerHTML / insertAdjacentHTML throw
  // unless a 'default' policy exists. Mirrors src/utils/trusted-types.ts.
  // Registered here (document-start) so plugin DOM writes (clock's Solid
  // render, precise-volume's HUD) are permitted. Identity passthrough.
  try {
    if (window.trustedTypes && window.trustedTypes.createPolicy) {
      // Only create 'default' once; createPolicy('default', …) throws if repeated.
      if (!window.__PEAR_TT_DEFAULT__) {
        window.__PEAR_TT_DEFAULT__ = window.trustedTypes.createPolicy('default', {
          createHTML: function (input) { return input; },
          createScript: function (input) { return input; },
          createScriptURL: function (input) { return input; },
        });
      }
    }
  } catch (e) {
    console.warn('[pear-bridge] trusted-types policy not installed:', e);
  }

  var invoke =
    (window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke) ||
    function () {
      return Promise.reject(new Error('Tauri invoke unavailable'));
    };
  var tauriEvent = window.__TAURI__ && window.__TAURI__.event;

  // ---- config cache (sync reads) ----------------------------------------
  var cache =
    window.__PEAR_CONFIG__ && typeof window.__PEAR_CONFIG__ === 'object'
      ? window.__PEAR_CONFIG__
      : {};

  function getPath(obj, key) {
    var parts = String(key).split('.');
    var cur = obj;
    for (var i = 0; i < parts.length; i++) {
      if (cur == null || typeof cur !== 'object') return undefined;
      cur = cur[parts[i]];
    }
    return cur;
  }

  function setPath(obj, key, value) {
    var parts = String(key).split('.');
    var cur = obj;
    for (var i = 0; i < parts.length - 1; i++) {
      if (typeof cur[parts[i]] !== 'object' || cur[parts[i]] == null) {
        cur[parts[i]] = {};
      }
      cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = value;
  }

  function deepMerge(target, patch) {
    if (typeof patch !== 'object' || patch == null) return patch;
    if (typeof target !== 'object' || target == null) target = {};
    for (var k in patch) {
      if (Object.prototype.hasOwnProperty.call(patch, k)) {
        target[k] =
          typeof patch[k] === 'object' && patch[k] != null
            ? deepMerge(target[k], patch[k])
            : patch[k];
      }
    }
    return target;
  }

  // ---- window.mainConfig (mirror of src/config + config/plugins) ---------
  var pluginsApi = {
    getPlugins: function () {
      return cache.plugins || {};
    },
    isEnabled: function (id) {
      var p = (cache.plugins || {})[id];
      return Promise.resolve(!!(p && p.enabled));
    },
    getOptions: function (id) {
      return (cache.plugins || {})[id];
    },
    setOptions: function (id, options, exclude) {
      exclude = exclude || ['enabled'];
      var copy = Object.assign({}, options);
      exclude.forEach(function (key) {
        delete copy[key];
      });
      cache.plugins = cache.plugins || {};
      cache.plugins[id] = Object.assign({}, cache.plugins[id], copy);
      return invoke('set_plugin_config', { id: id, partial: copy });
    },
    setMenuOptions: function (id, options, exclude) {
      return pluginsApi.setOptions(id, options, exclude);
    },
    enable: function (id) {
      cache.plugins = cache.plugins || {};
      cache.plugins[id] = Object.assign({}, cache.plugins[id], { enabled: true });
      return invoke('set_plugin_config', { id: id, partial: { enabled: true } });
    },
    disable: function (id) {
      cache.plugins = cache.plugins || {};
      cache.plugins[id] = Object.assign({}, cache.plugins[id], { enabled: false });
      return invoke('set_plugin_config', { id: id, partial: { enabled: false } });
    },
  };

  window.mainConfig = {
    get: function (key) {
      return getPath(cache, key);
    },
    set: function (key, value) {
      setPath(cache, key, value);
      return invoke('set_config', { key: key, value: value });
    },
    setPartial: function (key, value) {
      var existing = getPath(cache, key);
      var merged = deepMerge(
        typeof existing === 'object' && existing != null ? existing : {},
        value
      );
      setPath(cache, key, merged);
      return invoke('set_config', { key: key, value: merged });
    },
    // Reconcile the cache with Rust's LIVE config. The embedded __PEAR_CONFIG__
    // snapshot is frozen at app-launch, so after a reload it's stale (a plugin
    // disabled last session would re-appear enabled). Call this at bootstrap
    // before reading enablement. Mutates `cache` in place so existing closures
    // (pluginsApi) keep seeing the updated object.
    refresh: function () {
      return invoke('get_config')
        .then(function (live) {
          if (live && typeof live === 'object') {
            Object.keys(cache).forEach(function (k) { delete cache[k]; });
            Object.keys(live).forEach(function (k) { cache[k] = live[k]; });
          }
          return cache;
        })
        .catch(function (e) {
          console.warn('[pear-bridge] config refresh failed:', e);
          return cache;
        });
    },
    plugins: pluginsApi,
  };

  // ---- window.ipcRenderer (event bus over Tauri events) ------------------
  // Channels are mapped to Tauri events of the same name. Rust emits to the
  // page; the page sends to Rust via invoke('ipc_send', {channel, args}).
  var listeners = {}; // channel -> [ {cb, unlisten} ]

  function on(channel, cb) {
    if (!tauriEvent) return;
    var entry = { cb: cb, unlisten: null };
    listeners[channel] = listeners[channel] || [];
    listeners[channel].push(entry);
    tauriEvent
      .listen(channel, function (evt) {
        // Electron signature is (event, ...args); payload carries the args array.
        var args = evt && evt.payload && evt.payload.args ? evt.payload.args : [];
        cb.apply(null, [{ channel: channel }].concat(args));
      })
      .then(function (un) {
        entry.unlisten = un;
      });
  }

  window.ipcRenderer = {
    on: on,
    once: function (channel, cb) {
      var wrapped = function () {
        off(channel, wrapped);
        return cb.apply(null, arguments);
      };
      on(channel, wrapped);
    },
    off: off,
    removeListener: off,
    removeAllListeners: function (channel) {
      (listeners[channel] || []).forEach(function (e) {
        if (e.unlisten) e.unlisten();
      });
      listeners[channel] = [];
    },
    send: function (channel) {
      var args = Array.prototype.slice.call(arguments, 1);
      // In-page loopback: the song-info pipeline (and other renderer-side
      // producers) run in the page, so same-channel on() listeners must hear
      // send() locally. Electron delivered these via main→renderer; here the
      // producer is renderer-side, so we dispatch locally AND forward to Rust
      // (for native consumers like discord/scrobbler). Rust re-emits under a
      // `from-page::` prefix, so there's no double-fire.
      var local = listeners[channel] || [];
      for (var i = 0; i < local.length; i++) {
        try {
          local[i].cb.apply(null, [{ channel: channel }].concat(args));
        } catch (e) {
          console.error('[pear-bridge] local listener error on ' + channel, e);
        }
      }
      return invoke('ipc_send', { channel: channel, args: args });
    },
    invoke: function (channel) {
      var args = Array.prototype.slice.call(arguments, 1);
      return invoke('ipc_invoke', { channel: channel, args: args });
    },
    sendSync: function () {
      // No sync IPC in Tauri; callers that need this must be reworked.
      console.warn('[pear-bridge] sendSync is not supported on Tauri:', arguments[0]);
      return undefined;
    },
  };

  function off(channel, cb) {
    var arr = listeners[channel] || [];
    for (var i = arr.length - 1; i >= 0; i--) {
      if (arr[i].cb === cb) {
        if (arr[i].unlisten) arr[i].unlisten();
        arr.splice(i, 1);
      }
    }
  }

  // ---- window.electronIs (platform helpers; Windows target) --------------
  var ua = navigator.userAgent;
  window.electronIs = {
    windows: function () {
      return /Windows/i.test(ua);
    },
    macOS: function () {
      return /Macintosh|Mac OS/i.test(ua);
    },
    osx: function () {
      return /Macintosh|Mac OS/i.test(ua);
    },
    linux: function () {
      return /Linux/i.test(ua) && !/Android/i.test(ua);
    },
    dev: function () {
      return !!window.__PEAR_DEV__;
    },
  };

  // reload helper
  window.reload = function () {
    return invoke('ipc_send', { channel: 'peard:reload', args: [] });
  };
})();
