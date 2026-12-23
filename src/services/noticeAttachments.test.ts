import { beforeEach, expect, it, vi } from 'vitest';
import { downloadAttachment, restoreAttachment } from './noticeAttachments';
const mocks = vi.hoisted(() => ({
  auth: { currentUser: { uid: 'a' } },
  fetch: vi.fn(),
  native: vi.fn(),
  browser: vi.fn(),
}));
vi.mock('../firebase/config', () => ({ app: {}, auth: mocks.auth }));
vi.mock('firebase/functions', () => ({ getFunctions: () => ({}), httpsCallable: () => mocks.fetch }));
vi.mock('../native/fileSaver', () => ({ saveToDownloads: mocks.native }));
vi.mock('../native/saveFile', () => ({ saveBrowserBlob: mocks.browser }));
const data = { name: 'בדיקה.pdf', mime: 'application/pdf', data: 'AP8B' };
beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.currentUser = { uid: 'a' };
  mocks.fetch.mockResolvedValue({ data });
});
it('retains bytes and mime type when reopening a stored draft', async () => {
  const file = restoreAttachment(data)!;
  expect(file.name).toBe(data.name);
  expect(file.type).toBe(data.mime);
  expect(Array.from(new Uint8Array(await file.arrayBuffer()))).toEqual([0, 255, 1]);
  expect(restoreAttachment(null)).toBeUndefined();
});
it('never writes a pending attachment into the next account', async () => {
  const pending = downloadAttachment('id');
  mocks.auth.currentUser = { uid: 'b' };
  expect(await pending).toBe(false);
  expect(mocks.native).not.toHaveBeenCalled();
  expect(mocks.browser).not.toHaveBeenCalled();
});
it('does not prompt again after native success', async () => {
  mocks.native.mockResolvedValue(true);
  expect(await downloadAttachment('id')).toBe(true);
  expect(mocks.native).toHaveBeenCalledWith(data.name, data.data, data.mime, true);
  expect(mocks.browser).not.toHaveBeenCalled();
});
it('propagates browser cancellation after native fallback', async () => {
  mocks.native.mockResolvedValue(false);
  mocks.browser.mockResolvedValue('cancelled');
  expect(await downloadAttachment('id')).toBe(false);
  expect(mocks.browser).toHaveBeenCalledWith(expect.any(Blob), data.name);
});
