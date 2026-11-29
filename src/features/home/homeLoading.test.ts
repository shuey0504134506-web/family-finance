import { describe, expect, it } from 'vitest';
import { homeMonthLoading } from './homeLoading';

describe('home critical loading path', () => {
  it('does not wait for unrelated business data in a household with no counted business', () => {
    expect(homeMonthLoading(false, 0, false, true)).toBe(false);
  });
  it('never displays household totals before all counted businesses and household data arrive', () => {
    expect(homeMonthLoading(false, 1, false, true)).toBe(true);
    expect(homeMonthLoading(false, 1, true, false)).toBe(true);
    expect(homeMonthLoading(false, 1, false, false)).toBe(false);
  });
  it('business totals do not need household data', () => {
    expect(homeMonthLoading(true, 1, true, false)).toBe(false);
    expect(homeMonthLoading(true, 1, false, true)).toBe(true);
  });
});
