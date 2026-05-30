// Page globals installed by the Phase-1 bridge (src-tauri/src/bridge.js).
export {};

declare global {
  interface Window {
    mainConfig?: {
      get: (key: string) => unknown;
      set: (key: string, value: unknown) => Promise<void>;
      setPartial: (key: string, value: unknown) => Promise<void>;
      refresh: () => Promise<Record<string, unknown>>;
      plugins?: {
        getPlugins: () => Record<string, unknown>;
        isEnabled: (id: string) => Promise<boolean>;
        getOptions: (id: string) => unknown;
        setOptions: (
          id: string,
          options: unknown,
          exclude?: string[],
        ) => Promise<void>;
        enable: (id: string) => Promise<void>;
        disable: (id: string) => Promise<void>;
      };
    };
    ipcRenderer?: {
      on: (channel: string, listener: (...args: unknown[]) => void) => void;
      once: (channel: string, listener: (...args: unknown[]) => void) => void;
      off: (channel: string, listener: (...args: unknown[]) => void) => void;
      removeAllListeners: (channel: string) => void;
      send: (channel: string, ...args: unknown[]) => void;
      invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
    };
    electronIs?: {
      windows: () => boolean;
      macOS: () => boolean;
      osx: () => boolean;
      linux: () => boolean;
      dev: () => boolean;
    };
    __PEAR_CONFIG__?: Record<string, unknown>;
    __PEAR_DEV__?: boolean;
    __TAURI__?: {
      core?: {
        invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
      };
    };
  }
}
