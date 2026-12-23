import { app } from 'electron';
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
  handleAppRequest('store:where', () => dataDir());
}
