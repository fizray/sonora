// Renderer bundle entry. Built by Vite into a single IIFE that the Tauri
// init-script injects into the YT Music page after the bridge is installed.
// Mirrors the role of src/renderer.ts in the Electron app.
import { loadAll } from './runtime/loader';
import { mountSettingsPanel } from './runtime/settings-panel';
import type { AnyPluginDef } from './runtime/plugin';

import clock from './plugins/clock';
import compactSidebar from './plugins/compact-sidebar';
import exponentialVolume from './plugins/exponential-volume';
import performanceImprovement from './plugins/performance-improvement';
import audioCompressor from './plugins/audio-compressor';
import albumColorTheme from './plugins/album-color-theme';
import ambientMode from './plugins/ambient-mode';
import preciseVolume from './plugins/precise-volume';

const plugins: AnyPluginDef[] = [
  performanceImprovement,
  audioCompressor,
  exponentialVolume,
  preciseVolume,
  albumColorTheme,
  ambientMode,
  clock,
  compactSidebar,
];

declare global {
  interface Window {
    __PEAR_PLUGINS_LOADED__?: string[];
    __PEAR_RENDERER_BOOTED__?: boolean;
  }
}

async function bootstrap() {
  // Reconcile the cache with Rust's LIVE config first — the embedded snapshot is
  // frozen at app-launch, so without this a plugin disabled last session would
  // re-enable itself on reload.
  await window.mainConfig?.refresh?.();

  // First-run default only: enable a bundled plugin solely when it has NO stored
  // preference yet. A user's explicit enable/disable (now present after refresh)
  // is respected — this is what makes panel toggles persist across reloads.
  for (const p of plugins) {
    const existing = window.mainConfig?.plugins?.getOptions?.(p.id) as
      | { enabled?: boolean }
      | undefined;
    if (!existing || existing.enabled === undefined) {
      window.mainConfig?.plugins?.enable?.(p.id);
    }
  }

  console.log(
    `[pear] renderer bundle booting; loading ${plugins.length} plugins:`,
    plugins.map((p) => p.id).join(', '),
  );

  loadAll(plugins)
    .then(() => {
      window.__PEAR_PLUGINS_LOADED__ = plugins.map((p) => p.id);
      console.log(
        `[pear] ✅ all ${plugins.length} plugins processed (enabled ones started)`,
      );
    })
    .catch((err) => {
      console.error('[pear] renderer loadAll failed:', err);
    });

  // In-page settings panel (replaces the Electron native menu). Native (Rust)
  // plugins have no renderer entry, so they're listed explicitly here.
  try {
    mountSettingsPanel(plugins, [
      { id: 'discord', name: 'Discord Rich Presence', defaultEnabled: false },
      { id: 'scrobbler', name: 'Scrobbler (Last.fm)', defaultEnabled: false },
    ]);
  } catch (err) {
    console.error('[pear] settings panel mount failed:', err);
  }
}

// GUARDS — the bundle is injected as a Tauri initialization_script, which runs
// at document-start in EVERY frame (main page + ad/sign-in iframes) and on every
// navigation. Without these guards the heavy plugin code (global monkeypatching
// in performance-improvement, addEventListener override in precise-volume) runs
// in cross-origin frames before YT Music loads, crashing the renderer
// (STATUS_BREAKPOINT). Run only: (1) in the top frame, (2) once, (3) on the real
// YT Music origin, (4) after the bridge is present and the DOM exists.
function guardedStart() {
  // (1) top frame only — never in iframes
  if (window.top !== window.self) return;
  // (2) once only
  if (window.__PEAR_RENDERER_BOOTED__) return;
  // (3) only on the music.youtube.com document (not auth popups etc.)
  if (!/(^|\.)music\.youtube\.com$/.test(location.hostname)) return;
  // (4) bridge must have installed its globals
  if (!window.mainConfig || !window.ipcRenderer) {
    console.warn('[pear] bridge not ready; skipping renderer boot');
    return;
  }
  window.__PEAR_RENDERER_BOOTED__ = true;
  bootstrap().catch((err) => {
    console.error('[pear] bootstrap failed:', err);
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', guardedStart, { once: true });
} else {
  guardedStart();
}


