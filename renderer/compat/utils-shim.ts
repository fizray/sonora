// Compat shim for `@/utils`, aliased for the copied synced-lyrics tree.
// createRenderer must preserve the properties type so `this.<prop>` resolves
// inside the lifecycle methods (the original binds `this` to the renderer obj).
/* eslint-disable @typescript-eslint/no-explicit-any */
export const createPlugin = <T>(def: T): T => def;

export const createRenderer = <Props, _Config = any>(
  renderer: Props &
    Record<string, any> &
    ThisType<Props & Record<string, any>>,
): Props & Record<string, any> => renderer as Props & Record<string, any>;

export const createBackend = <Props, _Config = any>(
  backend: Props &
    Record<string, any> &
    ThisType<Props & Record<string, any>>,
): Props & Record<string, any> => backend as Props & Record<string, any>;

export const LoggerPrefix = '[pear]';

