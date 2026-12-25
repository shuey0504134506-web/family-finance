import { app, BrowserWindow, dialog } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import type { RegisterRequest } from './requestHandler';
const dataDir = (): string => path.join(app.getPath('userData'), 'data');
const SAFE = /^[A-Za-z0-9_.-]{1,120}$/;

function resolveSafe(name: unknown): string {
  if (typeof name !== 'string' || !SAFE.test(name) || name.startsWith('.')) throw new Error('bad-name');
  return path.join(dataDir(), name);
}

/** כתיבה אטומית: קובץ זמני ואז rename, כדי שקריסה באמצע לא תשאיר קובץ חצי כתוב. */
async function atomicWrite(file: string, text: string): Promise<void> {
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

export function registerStorage(handleAppRequest: RegisterRequest): void {
  handleAppRequest('store:read', async (_e, name: unknown) => {
    try {
      return await fs.readFile(resolveSafe(name), 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  });
  handleAppRequest('store:write', (_e, name: unknown, text: unknown) => {
    if (typeof text !== 'string' || text.length > 200_000_000) throw new Error('bad-data');
    return atomicWrite(resolveSafe(name), text);
  });
  handleAppRequest('store:remove', async (_e, name: unknown) => {
    await fs.rm(resolveSafe(name), { force: true });
  });
  /** User explicitly chooses a destination. Only an existing encrypted vault may be copied. */
  handleAppRequest('store:export-vault', async (event, name: unknown, language: unknown) => {
    if (typeof name !== 'string' || !/^vault-[A-Za-z0-9_.-]{1,100}\.json$/.test(name)) throw Error('bad-vault-name');
    const source = await fs.open(resolveSafe(name), 'r');
    let contents: string;
    try {
      if ((await source.stat()).size > 200_000_000) throw Error('vault-too-large');
      contents = await source.readFile('utf8');
    } finally { await source.close(); }
    const vault = JSON.parse(contents) as {v?:unknown;data?:{iv?:unknown;ct?:unknown};password?:{salt?:unknown;wrap?:{iv?:unknown;ct?:unknown}}};
    const box = (value: {iv?:unknown;ct?:unknown} | undefined) =>
      typeof value?.iv === 'string' && /^[A-Za-z0-9+/]{16}$/.test(value.iv)
      && typeof value.ct === 'string' && value.ct.length >= 24 && /^[A-Za-z0-9+/]+={0,2}$/.test(value.ct);
    if (vault.v !== 1 || !box(vault.data) || !box(vault.password?.wrap) || typeof vault.password?.salt !== 'string')
      throw Error('not-encrypted-vault');
    const win = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    const english = language === 'en';
    const options: Electron.SaveDialogOptions = {
      title: english ? 'Save encrypted recovery vault' : 'שמירת כספת שחזור מוצפנת',
      defaultPath: path.join(app.getPath('downloads'), `family-finance-pending-${Date.now()}.ffvault.json`),
      filters: [{ name: english ? 'Encrypted vault' : 'כספת מוצפנת', extensions: ['json'] }],
    };
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return false;
    if (!result.filePath.toLowerCase().endsWith('.ffvault.json')) throw Error('bad-export-extension');
    // Exclusive create: never overwrite another file, even if the dialog selected it.
    const handle = await fs.open(result.filePath, 'wx', 0o600);
    try { await handle.writeFile(contents, 'utf8'); await handle.sync(); }
    finally { await handle.close(); }
    return true;
  });
  handleAppRequest('store:where', () => dataDir());
}
