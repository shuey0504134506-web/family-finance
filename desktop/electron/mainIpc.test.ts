import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

const host = {
  handle: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
  callbacks: new Map<string, (...args: unknown[]) => void>(),
  showOpenDialog: vi.fn(),
  showSaveDialog: vi.fn(),
  fetch: vi.fn(),
  openPath: vi.fn(),
  userData: '',
  window: undefined as undefined | {
    webContents: { mainFrame: { url: string; frameTreeNodeId: number; detached: boolean }; send: ReturnType<typeof vi.fn> };
    requestClose: () => void;
    closes: number;
  },
};

vi.doMock('electron', () => {
  class FakeWindow extends EventEmitter {
    webContents = Object.assign(new EventEmitter(), {
      setWindowOpenHandler: vi.fn(),
      mainFrame: { url: '', frameTreeNodeId: 1, detached: false },
      send: vi.fn(),
    });
    closes = 0;
    constructor() {
      super();
      host.window = this;
    }
    static fromWebContents(sender: unknown) {
      return host.window?.webContents === sender ? host.window : null;
    }
    async loadFile(file: string) {
      this.webContents.mainFrame.url = pathToFileURL(file).href;
    }
    requestClose() {
      this.emit('close', { preventDefault: vi.fn() });
    }
    close() {
      this.closes++;
    }
  }
  return {
    app: {
      getPath: () => host.userData,
      getVersion: () => '1.0.0',
      requestSingleInstanceLock: () => true,
      whenReady: async () => undefined,
      on: vi.fn(),
      quit: vi.fn(),
    },
    BrowserWindow: FakeWindow,
    ipcMain: {
      handle: (name: string, fn: (event: unknown, ...args: unknown[]) => unknown) => host.handle.set(name, fn),
      on: (name: string, fn: (...args: unknown[]) => void) => host.callbacks.set(name, fn),
      removeListener: (name: string) => host.callbacks.delete(name),
    },
    dialog: { showOpenDialog: host.showOpenDialog, showSaveDialog: host.showSaveDialog, showMessageBox: vi.fn() },
    Menu: { setApplicationMenu: vi.fn() },
    session: { defaultSession: { on: vi.fn() } },
    net: { fetch: host.fetch },
    shell: { openPath: host.openPath },
  };
});

beforeAll(async () => {
  host.userData = await mkdtemp(path.join(os.tmpdir(), 'ff-ipc-with-space '));
  await import('./main');
  await vi.waitFor(() => expect(host.window?.webContents.mainFrame.url).toMatch(/^file:/));
});

afterAll(async () => {
  if (host.userData) await rm(host.userData, { recursive: true, force: true });
});

const invoke = async (name: string, event: unknown, ...args: unknown[]) => host.handle.get(name)!(event, ...args);

it('preserves routed-app storage, file picking, updater version and close acknowledgement', async () => {
  const win = host.window!;
  const frame = win.webContents.mainFrame;
  const base = frame.url;
  frame.url += '#/household/settings';
  try {
    const event = { sender: win.webContents, senderFrame: frame };
    expect(await invoke('store:where', event)).toBe(path.join(host.userData, 'data'));
    expect(await invoke('store:read', event, 'demo.txt')).toBeNull();
    await invoke('store:write', event, 'demo.txt', 'synthetic draft');
    expect(await invoke('store:read', event, 'demo.txt')).toBe('synthetic draft');
    await invoke('store:remove', event, 'demo.txt');
    expect(await invoke('store:read', event, 'demo.txt')).toBeNull();

    const csv = path.join(host.userData, 'fake import.csv');
    await writeFile(csv, 'amount,date');
    host.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [csv] });
    const result = await invoke('files:pick', event, 'text/csv', false, 'en') as Array<{ name: string; data: Uint8Array }>;
    expect(result.map(f => [f.name, Buffer.from(f.data).toString()])).toEqual([['fake import.csv', 'amount,date']]);
    expect(host.showOpenDialog).toHaveBeenCalledWith(win, expect.objectContaining({ title: 'Select file' }));
    expect(await invoke('update:version', event)).toBe('1.0.0');
    const updateUrl = 'https://github.com/shuey0504134506-web/family-finance/releases/download/desktop-v2.0.0/finance-desktop-2.0.0-x64.exe';
    host.fetch.mockResolvedValueOnce({ ok: false });
    await expect(invoke('update:install', event, updateUrl)).rejects.toThrow('release-unavailable');
    expect(host.fetch).toHaveBeenCalledTimes(1);
    expect(host.openPath).not.toHaveBeenCalled();

    win.requestClose();
    const [channel, request] = win.webContents.send.mock.lastCall!;
    expect(channel).toBe('store:close-request');
    host.callbacks.get('store:close-response')!(event, request, true);
    expect(win.closes).toBe(1);
  } finally {
    frame.url = base;
  }
});

