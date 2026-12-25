import { expect, it } from 'vitest';
import { endOfDay } from './adminDates';

it('rejects impossible payment dates before normalization', () => {
  for (const value of ['2025-02-29', '2026-13-01', '2026-04-31', '10000-01-01']) expect(endOfDay(value)).toBeNull();
  expect(endOfDay('2024-02-29')).toBeGreaterThan(0);
});
