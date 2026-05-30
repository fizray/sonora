// Standalone renderer-plugin runtime for the Tauri build.
// Mirrors the subset of src/utils + src/types/contexts + src/i18n that the
// ported renderer plugins actually use, without dragging in electron-vite,
// @electron/* types, or the backend/preload lifecycle machinery.

export interface PluginConfig {
  enabled: boolean;
}

/** Heterogeneous plugin collection type. Each plugin is strongly typed via its
 *  own Config generic; the loader array holds the loosened form. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyPluginDef = PluginDef<any>;

export interface RendererContext<Config extends PluginConfig> {
  getConfig: () => Promise<Config>;
  setConfig: (partial: Partial<Omit<Config, 'enabled'>>) => Promise<void>;
  ipc: {
    send: (channel: string, ...args: unknown[]) => void;
    invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
    on: (channel: string, listener: (...args: unknown[]) => void) => void;
    removeAllListeners: (channel: string) => void;
  };
}

// Minimal MusicPlayer surface used by renderer hooks (the YT Music #movie_player).
export type MusicPlayer = Element & {
  playVideo: () => void;
  pauseVideo: () => void;
  getPlayerState: () => number;
  getVolume: () => number;
  setVolume: (v: number) => void;
  seekTo: (t: number) => void;
  seekBy: (t: number) => void;
  [key: string]: unknown;
};

// Lifecycle methods are invoked with `this` bound to the lifecycle object
// itself (mirrors src/utils startPlugin), so plugins can stash state on `this`.
// Typed as `any` to permit those arbitrary members, matching the original contract.
/* eslint-disable @typescript-eslint/no-explicit-any */
type LifecycleFn<Ctx> = (this: any, ctx: Ctx) => void | Promise<void>;

export interface RendererLifecycle<Config extends PluginConfig> {
  start?: LifecycleFn<RendererContext<Config>>;
  stop?: LifecycleFn<RendererContext<Config>>;
  onConfigChange?: (this: any, newConfig: Config) => void | Promise<void>;
  onPlayerApiReady?: (
    this: any,
    api: MusicPlayer,
    ctx: RendererContext<Config>,
  ) => void | Promise<void>;
  [key: string]: unknown;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export interface PluginDef<Config extends PluginConfig = PluginConfig> {
  id: string;
  name: () => string;
  description?: () => string;
  config: Config;
  stylesheets?: string[];
  renderer?: RendererLifecycle<Config> | LifecycleFn<RendererContext<Config>>;
}

/** Identity helper mirroring src/utils createPlugin (build-time typing only). */
export const createPlugin = <Config extends PluginConfig>(
  def: PluginDef<Config>,
): PluginDef<Config> => def;
