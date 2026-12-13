import { app, BrowserWindow, dialog, ipcMain, Menu, net, session, shell } from 'electron';
import { accessSync, createWriteStream, promises as fs } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { readCaspionFile } from './caspionFile';
import os from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { installerMetadata, updateRequest } from './updateIntegrity';

/**
 * תהליך ראשי: חלון אחד, וקבצי נתונים בתיקיית המשתמש בלבד.
 * הרנדרר מבודד (contextIsolation, sandbox) ומקבל גישה רק ל-4 פעולות קבצים בשמות בטוחים.
 */
// Follow the system language until the user explicitly selects an interface language.

const dataDir = (): string => path.join(app.getPath('userData'), 'data');
const SAFE = /^[A-Za-z0-9_.-]{1,120}$/;

function resolveSafe(name: unknown): string {
  if (typeof name !== 'string' || !SAFE.test(name) || name.startsWith('.')) throw new Error('bad-name');
  return path.join(dataDir(), name);
}

/** כתיבה אטומית: קובץ זמני ואז rename, כדי שקריסה באמצע לא תשאיר קובץ חצי כתוב. */
export async function atomicWrite(file: string, text: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  const handle = await fs.open(tmp, 'w');
  try {
    await handle.writeFile(text, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  await fs.rename(tmp, file);
}

ipcMain.handle('store:read', async (_e, name: unknown) => {
  try {
    return await fs.readFile(resolveSafe(name), 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
});
ipcMain.handle('store:write', (_e, name: unknown, text: unknown) => {
  if (typeof text !== 'string' || text.length > 200_000_000) throw new Error('bad-data');
  return atomicWrite(resolveSafe(name), text);
});
ipcMain.handle('store:remove', async (_e, name: unknown) => {
  await fs.rm(resolveSafe(name), { force: true });
});
ipcMain.handle('store:where', () => dataDir());

const MIME_EXT: Record<string, string[]> = {
  'image/*': ['png', 'jpg', 'jpeg', 'webp', 'gif', 'heic'],
  'image/png': ['png'], 'image/jpeg': ['jpg', 'jpeg'], 'image/webp': ['webp'],
  'text/csv': ['csv'], 'text/plain': ['txt'], 'application/json': ['json'], 'application/pdf': ['pdf'],
  'application/vnd.ms-excel': ['xls'], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['xlsx'],
};
const MAX_PICK = 60 * 1024 * 1024;

/** בחירת קבצים בחלון מובנה של המערכת. מחליף את חלון הבחירה של הדפדפן, שבחלק מהמחשבים לא נפתח. */
ipcMain.handle('files:pick', async (e, accept: unknown, multiple: unknown, language: unknown) => {
  const win = BrowserWindow.fromWebContents(e.sender) ?? undefined;
  const tokens = typeof accept === 'string' ? accept.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean) : [];
  const exts = [...new Set(tokens.flatMap((t) => (t.startsWith('.') ? [t.slice(1)] : MIME_EXT[t] ?? [])))].filter((x) => /^[a-z0-9]{1,8}$/.test(x));
  const english = language === 'en';
  const options: Electron.OpenDialogOptions = {
    title: english ? 'Select file' : 'בחירת קובץ',
    properties: multiple === true ? ['openFile', 'multiSelections'] : ['openFile'],
    filters: [...(exts.length ? [{ name: english ? 'Supported files' : 'קבצים נתמכים', extensions: exts }] : []), { name: english ? 'All files' : 'כל הקבצים', extensions: ['*'] }],
  };
  const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  if (res.canceled) return [];
  const out: { name: string; data: Uint8Array }[] = [];
  if (res.filePaths.length > (multiple === true ? 20 : 1)) throw new Error('too-many-files');
  for (const file of res.filePaths) {
    const stat = await fs.stat(file);
    if (stat.size > MAX_PICK) throw new Error('file-too-large');
    out.push({ name: path.basename(file), data: new Uint8Array(await fs.readFile(file)) });
  }
  return out;
});

// Session-only permission. No renderer-provided path, shell execution, config or credentials.
const caspionGrants=new Map<number,{token:string;file:string}>();
ipcMain.handle('caspion:choose',async(e,lang:unknown)=>{
  const win=BrowserWindow.fromWebContents(e.sender);
  if(!win||e.senderFrame!==e.sender.mainFrame) throw new Error('invalid-sender');
  const result=await dialog.showOpenDialog(win,{title:lang==='en'?'Select Caspion JSON export':'בחירת קובץ ייצוא כספיון',properties:['openFile'],filters:[{name:'JSON',extensions:['json']}]});
  if(result.canceled||result.filePaths.length!==1||e.sender.isDestroyed()) return null;
  // Selection creates a capability only. No file bytes are read until the renderer
  // confirms the current consent revision and requests a read.
  const file=result.filePaths[0];
  const token=randomUUID(),sender=e.sender.id;
  caspionGrants.set(sender,{token,file});
  e.sender.once('destroyed',()=>caspionGrants.delete(sender));
  return token;
});
ipcMain.handle('caspion:read',async(e,token:unknown)=>{
  const grant=caspionGrants.get(e.sender.id);
  if(e.senderFrame!==e.sender.mainFrame||!grant||grant.token!==token) throw new Error('invalid-grant');
  const content=await readCaspionFile(grant.file);
  if(caspionGrants.get(e.sender.id)!==grant) throw new Error('invalid-grant');
  return content;
});
ipcMain.handle('caspion:revoke',(e,token:unknown)=>{
  if(e.senderFrame===e.sender.mainFrame&&caspionGrants.get(e.sender.id)?.token===token) caspionGrants.delete(e.sender.id);
});

/**
 * עדכון התוכנה מתוך התוכנה: מוריד את קובץ ההתקנה מגרסאות המאגר (כתובת מאושרת בלבד), פותח אותו ונסגר,
 * כדי שההתקנה תוכל להחליף את הקבצים. הנתונים נשמרים בתיקיית המשתמש ולא נפגעים.
 */
ipcMain.handle('update:version', () => app.getVersion());
let updateInProgress = false;
ipcMain.handle('update:install', async (_e, url: unknown) => {
  if (updateInProgress) throw new Error('update-in-progress');
  const request = updateRequest(url, app.getVersion());
  updateInProgress = true;
  let directory: string | undefined;
  try {
    const metadata = await net.fetch(request.api, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(30000) });
    if (!metadata.ok) throw new Error('release-unavailable');
    const expected = installerMetadata(await metadata.json(), request);
    const res = await net.fetch(request.url, { signal: AbortSignal.timeout(300000) });
    if (!res.ok || !res.body) throw new Error('download-failed');
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'finance-update-'));
    const file = path.join(directory, request.name);
    const hash = createHash('sha256');
    let size = 0;
    const verify = new Transform({ transform(chunk, _encoding, callback) {
      size += chunk.length;
      if (size > expected.size) return callback(new Error('download-too-large'));
      hash.update(chunk);
      callback(null, chunk);
    } });
    await pipeline(Readable.fromWeb(res.body as never), verify, createWriteStream(file, { flags: 'wx' }));
    if (size !== expected.size || hash.digest('hex') !== expected.sha256) throw new Error('download-integrity-failed');
    const err = await shell.openPath(file);
    if (err) throw new Error(err);
    setTimeout(() => app.quit(), 1500);
  } catch (error) {
    if (directory) await fs.rm(directory, { recursive: true, force: true }).catch(() => undefined);
    updateInProgress = false;
    throw error;
  }
});

