import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('desktopStore', {
  read: (name: string): Promise<string | null> => ipcRenderer.invoke('store:read', name),
  write: (name: string, text: string): Promise<void> => ipcRenderer.invoke('store:write', name, text),
  remove: (name: string): Promise<void> => ipcRenderer.invoke('store:remove', name),
  onCloseRequest: (handler: () => Promise<void>): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, request: number) => { void handler().then(
      () => ipcRenderer.send('store:close-response', request, true),
      () => ipcRenderer.send('store:close-response', request, false),
    ); };
    ipcRenderer.on('store:close-request', listener);
    return () => ipcRenderer.removeListener('store:close-request', listener);
  },
  where: (): Promise<string> => ipcRenderer.invoke('store:where'),
});

contextBridge.exposeInMainWorld('desktopFiles', {
  pick: (accept: string, multiple: boolean, language: 'he' | 'en'): Promise<{ name: string; data: Uint8Array }[]> => ipcRenderer.invoke('files:pick', accept, multiple, language),
});

contextBridge.exposeInMainWorld('desktopUpdate', {
  version: (): Promise<string> => ipcRenderer.invoke('update:version'),
  install: (url: string): Promise<void> => ipcRenderer.invoke('update:install', url),
});

contextBridge.exposeInMainWorld('desktopCaspion', {
  choose: (language: 'he'|'en'):Promise<string|null> => ipcRenderer.invoke('caspion:choose',language),
  read: (token:string):Promise<string> => ipcRenderer.invoke('caspion:read',token),
  revoke: (token:string):Promise<void> => ipcRenderer.invoke('caspion:revoke',token),
});
