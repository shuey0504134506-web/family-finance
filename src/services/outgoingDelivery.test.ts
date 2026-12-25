import { it, expect, vi, beforeEach } from 'vitest';
import { createNoticeDelivery } from './outgoingDelivery';
const api = vi.hoisted(() => ({
  sendNotice: vi.fn(),
  sendNoticeToGroup: vi.fn(),
  sendStructuredNotice: vi.fn(),
  prepareStructuredBroadcast: vi.fn(),
  makeStructuredNoticeId: vi.fn(),
}));
vi.mock('./adminService', () => api);
vi.mock('./structuredNoticeService', () => api);
const draft = {
  title: 'Title',
  text: 'Hi',
  content: { buttons: [{ target: 'home', label: 'Open' }] },
  file: null,
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});
it('uses one receipt for an unchanged retry after an ambiguous network result', async () => {
  const send = createNoticeDelivery('owner');
  api.makeStructuredNoticeId.mockReturnValueOnce('first').mockReturnValueOnce('next');
  api.sendStructuredNotice.mockRejectedValueOnce(Error('offline')).mockResolvedValue({ sent: 1 });
  await expect(send(draft, ['a'])).rejects.toThrow('offline');
  expect(await send(draft, ['a'])).toBe(1);
  await send(draft, ['b']);
  expect(api.sendStructuredNotice.mock.calls.map(([arg]) => [arg.operationId, arg.uid])).toEqual([
    ['first', 'a'],
    ['first', 'a'],
    ['next', 'b'],
  ]);
});
it('preflights and requires approval of the eligible audience', async () => {
  const send = createNoticeDelivery('owner');
  vi.stubGlobal('window', { confirm: vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true) });
  api.prepareStructuredBroadcast.mockResolvedValue({ requested: 3, eligible: 2, audienceKey: 'key' });
  api.sendStructuredNotice.mockResolvedValue({ sent: 2 });
  await send(draft, 'all');
  expect(api.sendStructuredNotice).not.toHaveBeenCalled();
  expect(await send(draft, 'all')).toBe(2);
  expect(api.sendStructuredNotice).toHaveBeenCalledWith(
    expect.objectContaining({ broadcast: true, audienceKey: 'key', confirmation: { requested: 3, eligible: 2 } }),
  );
  vi.unstubAllGlobals();
});
it('requires receipts for plain messages too', async () => {
  api.sendStructuredNotice.mockResolvedValueOnce({ sent: 2 });
  await createNoticeDelivery('owner')({ ...draft, content: { buttons: [] } }, ['a', 'b']);
  expect(api.sendNoticeToGroup).not.toHaveBeenCalled();
  expect(api.sendStructuredNotice).toHaveBeenCalledWith(expect.objectContaining({uids: ['a', 'b']}));
});

it('reprepares and reconfirms an audience only after a definite scope-change rejection', async () => {
  const send = createNoticeDelivery('owner');
  const confirm = vi.fn().mockReturnValue(true);
  vi.stubGlobal('window', { confirm });
  api.makeStructuredNoticeId.mockReturnValueOnce('first').mockReturnValueOnce('second');
  api.prepareStructuredBroadcast
    .mockResolvedValueOnce({ requested: 3, eligible: 2, audienceKey: 'old' })
    .mockResolvedValueOnce({ requested: 4, eligible: 3, audienceKey: 'new' });
  const changed = Object.assign(Error('scope changed'), {
    code: 'functions/failed-precondition', details: { reason: 'broadcast-scope-changed' },
  });
  api.sendStructuredNotice.mockRejectedValueOnce(changed).mockResolvedValueOnce({ sent: 3 });
  await expect(send(draft, 'all')).rejects.toBe(changed);
  expect(await send(draft, 'all')).toBe(3);
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(api.sendStructuredNotice.mock.calls.map(([arg]) => [arg.operationId, arg.audienceKey])).toEqual([
    ['first', 'old'], ['second', 'new'],
  ]);
});
it('does not reconfirm or create another operation after an ambiguous broadcast response', async () => {
  const send = createNoticeDelivery('owner');
  const confirm = vi.fn().mockReturnValue(true);
  vi.stubGlobal('window', { confirm });
  api.makeStructuredNoticeId.mockReturnValue('first');
  api.prepareStructuredBroadcast.mockResolvedValue({ requested: 3, eligible: 2, audienceKey: 'key' });
  api.sendStructuredNotice.mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce({ sent: 2 });
  await expect(send(draft, 'all')).rejects.toThrow('offline');
  expect(await send(draft, 'all')).toBe(2);
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(api.sendStructuredNotice.mock.calls[0][0]).toEqual(api.sendStructuredNotice.mock.calls[1][0]);
});
