import { expect, it } from 'vitest';
import { pairingStillPending, reconcilePairingStatus, withoutPairingCode } from './phonePairingStatus';

const issued = { pending: true, until: 10_000, pin: 'demo-code', linked: false };
const status = { pending: true, until: 10_000, linked: true, pin: undefined as string | undefined };

it('retains the issued code only for the same unexpired pending request', () => {
  expect(reconcilePairingStatus(issued, status, 5_000)).toEqual({ ...status, pin: 'demo-code' });
  expect(reconcilePairingStatus(issued, { ...status, until: 11_000 }, 5_000)).not.toHaveProperty('pin');
  expect(reconcilePairingStatus(issued, { ...status, pending: false }, 5_000)).not.toHaveProperty('pin');
  expect(reconcilePairingStatus(issued, status, 10_000)).toEqual({ pending: false, until: 10_000, linked: true });
});

it('never displays a code from a status probe and never restores a revoked code', () => {
  const returned = { ...status, pin: 'not-a-fresh-issue' };
  const revoked = withoutPairingCode(issued);
  expect(revoked).not.toHaveProperty('pin');
  expect(issued.pin).toBe('demo-code');
  expect(reconcilePairingStatus(null, returned, 5_000)).not.toHaveProperty('pin');
  expect(reconcilePairingStatus(revoked, returned, 5_000)).not.toHaveProperty('pin');
});

it('requires a finite future deadline for pending polls', () => {
  expect(pairingStillPending(issued, 5_000)).toBe(true);
  expect(pairingStillPending(issued, 10_000)).toBe(false);
  for (const until of [undefined, Infinity, Number.NaN]) {
    expect(pairingStillPending({ pending: true, until }, 5_000)).toBe(false);
  }
});
