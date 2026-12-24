import {earliestDate} from "../../domain/spaceBalance";
import { describe, expect, it } from 'vitest';
import { balanceHeadline, monthLabel, notStartedText, previousStageHeadline, sinceStartText, uptoDayOfMonth } from './homeText';

describe('balanceHeadline', () => {
  it('חודש נוכחי בפלוס: "החודש אנחנו בפלוס"', () => {
    expect(
      balanceHeadline({
        balanceAgorot: 425_000,
        status: 'current',
        yearMonth: '2026-10',
        currentYearMonth: '2026-10',
      }),
    ).toEqual({ text: 'החודש אנחנו בפלוס', amountAgorot: 425_000, tone: 'plus' });
  });

  it('חודש נוכחי במינוס: הסכום מוצג כערך מוחלט', () => {
    expect(
      balanceHeadline({
        balanceAgorot: -135_000,
        status: 'current',
        yearMonth: '2026-10',
        currentYearMonth: '2026-10',
      }),
    ).toEqual({ text: 'החודש אנחנו במינוס', amountAgorot: 135_000, tone: 'minus' });
  });

  it('חודש שהסתיים: "חודש ספטמבר נגמר בפלוס"', () => {
    expect(
      balanceHeadline({
        balanceAgorot: 280_000,
        status: 'past',
        yearMonth: '2026-09',
        currentYearMonth: '2026-10',
      }).text,
    ).toBe('חודש ספטמבר נגמר בפלוס');
    expect(
      balanceHeadline({
        balanceAgorot: -135_000,
        status: 'past',
        yearMonth: '2026-09',
        currentYearMonth: '2026-10',
      }).text,
    ).toBe('חודש ספטמבר נגמר במינוס');
  });

  it('חודש משנה קודמת כולל את השנה', () => {
    expect(
      balanceHeadline({
        balanceAgorot: 100,
        status: 'past',
        yearMonth: '2025-12',
        currentYearMonth: '2026-01',
      }).text,
    ).toBe('חודש דצמבר 2025 נגמר בפלוס');
  });

  it('יתרה אפס אינה מוצגת כפלוס או מינוס', () => {
    const result = balanceHeadline({
      balanceAgorot: 0,
      status: 'current',
      yearMonth: '2026-10',
      currentYearMonth: '2026-10',
    });
    expect(result.tone).toBe('zero');
    expect(result.amountAgorot).toBeNull();
    expect(result.text).toBe('החודש אנחנו על אפס');
  });
});

describe('notStartedText', () => {
  it('חודש עתידי באותה שנה', () => {
    expect(notStartedText('2026-11', '2026-10')).toBe('חודש נובמבר עדיין לא התחיל');
  });

  it('חודש עתידי בשנה הבאה כולל שנה', () => {
    expect(notStartedText('2027-01', '2026-10')).toBe('חודש ינואר 2027 עדיין לא התחיל');
  });
});

describe('monthLabel', () => {
  it('מסתיר שנה נוכחית ומציג שנה אחרת', () => {
    expect(monthLabel('2026-03', '2026-10')).toBe('מרץ');
    expect(monthLabel('2024-03', '2026-10')).toBe('מרץ 2024');
  });
});

describe('previous stage', () => {
  it('keeps items up to the given day', () => {
    const items = [{ date: '2026-09-03' }, { date: '2026-09-13' }, { date: '2026-09-14' }];
    expect(uptoDayOfMonth(items, 13)).toHaveLength(2);
  });
  it('words plus, minus and zero', () => {
    expect(previousStageHeadline(500)).toEqual({ text: 'בחודש הקודם בשלב זה היינו בפלוס', amountAgorot: 500 });
    expect(previousStageHeadline(-500).text).toContain('במינוס');
    expect(previousStageHeadline(0).amountAgorot).toBeNull();
  });
});

describe('since start', () => {
  it('words plus, minus and zero', () => {
    expect(sinceStartText(1500)).toEqual({ text: 'מתחילת התיעוד אנחנו בפלוס של', amountAgorot: 1500, tone: 'plus' });
    expect(sinceStartText(-1500).text).toContain('במינוס');
    expect(sinceStartText(0).amountAgorot).toBeNull();
  });
  it('finds the earliest date', () => {
    expect(earliestDate([{ date: '2026-03-02' }, { date: '2025-12-30' }])).toBe('2025-12-30');
    expect(earliestDate([])).toBeNull();
  });
});
