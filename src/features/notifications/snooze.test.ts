import { expect, it, vi } from 'vitest';
import { clearPrivateSession } from '../../services/devicePrivacy';
import { nextMonth, snooze, snoozed } from './snooze';

it('keeps local time and clamps the day to the end of the next calendar month', () => {
  for (const [year, day] of [[2024, 29], [2025, 28]]) {
    expect(nextMonth(+new Date(year, 0, 31, 12))).toBe(+new Date(year, 1, day, 12));
  }
  expect(nextMonth(+new Date(2026, 11, 31))).toBe(+new Date(2027, 0, 31));
});

it('only defers the selected notices and account until the deadline', () => {
  const data = new Map();
  vi.stubGlobal('localStorage', { getItem: data.get.bind(data), setItem: data.set.bind(data) });
  try {
    const now = Date.now();
    snooze('demo', ['backup', 'task'], now);
    expect(data.size).toBe(1);
    expect(snoozed('demo', 'backup', nextMonth(now) - 1)).toBe(true);
    expect(snoozed('demo', 'task', nextMonth(now))).toBe(false);
    expect(snoozed('demo', 'different', now)).toBe(false);
    expect(snoozed('another', 'backup', now)).toBe(false);
  } finally { vi.unstubAllGlobals(); }
});

it('keeps shared-device reminders in memory and clears them with the private session', () => {
  const local = new Map<string, string>();
  const session = new Map([['ff.devicePrivacy.v1', 'shared']]);
  vi.stubGlobal('sessionStorage', { getItem: session.get.bind(session) });
  vi.stubGlobal('localStorage', { getItem: local.get.bind(local), setItem: local.set.bind(local) });
  try {
    const now = +new Date(2026, 11, 31, 12);
    snooze('synthetic-shared', ['backup', 'standing'], now);
    expect(snoozed('synthetic-shared', 'backup', now)).toBe(true);
    expect(snoozed('synthetic-shared', 'standing', nextMonth(now))).toBe(false);
    expect(local.size).toBe(0);
    clearPrivateSession();
    expect(snoozed('synthetic-shared', 'backup', now)).toBe(false);
  } finally { vi.unstubAllGlobals(); }
});

it('prunes expired and invalid entries without changing a different active reminder', () => {
  const now = +new Date(2026, 0, 31, 12);
  const data = new Map([['ff.remindLater.synthetic-prune', JSON.stringify({
    expired: now, unrelated: now + 100, invalid: 'not-a-deadline',
  })]]);
  vi.stubGlobal('localStorage', { getItem: data.get.bind(data), setItem: data.set.bind(data) });
  try {
    snooze('synthetic-prune', ['a', 'b'], now);
    expect(JSON.parse(data.get('ff.remindLater.synthetic-prune')!)).toEqual({
      unrelated: now + 100, a: nextMonth(now), b: nextMonth(now),
    });
  } finally { vi.unstubAllGlobals(); }
});
