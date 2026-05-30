// Minimal in-page settings panel (replaces the Electron native menu, which
// doesn't exist on a remote-page Tauri webview). Injects a floating gear button;
// clicking it opens an overlay listing the bundled plugins with enable toggles.
// Toggles persist via the Phase-1 bridge (window.mainConfig.plugins) and apply
// on reload (honest restartNeeded semantics — hot start/stop can come later).
import type { AnyPluginDef } from './plugin';

/** A plugin shown in the panel — either a renderer PluginDef or a native one
 *  (discord/scrobbler) that lives in Rust and has no renderer entry. */
export interface PanelPlugin {
  id: string;
  name: string;
  defaultEnabled: boolean;
}

const PANEL_ID = 'pear-settings-panel';
const BTN_ID = 'pear-settings-btn';

const css = `
#${BTN_ID} {
  position: fixed; bottom: 16px; right: 16px; z-index: 2147483646;
  width: 44px; height: 44px; border-radius: 50%; border: none;
  background: #f03; color: #fff; font-size: 20px; cursor: pointer;
  box-shadow: 0 2px 8px rgba(0,0,0,.4);
}
#${PANEL_ID} {
  position: fixed; bottom: 70px; right: 16px; z-index: 2147483646;
  width: 280px; max-height: 60vh; overflow-y: auto;
  background: #212121; color: #fff; border-radius: 10px; padding: 12px 14px;
  box-shadow: 0 4px 16px rgba(0,0,0,.5); font: 13px system-ui;
  display: none;
}
#${PANEL_ID}.open { display: block; }
#${PANEL_ID} h3 { margin: 0 0 8px; font-size: 14px; }
#${PANEL_ID} .pear-row {
  display: flex; align-items: center; justify-content: space-between;
  padding: 6px 0; border-bottom: 1px solid #333;
}
#${PANEL_ID} .pear-row:last-child { border-bottom: none; }
#${PANEL_ID} .pear-name { flex: 1; margin-right: 8px; }
#${PANEL_ID} .pear-hint { color: #aaa; font-size: 11px; margin-top: 8px; }
#${PANEL_ID} input[type=checkbox] { width: 16px; height: 16px; cursor: pointer; }
`;

export function mountSettingsPanel(
  rendererPlugins: AnyPluginDef[],
  nativePlugins: PanelPlugin[] = [],
): void {
  if (document.getElementById(BTN_ID)) return;

  // Unify renderer + native plugins into one list for the toggle rows.
  const allPlugins: PanelPlugin[] = [
    ...rendererPlugins.map((p) => ({
      id: p.id,
      name: p.name(),
      defaultEnabled: p.config.enabled,
    })),
    ...nativePlugins,
  ];

  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  const btn = document.createElement('button');
  btn.id = BTN_ID;
  btn.textContent = '⚙';
  btn.title = 'Pear settings';

  const panel = document.createElement('div');
  panel.id = PANEL_ID;

  const heading = document.createElement('h3');
  heading.textContent = 'Pear plugins';
  panel.appendChild(heading);

  for (const p of allPlugins) {
    const stored = window.mainConfig?.plugins?.getOptions?.(p.id) as
      | { enabled?: boolean }
      | undefined;
    const enabled = stored?.enabled ?? p.defaultEnabled;

    const row = document.createElement('div');
    row.className = 'pear-row';

    const name = document.createElement('span');
    name.className = 'pear-name';
    name.textContent = p.name;

    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.checked = !!enabled;
    toggle.addEventListener('change', () => {
      if (toggle.checked) window.mainConfig?.plugins?.enable?.(p.id);
      else window.mainConfig?.plugins?.disable?.(p.id);
      hint.textContent = 'Changed — reload to apply.';
    });

    row.appendChild(name);
    row.appendChild(toggle);
    panel.appendChild(row);
  }

  // Scrobbler (Last.fm) credentials — the toggle alone can't capture these.
  if (allPlugins.some((p) => p.id === 'scrobbler')) {
    mountScrobblerSection(panel, () => {
      hint.textContent = 'Changed — reload to apply.';
    });
  }

  const hint = document.createElement('div');
  hint.className = 'pear-hint';
  hint.textContent = 'Toggle a plugin, then reload (Ctrl+R) to apply.';
  panel.appendChild(hint);

  btn.addEventListener('click', () => panel.classList.toggle('open'));

  document.body.appendChild(btn);
  document.body.appendChild(panel);
  console.log('[pear] settings panel mounted');
}

// Last.fm credentials block: apiKey + secret inputs (persisted to
// plugins.scrobbler.scrobblers.lastfm via the bridge) and a Connect button that
// runs the Rust OAuth command (scrobbler_lastfm_connect).
function mountScrobblerSection(panel: HTMLElement, onChange: () => void): void {
  const lastfm =
    ((window.mainConfig?.get('plugins.scrobbler.scrobblers.lastfm') as
      | Record<string, unknown>
      | undefined) ?? {});

  const wrap = document.createElement('div');
  wrap.style.cssText = 'margin-top:10px;padding-top:8px;border-top:1px solid #444;';

  const heading = document.createElement('div');
  heading.textContent = 'Last.fm credentials';
  heading.style.cssText = 'font-weight:600;margin-bottom:6px;';
  wrap.appendChild(heading);

  const mkInput = (label: string, key: string, value: string) => {
    const l = document.createElement('label');
    l.style.cssText = 'display:block;margin:4px 0;';
    l.textContent = label;
    const input = document.createElement('input');
    input.type = 'text';
    input.value = value;
    input.style.cssText =
      'width:100%;box-sizing:border-box;margin-top:2px;background:#111;color:#fff;border:1px solid #444;border-radius:4px;padding:4px;';
    input.addEventListener('change', () => {
      window.mainConfig?.set(
        `plugins.scrobbler.scrobblers.lastfm.${key}`,
        input.value.trim(),
      );
      onChange();
    });
    l.appendChild(input);
    wrap.appendChild(l);
  };

  mkInput('API key', 'apiKey', String(lastfm.apiKey ?? ''));
  mkInput('Shared secret', 'secret', String(lastfm.secret ?? ''));

  const status = document.createElement('div');
  status.className = 'pear-hint';
  status.textContent = lastfm.sessionKey
    ? '✅ Connected to Last.fm'
    : 'Not connected.';

  const connectBtn = document.createElement('button');
  connectBtn.textContent = 'Connect Last.fm';
  connectBtn.style.cssText =
    'margin-top:6px;background:#f03;color:#fff;border:none;border-radius:4px;padding:6px 10px;cursor:pointer;';
  connectBtn.addEventListener('click', () => {
    status.textContent = 'Opening Last.fm… approve in the popup window.';
    // Direct Tauri command (not a routed ipc channel) — call via the global.
    const tauriInvoke = window.__TAURI__?.core?.invoke;
    if (!tauriInvoke) {
      status.textContent = 'Tauri invoke unavailable.';
      return;
    }
    tauriInvoke('scrobbler_lastfm_connect')
      .then(() => {
        status.textContent = '✅ Connected to Last.fm';
      })
      .catch((err: unknown) => {
        status.textContent = `Connect failed: ${String(err)}`;
      });
  });

  wrap.appendChild(connectBtn);
  wrap.appendChild(status);
  panel.appendChild(wrap);
}
