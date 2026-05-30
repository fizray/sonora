// Ambient shims for vendored/ported code that referenced Node/Electron globals.
// In the Tauri renderer these types aren't present; declare minimal stand-ins so
// strict tsc passes (the values are never used at runtime in the renderer).

declare namespace NodeJS {
  // Ported timer code uses NodeJS.Timeout; in the browser setInterval returns
  // number, so alias to that.
  type Timeout = ReturnType<typeof setInterval>;
}

// compat/types/contexts.ts + plugins.ts reference the Electron namespace/module
// for backend types that the renderer never executes. Minimal stand-ins.
declare namespace Electron {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type BrowserWindow = any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type NativeImage = any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type MenuItemConstructorOptions = any;
}

declare module 'electron' {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type BrowserWindow = any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type IpcMain = any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type IpcRenderer = any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type WebContents = any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export const ipcMain: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export const net: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export const nativeImage: any;
}
