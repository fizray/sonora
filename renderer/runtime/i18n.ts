// i18n shim. The full app loads i18next with ~1.8MB of resources; for the
// Tauri renderer bundle we defer to window.i18n.t when present (set up by the
// host), else echo the key. Keeps plugin call sites (`t('plugins.x.name')`)
// unchanged without bundling every locale.
declare global {
  interface Window {
    i18n?: { t: (key: string, opts?: Record<string, unknown>) => string };
  }
}

export const t = (key: string, opts?: Record<string, unknown>): string => {
  if (window.i18n?.t) return window.i18n.t(key, opts);
  return key;
};
