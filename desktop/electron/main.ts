import { registerStorage } from './storage';
import { registerPicker } from './picker';
import { registerUpdater } from './updater';
import type { RegisterRequest } from './requestHandler';
import { app, BrowserWindow, dialog, ipcMain, Menu, session, shell } from 'electron';
import { accessSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * תהליך ראשי: חלון אחד, וקבצי נתונים בתיקיית המשתמש בלבד.
 * הרנדרר מבודד ורק המסמך הראשי של האפליקציה יכול לבקש פעולות מקומיות.
 */
// Follow the system language until the user explicitly selects an interface language.

const appDocument = path.join(__dirname, '..', 'dist', 'index.html');
let appContents: Electron.WebContents | undefined;

function isAppFrame(event: Pick<Electron.IpcMainInvokeEvent, 'sender' | 'senderFrame'>): boolean {
  const { sender, senderFrame } = event;
  if (
    !appContents ||
    sender !== appContents ||
    !senderFrame ||
    senderFrame.detached ||
    senderFrame.frameTreeNodeId !== sender.mainFrame.frameTreeNodeId
  )
    return false;
  try {
    const url = new URL(senderFrame.url);
    // HashRouter can change the fragment without changing the local document.
    return !url.search && fileURLToPath(url) === appDocument;
  } catch {
    return false;
  }
}

const handleAppRequest: RegisterRequest = (channel, handle) => {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    if (!isAppFrame(event)) throw new Error('untrusted-app-frame');
    return handle(event, ...args);
  });
};
registerStorage(handleAppRequest);
registerPicker(handleAppRequest);
registerUpdater(handleAppRequest);

/** הורדות (גיבוי, אקסל) נשמרות ישר בתיקיית ההורדות, בלי חלון שמירה, ובשם שאינו דורס קובץ קיים. */
function setupDownloads(): void {
  session.defaultSession.on('will-download', (_e, item) => {
    const dir = app.getPath('downloads');
    const base = path.basename(item.getFilename() || 'download');
    const ext = path.extname(base);
    const stem = base.slice(0, base.length - ext.length);
    let target = path.join(dir, base);
    for (let i = 1; i < 500; i++) {
      try {
        accessSync(target);
        target = path.join(dir, `${stem} (${i})${ext}`);
      } catch {
        break;
      }
    }
    item.setSavePath(target);
  });
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 480,
    minHeight: 480,
    backgroundColor: '#f7f3ea',
    title: 'ניהול כספים',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  const contents = win.webContents;
  appContents = contents;
  let closeApproved = false;
  let closePending = false;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let closeRequest = 0;
  const closeResponse = (event: Electron.IpcMainEvent, request: unknown, saved: unknown) => {
    if (!closePending || request !== closeRequest || event.sender !== contents || !isAppFrame(event)) return;
    clearTimeout(closeTimer);
    closePending = false;
    if (saved === true) {
      closeApproved = true;
      win.close();
    }
  };
  ipcMain.on('store:close-response', closeResponse);
  win.on('closed', () => {
    if (appContents === contents) appContents = undefined;
    clearTimeout(closeTimer);
    ipcMain.removeListener('store:close-response', closeResponse);
  });
  win.on('close', (event) => {
    if (closeApproved) return;
    event.preventDefault();
    if (closePending) return;
    closePending = true;
    const request = ++closeRequest;
    win.webContents.send('store:close-request', request);
    closeTimer = setTimeout(() => {
      closePending = false;
      void dialog.showMessageBox(win, {
        type: 'warning',
        message:
          'Could not confirm the save. The window remains open. Try again. / לא ניתן לאשר את השמירה. החלון נשאר פתוח. נסו שוב.',
      });
    }, 30000);
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://')) e.preventDefault();
  });
  void win.loadFile(appDocument);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [w] = BrowserWindow.getAllWindows();
    if (w) {
      if (w.isMinimized()) w.restore();
      w.focus();
    }
  });
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    setupDownloads();
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
