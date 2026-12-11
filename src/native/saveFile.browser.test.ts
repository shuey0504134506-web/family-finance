import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveFile, saveImage } from './saveFile';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock('./fileSaver', () => ({ saveToDownloads: vi.fn() }));
vi.mock('../services/lockSuppress', () => ({ suppressLock: () => undefined }));
const share = vi.fn();
const canShare = vi.fn();
const click = vi.fn();
const remove = vi.fn();
const link = { href: '', download: '', click, remove };
const createObjectURL = vi.fn(() => 'blob:demo');
const revokeObjectURL = vi.fn();

describe('browser saving shared by text and image', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { userAgent: 'Android', platform: '', maxTouchPoints: 1, canShare, share });
    vi.stubGlobal('window', { setTimeout });
    vi.stubGlobal('document', { createElement: () => link, body: { appendChild: vi.fn() } });
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    canShare.mockReturnValue(true);
    click.mockReset();
    share.mockReset();
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  it('shares the correct binary image and does not start a download', async () => {
    share.mockResolvedValue(undefined);
    expect(await saveImage('receipt', 'data:image/png;base64,AAEC')).toBe('shared');
    const file = share.mock.calls[0][0].files[0] as File;
    expect(file.name).toBe('receipt.png');
    expect(file.type).toBe('image/png');
    expect(Array.from(new Uint8Array(await file.arrayBuffer()))).toEqual([0, 1, 2]);
    expect(click).not.toHaveBeenCalled();
  });
  it('does not download if a mobile user cancels', async () => {
    share.mockRejectedValue({ name: 'AbortError' });
    expect(await saveFile('test.json', '{}', 'application/json')).toBe('cancelled');
    expect(createObjectURL).not.toHaveBeenCalled();
  });
  it('falls back to download and frees the temporary URL', async () => {
    share.mockRejectedValue(new Error('unavailable'));
    expect(await saveFile('test.json', '{}', 'application/json')).toBe('downloaded');
    expect(link.download).toBe('test.json');
    expect(click).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledOnce();
    await vi.runAllTimersAsync();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:demo');
  });
  it('cleans up even if the download action throws', async () => {
    canShare.mockReturnValue(false);
    click.mockImplementation(() => { throw new Error('download blocked'); });
    await expect(saveFile('test.json', '{}', 'application/json')).rejects.toThrow('download blocked');
    expect(remove).toHaveBeenCalledOnce();
    await vi.runAllTimersAsync();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:demo');
  });
});
