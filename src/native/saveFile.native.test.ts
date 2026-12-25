import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveFile, saveImage } from './saveFile';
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

describe('native share parity for text and images', () => {
  const png = 'data:image/png;base64,aGVsbG8=';
  beforeEach(() => {
    save.mockReset().mockResolvedValue(null);
    write.mockReset().mockResolvedValue({ uri: 'file:///cache/synthetic' });
    share.mockReset();
  });

  it('shares image bytes without text encoding or a Download operation', async () => {
    expect(await saveImage('synthetic-receipt', png)).toBe('shared');
    expect(save).not.toHaveBeenCalled();
    expect(write).toHaveBeenCalledExactlyOnceWith({ recursive: true, path: 'exports/synthetic-receipt.png', data: 'aGVsbG8=', directory: 'CACHE' });
    expect(share).toHaveBeenCalledExactlyOnceWith({
      title: 'synthetic-receipt.png', url: 'file:///cache/synthetic', dialogTitle: 'שמירת התמונה',
    });
  });

  it('keeps UTF-8 for text and omits encoding for images in the Documents fallback', async () => {
    share.mockRejectedValue(new Error('unavailable'));
    expect(await saveFile('synthetic.json', '{"a":1}', 'application/json')).toBe('saved-documents');
    expect(await saveImage('synthetic-receipt', png)).toBe('saved-documents');
    expect(write.mock.calls).toEqual([
      [{ recursive: true, path: 'exports/synthetic.json', data: '{"a":1}', directory: 'CACHE', encoding: 'utf8' }],
      [{ path: 'synthetic.json', data: '{"a":1}', directory: 'DOCUMENTS', encoding: 'utf8', recursive: true }],
      [{ recursive: true, path: 'exports/synthetic-receipt.png', data: 'aGVsbG8=', directory: 'CACHE' }],
      [{ path: 'synthetic-receipt.png', data: 'aGVsbG8=', directory: 'DOCUMENTS', recursive: true }],
    ]);
  });

  it('does not write images to Documents after cancelled sharing', async () => {
    share.mockRejectedValue(Object.assign(new Error('synthetic dismiss'), { name: 'AbortError' }));
    expect(await saveImage('synthetic-receipt', png)).toBe('cancelled');
    expect(write).toHaveBeenCalledOnce();
  });
});
