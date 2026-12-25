import { beforeEach, expect, it, vi } from 'vitest';

const { auth, call, create, collection, functions } = vi.hoisted(() => ({
  auth: { currentUser: null as { uid: string } | null },
  call: vi.fn(), create: vi.fn(), collection: vi.fn(), functions: vi.fn(),
}));
vi.mock('../firebase/config', () => ({ app: 'fixture-app', auth, db: 'fixture-db' }));
vi.mock('firebase/functions', () => ({ getFunctions: functions, httpsCallable: create }));
vi.mock('firebase/firestore', () => ({
  collection, doc: () => ({ id: 'A'.repeat(20) }),
}));
import { makeStructuredNoticeId, prepareStructuredBroadcast, sendStructuredNotice } from './structuredNoticeService';

const attempt = { uid: 'recipient', adminUid: 'admin', operationId: 'A'.repeat(20),
  title: '', text: 'Synthetic', content: { buttons: [] }, file: null };

beforeEach(() => {
  vi.resetAllMocks();
  auth.currentUser = { uid: 'admin' };
  create.mockReturnValue(call);
  call.mockResolvedValue({ data: { sent: 1 } });
});

it('generates a local ID and uses the same immutable payload on intentional retry', async () => {
  expect(makeStructuredNoticeId()).toBe(attempt.operationId);
  expect(collection).toHaveBeenCalledWith('fixture-db', 'noticeDeliveries');
  expect(create).not.toHaveBeenCalled();
  call.mockRejectedValueOnce(Error('no response'));
  await expect(sendStructuredNotice(attempt)).rejects.toThrow('no response');
  expect(call).toHaveBeenCalledTimes(1);
  await expect(sendStructuredNotice(attempt)).resolves.toEqual({ requested: 1, sent: 1, skipped: 0 });
  expect(functions).toHaveBeenCalledWith('fixture-app', 'europe-west1');
  expect(create).toHaveBeenCalledWith(undefined, 'adminSendNoticeV2', { timeout: 30_000 });
  expect(call.mock.calls).toEqual([[attempt], [attempt]]);
});

it('does not contact transport for the wrong displayed account', async () => {
  auth.currentUser = { uid: 'different-admin' };
  await expect(sendStructuredNotice(attempt)).rejects.toThrow('Account changed');
  expect(create).not.toHaveBeenCalled();
});

it('does not acknowledge delivery after the signed-in instance changed', async () => {
  call.mockImplementation(async () => { auth.currentUser = { uid: 'admin' }; return { data: { sent: 1 } }; });
  await expect(sendStructuredNotice(attempt)).rejects.toThrow('Account changed');
});

it('does not confirm absent, zero, or unexpected recipient counts', async () => {
  for (const data of [null, { sent: 0 }, { sent: 2 }]) {
    call.mockResolvedValueOnce({ data });
    await expect(sendStructuredNotice(attempt)).rejects.toThrow('Delivery unconfirmed');
  }
});

it('accepts a group result only when all counts account for the same explicit audience', async () => {
  const { uid: _uid, ...fields } = attempt;
  expect(_uid).toBe('recipient');
  const group = { ...fields, uids: ['one', 'two', 'three'] };
  const counted = { requested: 3, sent: 2, skipped: 1 };
  call.mockResolvedValueOnce({ data: counted });
  await expect(sendStructuredNotice(group)).resolves.toEqual(counted);
  expect(call).toHaveBeenCalledWith(group);
  for (const data of [{ requested: 2, sent: 1, skipped: 1 }, { ...counted, skipped: 0 },
    { requested: 3, sent: 0, skipped: 3 }, { requested: 3, sent: 1.5, skipped: 1.5 }]) {
    call.mockResolvedValueOnce({ data });
    await expect(sendStructuredNotice(group)).rejects.toThrow('Delivery unconfirmed');
  }
});

it('blocks empty, duplicate, and over-limit group scopes locally', async () => {
  const { uid: _uid, ...fields } = attempt;
  expect(_uid).toBe('recipient');
  for (const uids of [[], ['duplicate', 'duplicate'], Array.from({ length: 501 }, (_, i) => `test-${i}`)]) {
    await expect(sendStructuredNotice({ ...fields, uids })).rejects.toThrow('Invalid selected group');
  }
  expect(create).not.toHaveBeenCalled();
});

it('prepares a read-only audience with validated counts and no recipient data in the result', async () => {
  const expected = { requested: 4, eligible: 3, audienceKey: 'a'.repeat(64) };
  call.mockResolvedValueOnce({ data: { ...expected, ids: ['not-for-display'] } });
  await expect(prepareStructuredBroadcast('admin', attempt.operationId)).resolves.toEqual(expected);
  expect(create).toHaveBeenCalledWith(undefined, 'adminPrepareNoticeBroadcast', { timeout: 30_000 });
  expect(call).toHaveBeenCalledWith({ adminUid: 'admin', operationId: attempt.operationId });
  for (const data of [{ ...expected, eligible: 0 }, { ...expected, eligible: 5 },
    { ...expected, requested: 501 }, { ...expected, audienceKey: 'x' }]) {
    call.mockResolvedValueOnce({ data });
    await expect(prepareStructuredBroadcast('admin', attempt.operationId)).rejects.toThrow('Invalid broadcast audience');
  }
});

it('does not prepare for an old account or return a plan after sign-in changed', async () => {
  await expect(prepareStructuredBroadcast('old-admin', attempt.operationId)).rejects.toThrow('Account changed');
  expect(create).not.toHaveBeenCalled();
  call.mockImplementation(async () => {
    auth.currentUser = { uid: 'admin' };
    return { data: { requested: 1, eligible: 1, audienceKey: 'a'.repeat(64) } };
  });
  await expect(prepareStructuredBroadcast('admin', attempt.operationId)).rejects.toThrow('Account changed');
});

it('sends an explicit broadcast with the confirmed key and validates that it cannot exceed the approved preview', async () => {
  const { uid, ...fields } = attempt;
  expect(uid).toBe('recipient');
  const wire = { ...fields, broadcast: true as const, audienceKey: 'a'.repeat(64) };
  const confirmed = { ...wire, confirmation: { requested: 4, eligible: 3 } };
  const result = { requested: 4, sent: 2, skipped: 2 };
  call.mockResolvedValueOnce({ data: result });
  await expect(sendStructuredNotice(confirmed)).resolves.toEqual(result);
  expect(call).toHaveBeenCalledWith(wire);
  call.mockResolvedValueOnce({ data: { requested: 4, sent: 4, skipped: 0 } });
  await expect(sendStructuredNotice(confirmed)).rejects.toThrow('Delivery unconfirmed');
  await expect(sendStructuredNotice({ ...confirmed, audienceKey: '' })).rejects.toThrow('Invalid broadcast audience');
  expect(call).toHaveBeenCalledTimes(2);
});

it('keeps main’s full 500-recipient selection without splitting a poll into separate sends', async () => {
  const { uid, ...fields } = attempt;
  expect(uid).toBe('recipient');
  const uids = Array.from({length:500}, (_, i) => 'sample-' + i);
  const data = {requested:500, sent:500, skipped:0};
  call.mockResolvedValueOnce({data});
  await expect(sendStructuredNotice({...fields, uids})).resolves.toEqual(data);
  expect(call).toHaveBeenCalledTimes(1);
});