it('requires the active app document and top frame for desktop capabilities', async () => {
  const contents = host.window!.webContents;
  const frame = contents.mainFrame;
  const base = frame.url;
  const other = { sender: { mainFrame: frame }, senderFrame: frame };
  const subframe = { sender: contents, senderFrame: { ...frame, frameTreeNodeId: 2 } };
  const missing = { sender: contents, senderFrame: null };
  const offDocument = { sender: contents, senderFrame: frame };
  for (const event of [other, subframe, missing]) {
    await expect(invoke('store:where', event)).rejects.toThrow('untrusted-app-frame');
  }
  frame.url = new URL('other.html', base).href;
  try {
    await expect(invoke('store:where', offDocument)).rejects.toThrow('untrusted-app-frame');
  } finally {
    frame.url = base;
  }

  host.showOpenDialog.mockClear();
  host.fetch.mockClear();
  await expect(invoke('store:read', subframe, 'demo.txt')).rejects.toThrow('untrusted-app-frame');
  await expect(invoke('store:write', subframe, 'demo.txt', 'demo')).rejects.toThrow('untrusted-app-frame');
  await expect(invoke('store:remove', subframe, 'demo.txt')).rejects.toThrow('untrusted-app-frame');
  await expect(invoke('files:pick', subframe)).rejects.toThrow('untrusted-app-frame');
  await expect(invoke('update:version', subframe)).rejects.toThrow('untrusted-app-frame');
  await expect(invoke('update:install', subframe)).rejects.toThrow('untrusted-app-frame');
  expect(host.showOpenDialog).not.toHaveBeenCalled();
  expect(host.fetch).not.toHaveBeenCalled();
  expect(host.openPath).not.toHaveBeenCalled();
});

it('exports only an encrypted vault to the user-selected new file and refuses overwriting or foreign frames',async()=>{
  const {createVault}=await import('../src/core/vault');
  const vault=await createVault('synthetic-password','synthetic-private-marker',1000);
  const raw=JSON.stringify(vault.file);
  const win=host.window!, frame=win.webContents.mainFrame, event={sender:win.webContents,senderFrame:frame};
  await invoke('store:write',event,'vault-synthetic.json',raw);
  const target=path.join(host.userData,'selected.ffvault.json');
  host.showSaveDialog.mockResolvedValueOnce({canceled:false,filePath:target});
  expect(await invoke('store:export-vault',event,'vault-synthetic.json','en')).toBe(true);
  expect(await readFile(target,'utf8')).toEqual(raw);
  expect(raw).not.toContain('synthetic-private-marker');
  expect(host.showSaveDialog).toHaveBeenCalledWith(win,expect.objectContaining({title:'Save encrypted recovery vault'}));
  host.showSaveDialog.mockResolvedValueOnce({canceled:false,filePath:target});
  await expect(invoke('store:export-vault',event,'vault-synthetic.json','en')).rejects.toThrow();
  expect(await readFile(target,'utf8')).toEqual(raw);
  host.showSaveDialog.mockResolvedValueOnce({canceled:true});
  expect(await invoke('store:export-vault',event,'vault-synthetic.json','en')).toBe(false);
  await invoke('store:write',event,'vault-plaintext.json','{"plaintext":"private"}');
  await expect(invoke('store:export-vault',event,'vault-plaintext.json','en')).rejects.toThrow('not-encrypted-vault');
  await expect(invoke('store:export-vault',{sender:win.webContents,senderFrame:{...frame,frameTreeNodeId:2}},'vault-synthetic.json','en')).rejects.toThrow('untrusted-app-frame');
});
