import { beforeEach, expect, it, vi } from 'vitest';
import { updatePairing } from './phonePairing';

const call = vi.hoisted(() => vi.fn());
vi.mock('./phoneTicket', () => ({ requestPhoneTicket: call }));
vi.mock('./phoneDefaults', () => ({ phoneDefaults: () => ({ expense: 'cash' }) }));

beforeEach(() => {
  call.mockReset().mockResolvedValue({ linked: true });
});

it('keeps direct pairing distinct from code issuance, returning the initial response without a status read', async () => {
  const options = { additional: true, consent: true, defaults: { expense: 'cash' } };
  call.mockResolvedValueOnce({ pin: 'fixture' });
  expect(await updatePairing('sample', { mode: 'issue', consent: true })).toEqual({ pin: 'fixture' });
  await updatePairing('sample', { mode: 'direct', consent: true, number: 'synthetic' });
  expect(call.mock.calls).toEqual([
    ['sample', options],
    ['sample', { ...options, addNumber: 'synthetic' }],
  ]);
});

it.each([
  [
    { mode: 'business', lineId: 'a', businessAccess: true },
    { lineId: 'a', businessAccess: true },
  ],
  [
    { mode: 'business', lineId: 'a', businessAccess: false },
    { lineId: 'a', businessAccess: false },
  ],
  [{ mode: 'cancelCode' }, { cancelCode: true }],
  [
    { mode: 'disconnect', lineId: 'b' },
    { cancel: true, lineId: 'b' },
  ],
] as const)('refreshes the same account after %o', async (action, expected) => {
  call.mockResolvedValueOnce({}).mockResolvedValueOnce({ linked: false });
  expect(await updatePairing('sample', action)).toEqual({ linked: false });
  expect(call.mock.calls).toEqual([
    ['sample', expected],
    ['sample', { status: true }],
  ]);
});

it('stops on a rejected change without retrying it or reporting success', async () => {
  call.mockRejectedValueOnce(Error('denied'));
  await expect(updatePairing('sample', { mode: 'business', lineId: 'a', businessAccess: true })).rejects.toThrow(
    'denied',
  );
  expect(call).toHaveBeenCalledOnce();
});
