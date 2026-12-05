import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveBackupFile } from './backupFile';
const { save, write } = vi.hoisted(() => ({ save: vi.fn(), write: vi.fn() }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('./fileSaver', () => ({ saveToDownloads: save }));
vi.mock('../services/lockSuppress', () => ({ suppressLock: () => undefined }));
vi.mock('@capacitor/filesystem', () => ({ Filesystem: { requestPermissions: async () => undefined, writeFile: write }, Directory: { Documents: 'DOCUMENTS' }, Encoding: { UTF8: 'utf8' } }));
describe('native backups', () => {
  beforeEach(() => { save.mockReset(); write.mockReset(); });
  it('never targets the previous filename, including the Documents fallback', async () => {
    save.mockResolvedValue(null);
    write.mockResolvedValue({ uri: 'file:///Documents/new.json' });
    await saveBackupFile('backup.json', '{}');
    await saveBackupFile('backup.json', '{}');
    const names = save.mock.calls.map(c => c[0]);
    expect(names[0]).not.toBe('backup.json');
    expect(names[0]).not.toBe(names[1]);
    expect(write.mock.calls.map(c => c[0].path)).toEqual(names);
  });
  it('does not report success when storage is full', async () => {
    save.mockResolvedValue(null);
    write.mockRejectedValue(new Error('ENOSPC'));
    await expect(saveBackupFile('backup.json', '{}')).rejects.toThrow('ENOSPC');
  });
});
