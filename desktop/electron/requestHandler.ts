export type RegisterRequest = (
  channel: string,
  handle: (event: Electron.IpcMainInvokeEvent, ...args: unknown[]) => unknown,
) => void;
