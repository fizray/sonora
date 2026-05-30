// synced-lyrics adapter — wraps the copied plugin tree (renderer/renderer.tsx,
// providers/, parsers/, store, components) into the standalone runtime's
// createPlugin shape. Romanization is stubbed (utils.tsx); the forbidden-header
// lyrics fetch goes through the Rust proxy via ctx.ipc.invoke('synced-lyrics:fetch').
import { createPlugin } from '../../runtime/plugin';
import { t } from '../../runtime/i18n';

import { renderer } from './renderer/index';
import type { SyncedLyricsPluginConfig } from './types';

const defaultConfig: SyncedLyricsPluginConfig = {
  enabled: false,
  preciseTiming: true,
  showLyricsEvenIfInexact: true,
  showTimeCodes: false,
  defaultTextString: '♪',
  lineEffect: 'fancy',
  romanization: false, // dropped in the Tauri build
};

export default createPlugin<SyncedLyricsPluginConfig>({
  id: 'synced-lyrics',
  name: () => t('plugins.synced-lyrics.name'),
  description: () => t('plugins.synced-lyrics.description'),
  config: defaultConfig,
  // The copied renderer object already implements start/onPlayerApiReady/etc.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  renderer: renderer as any,
});