/** הורדות (גיבוי, אקסל) נשמרות ישר בתיקיית ההורדות, בלי חלון שמירה, ובשם שאינו דורס קובץ קיים. */
function setupDownloads(): void {
  session.defaultSession.on('will-download', (_e, item) => {
    const dir = app.getPath('downloads');
    const base = path.basename(item.getFilename() || 'download');
    const ext = path.extname(base);
    const stem = base.slice(0, base.length - ext.length);
    let target = path.join(dir, base);
    for (let i = 1; i < 500; i++) {
      try { accessSync(target); target = path.join(dir, `${stem} (${i})${ext}`); } catch { break; }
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
  let closeApproved = false;
  let closePending = false;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let closeRequest = 0;
  const closeResponse = (event: Electron.IpcMainEvent, request: unknown, saved: unknown) => {
    if (event.sender !== win.webContents || !closePending || request !== closeRequest) return;
    clearTimeout(closeTimer);
    closePending = false;
    if (saved === true) { closeApproved = true; win.close(); }
  };
  ipcMain.on('store:close-response', closeResponse);
  win.on('closed', () => { clearTimeout(closeTimer); ipcMain.removeListener('store:close-response', closeResponse); });
  win.on('close', (event) => {
    if (closeApproved) return;
    event.preventDefault();
    if (closePending) return;
    closePending = true;
    const request = ++closeRequest;
    win.webContents.send('store:close-request', request);
    closeTimer = setTimeout(() => {
      closePending = false;
      void dialog.showMessageBox(win, { type: 'warning', message: 'Could not confirm the save. The window remains open. Try again. / לא ניתן לאשר את השמירה. החלון נשאר פתוח. נסו שוב.' });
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
  void win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [w] = BrowserWindow.getAllWindows();
    if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
  });
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    setupDownloads();
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
