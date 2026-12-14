import { expect, it, vi } from 'vitest';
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
