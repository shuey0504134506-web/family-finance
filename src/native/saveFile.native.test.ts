import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveFile } from './saveFile';
const { save, write, share } = vi.hoisted(() => ({ save: vi.fn(), write: vi.fn(), share: vi.fn() }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('./fileSaver', () => ({ saveToDownloads: save }));
vi.mock('../services/lockSuppress', () => ({ suppressLock: () => undefined }));
vi.mock('@capacitor/filesystem', () => ({ Filesystem: { writeFile: write }, Directory: { Cache: 'CACHE', Documents: 'DOCUMENTS' }, Encoding: { UTF8: 'utf8' } }));
vi.mock('@capacitor/share', () => ({ Share: { share } }));
describe('active native file saving', () => {
  beforeEach(() => { save.mockReset(); write.mockReset(); share.mockReset(); });
  it('returns success from native downloads without falling back', async () => {
    save.mockResolvedValue('Download/finance-backup.json');
    expect(await saveFile('finance-backup.json', '{}', 'application/json')).toBe('saved-downloads');
    expect(save).toHaveBeenCalledWith('finance-backup.json', '{}', 'application/json');
    expect(write).not.toHaveBeenCalled();
  });
  it('does not report success when cache storage is full', async () => {
    save.mockResolvedValue(null);
    write.mockRejectedValue(new Error('ENOSPC'));
    await expect(saveFile('finance-backup.json', '{}', 'application/json')).rejects.toThrow('ENOSPC');
  });
  it('does not report success when Documents fallback storage is full', async () => {
    save.mockResolvedValue(null);
    write.mockResolvedValueOnce({ uri: 'file:///cache/finance-backup.json' }).mockRejectedValueOnce(new Error('ENOSPC'));
    share.mockRejectedValue(new Error('unavailable'));
    await expect(saveFile('finance-backup.json', '{}', 'application/json')).rejects.toThrow('ENOSPC');
  });
  it('does not write the Documents fallback when sharing is cancelled', async () => {
    save.mockResolvedValue(null);
    write.mockResolvedValue({ uri: 'file:///cache/finance-backup.json' });
    share.mockRejectedValue(new Error('cancelled'));
    expect(await saveFile('finance-backup.json', '{}', 'application/json')).toBe('cancelled');
    expect(write).toHaveBeenCalledTimes(1);
  });
});
