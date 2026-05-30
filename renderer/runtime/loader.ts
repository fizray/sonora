// Renderer plugin loader for the Tauri build. Bridges ported plugins to the
// Phase-1 page globals (window.mainConfig / window.ipcRenderer) and drives
// their lifecycle, mirroring src/loader/renderer.ts + src/renderer.ts (the
// #movie_player wait + onPlayerApiReady dispatch).
import type {
  AnyPluginDef,
  MusicPlayer,
  PluginConfig,
  PluginDef,
  RendererContext,
  RendererLifecycle,
} from './plugin';
import { setupSongInfo } from './song-info';

const loaded = new Map<string, AnyPluginDef>();

function createContext<Config extends PluginConfig>(
  def: PluginDef<Config>,
): RendererContext<Config> {
  return {
    getConfig: async () => {
      const stored = window.mainConfig?.plugins?.getOptions?.(def.id) as
        | Partial<Config>
        | undefined;
      return { ...def.config, ...(stored ?? {}) } as Config;
    },
    setConfig: async (partial) => {
      await window.mainConfig?.plugins?.setOptions?.(def.id, partial);
    },
    ipc: {
      send: (channel, ...args) => window.ipcRenderer?.send(channel, ...args),
      invoke: (channel, ...args) =>
        window.ipcRenderer?.invoke(channel, ...args) ?? Promise.resolve(undefined),
      // Strip the leading synthetic event arg so plugin listeners receive just
      // the data args (mirrors src/loader/renderer.ts createContext: the bridge
      // calls back as (eventObj, ...args), Electron plugins expect (...args)).
      on: (channel, listener) =>
        window.ipcRenderer?.on(channel, (_event: unknown, ...args: unknown[]) =>
          listener(...args),
        ),
      removeAllListeners: (channel) =>
        window.ipcRenderer?.removeAllListeners(channel),
    },
  };
}

function injectStylesheets(def: AnyPluginDef): void {
  if (!def.stylesheets?.length) return;
  for (const css of def.stylesheets) {
    const el = document.createElement('style');
    el.id = `plugin-style-${def.id}`;
    el.textContent = css;
    document.head.appendChild(el);
  }
}

function lifecycle(def: AnyPluginDef): RendererLifecycle<PluginConfig> | null {
  if (!def.renderer) return null;
  if (typeof def.renderer === 'function') return { start: def.renderer };
  return def.renderer as RendererLifecycle<PluginConfig>;
}

async function startPlugin(def: AnyPluginDef): Promise<void> {
  const enabled =
    (window.mainConfig?.plugins?.getOptions?.(def.id) as PluginConfig | undefined)
      ?.enabled ?? def.config.enabled;
  if (!enabled) return;

  injectStylesheets(def);
  const life = lifecycle(def);
  const ctx = createContext(def);
  // Pre-start breadcrumb: a native renderer crash (STATUS_BREAKPOINT) can't be
  // caught by try/catch, so the last "starting" line printed identifies the culprit.
  console.log(`[pear] starting plugin: ${def.id} …`);
  try {
    await life?.start?.call(life, ctx);
    loaded.set(def.id, def);
    // Re-dispatch config changes to onConfigChange.
    window.ipcRenderer?.on('config-changed', (id: unknown, cfg: unknown) => {
      if (id === def.id) life?.onConfigChange?.call(life, cfg as PluginConfig);
    });
    console.log(`[pear] renderer plugin started: ${def.id}`);
  } catch (err) {
    console.error(`[pear] plugin ${def.id} start failed:`, err);
  }
}

function waitForPlayerApi(): Promise<MusicPlayer> {
  return new Promise((resolve) => {
    const existing = document.querySelector<MusicPlayer>('#movie_player');
    if (existing) return resolve(existing);
    const obs = new MutationObserver(() => {
      const api = document.querySelector<MusicPlayer>('#movie_player');
      if (api) {
        obs.disconnect();
        resolve(api);
      }
    });
    obs.observe(document.documentElement, { childList: true, subtree: true });
  });
}

export async function loadAll(defs: AnyPluginDef[]): Promise<void> {
  for (const def of defs) await startPlugin(def);

  const api = await waitForPlayerApi();

  // Shared audio plumbing (mirrors src/renderer.ts): build one AudioContext +
  // MediaElementSource off the <video> and dispatch peard:audio-can-play, which
  // audio-compressor (and similar) listen for.
  setupSharedAudio();

  // Song-info pipeline: extracts the current track and pushes SongInfo to Rust
  // (Discord/scrobbler) + local consumers (synced-lyrics). Runs once.
  try {
    setupSongInfo(api);
  } catch (err) {
    console.error('[pear] song-info setup failed:', err);
  }

  for (const def of loaded.values()) {
    const life = lifecycle(def);
    if (life?.onPlayerApiReady) {
      try {
        await life.onPlayerApiReady.call(life, api, createContext(def));
      } catch (err) {
        console.error(`[pear] plugin ${def.id} onPlayerApiReady failed:`, err);
      }
    }
  }
}

function setupSharedAudio(): void {
  const video = document.querySelector('video');
  if (!video) return;

  let audioContext: AudioContext;
  let audioSource: MediaElementAudioSourceNode;
  try {
    audioContext = new AudioContext();
    audioSource = audioContext.createMediaElementSource(video);
    audioSource.connect(audioContext.destination);
  } catch (err) {
    console.error('[pear] shared audio setup failed:', err);
    return;
  }

  const dispatch = () => {
    document.dispatchEvent(
      new CustomEvent('peard:audio-can-play', {
        detail: { audioContext, audioSource },
      }),
    );
  };

  if (video.readyState >= 4) dispatch();
  video.addEventListener(
    'loadstart',
    () => video.addEventListener('canplaythrough', dispatch, { once: true }),
    { passive: true },
  );
}
