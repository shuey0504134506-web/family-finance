import { BrowserWindow, dialog } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import type { RegisterRequest } from './requestHandler';
const MIME_EXT: Record<string, string[]> = {
  'image/*': ['png', 'jpg', 'jpeg', 'webp', 'gif', 'heic'],
  'image/png': ['png'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/webp': ['webp'],
  'text/csv': ['csv'],
  'text/plain': ['txt'],
  'application/json': ['json'],
  'application/pdf': ['pdf'],
  'application/vnd.ms-excel': ['xls'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['xlsx'],
};
const MAX_PICK = 60 * 1024 * 1024;

export function registerPicker(handleAppRequest: RegisterRequest): void {
  /** בחירת קבצים בחלון מובנה של המערכת. מחליף את חלון הבחירה של הדפדפן, שבחלק מהמחשבים לא נפתח. */
  handleAppRequest('files:pick', async (e, accept: unknown, multiple: unknown, language: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined;
    const tokens =
      typeof accept === 'string'
        ? accept
            .split(',')
            .map((t) => t.trim().toLowerCase())
            .filter(Boolean)
        : [];
    const exts = [
      ...new Set(tokens.flatMap((t) => (t.startsWith('.') ? [t.slice(1)] : (MIME_EXT[t] ?? [])))),
    ].filter((x) => /^[a-z0-9]{1,8}$/.test(x));
    const english = language === 'en';
    const options: Electron.OpenDialogOptions = {
      title: english ? 'Select file' : 'בחירת קובץ',
      properties: multiple === true ? ['openFile', 'multiSelections'] : ['openFile'],
      filters: [
        ...(exts.length ? [{ name: english ? 'Supported files' : 'קבצים נתמכים', extensions: exts }] : []),
        { name: english ? 'All files' : 'כל הקבצים', extensions: ['*'] },
      ],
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
}
