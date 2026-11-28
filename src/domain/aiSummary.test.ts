import { describe, expect, it } from "vitest";
import { buildAiData, questionKeywords } from "./aiSummary";

describe("questionKeywords", () => {
  it('never searches for casual conversational words', () => {
    expect(questionKeywords('מה המצב')).toEqual([]);
    expect(questionKeywords('לא הבנתי')).toEqual([]);
  });
  it("מסיר מילות שאלה כלליות ומוסיף צורה בלי אות שימוש", () => {
    const k = questionKeywords("כמה הוצאתי לכבוד שבת קודש החודש?");
    expect(k).toContain("שבת");
    expect(k).toContain("קודש");
    expect(k).not.toContain("כמה");
    expect(questionKeywords("כמה הלך לשבת")).toContain("שבת");
  });
});

describe("buildAiData", () => {
  const item = (date: string, note: string, amountAgorot = 1000) =>
    ({
      date,
      note,
      type: "expense",
      amountAgorot,
      categoryName: "אוכל",
      counterparty: "סופר",
      paymentMethod: "cash",
      yearMonth: date.slice(0, 7),
    }) as never;
  const base = {
    spaceName: "בית",
    scopeLabel: "משק בית",
    today: "2026-11-06",
    selected: "2026-11",
    months: [],
    budgets: [],
    savingsGoal: null,
    debts: [],
    standingOrders: [],
    categories: [],
  };

  it("preserves the primary currency and flags amounts excluded by missing rates", () => {
    const out = buildAiData({ ...base, items: [], currency: "USD", omittedForeignTransactions: 2 });
    expect(out.currency).toBe("USD");
    expect(out.omittedForeignTransactions).toBe(2);
  });
  it('calculates today separately from the selected month and keyword matches', () => {
    const out = buildAiData({ ...base, selected: '2026-10', items: [item('2026-11-06','today',1234),item('2026-11-05','המצב',32000)] }, 'מה המצב');
    expect(out.todayTotals).toEqual({date:'2026-11-06',income:0,expenses:12.34,count:1});
    expect(out.todayTransactions).toContain('today');
    expect(out.matchedExpenseTotals).toEqual([]);
  });

  it("שולח פעולות החודש הנבחר בנפרד וסיכום חודשי על כל ההיסטוריה", () => {
    const items = [item("2026-11-02", "לכבוד שבת"), item("2025-01-05", "ישן")];
    const out = buildAiData({ ...base, items });
    expect(String(out.selectedMonthTransactions)).toContain("לכבוד שבת");
    expect(String(out.selectedMonthTransactions)).not.toContain("ישן");
    expect(String(out.monthlyCategoryTotals)).toContain("2025-01|E|אוכל|10");
  });

  it("מוסיף פעולות ישנות רק כשהן קשורות לשאלה", () => {
    const old = Array.from({ length: 1600 }, (_, i) =>
      item(
        `2024-01-${String((i % 28) + 1).padStart(2, "0")}`,
        i === 0 ? "ארוחת שבת מיוחדת" : "רגיל",
        100 + i,
      ),
    );
    const withQuestion = buildAiData(
      { ...base, items: old },
      "כמה הוצאתי על שבת",
    );
    const without = buildAiData({ ...base, items: old }, "");
    expect(String(withQuestion.relatedOlderTransactions)).toContain("ארוחת שבת מיוחדת");
    expect(String(without.relatedOlderTransactions)).not.toContain("ארוחת שבת מיוחדת");
  });

  it("נשאר קטן גם עם היסטוריה גדולה מאוד", () => {
    const many = Array.from({ length: 20000 }, (_, i) =>
      item(`2023-0${(i % 9) + 1}-10`, "רגיל " + i, 100 + i),
    );
    const out = buildAiData({ ...base, items: many }, "כמה הוצאתי על רגיל");
    expect(JSON.stringify(out).length).toBeLessThanOrEqual(70_000);
    expect(out.yearlyTotals).toBeTruthy();
  });

  it("מחשב התאמות בכל ההיסטוריה גם כאשר מדגם הפעולות נחתך", () => {
    const many = Array.from({ length: 400 }, () => item("2025-09-10", "שבת", 250));
    const out = buildAiData({ ...base, items: many }, "כמה הוצאתי על שבת");
    expect(out.matchedExpenseTotals).toEqual([{ month: "2025-09", amount: 1000, count: 400 }]);
    expect(out.coverage).toMatchObject({ matchedOlderTotal: 400, matchedOlderIncluded: 250 });
  });
});
