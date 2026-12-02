import { afterEach, describe, expect, it } from 'vitest';
import { EN } from './en';
import { setLangForTest } from './lang';
import { translateText } from './translate';
import { translateProps } from './translateProps';

afterEach(() => setLangForTest('he'));

describe('תרגום לאנגלית', () => {
  it('translates chat controls but preserves conversation names verbatim', () => {
    setLangForTest('en');
    expect(translateProps('h3', {children:'שיחות אחרונות'}).children).toBe('Recent conversations');
    expect(translateProps('button', {translate:'no',title:'סיכום חודשי',children:'סיכום חודשי'})).toEqual({translate:'no',title:'סיכום חודשי',children:'סיכום חודשי'});
    expect(translateText('חשיבה רגילה')).toBe('Normal thinking');
  });
  it('בעברית הטקסט נשאר כמות שהוא', () => {
    expect(translateText('הגדרות')).toBe('הגדרות');
  });

  it('באנגלית מתרגם טקסט מדויק ושומר רווחים בקצוות', () => {
    setLangForTest('en');
    expect(translateText('הגדרות')).toBe('Settings');
    expect(translateText(' הגדרות ')).toBe(' Settings ');
  });

  it('מתרגם תבניות עם ערכים דינמיים, כולל ערך שמתורגם בעצמו', () => {
    setLangForTest('en');
    expect(translateText('הקוד שגוי. נותרו 3 ניסיונות.')).toBe('Incorrect code. 3 attempts left.');
    expect(translateText('סיכום אוקטובר 2026')).toBe('Summary October 2026');
    expect(translateText('סכום (€)')).toBe('Amount (€)');
  });

  it('ביטוי שהורכב ממחרוזות מוכרות מתורגם, אבל רק אם כולו מוכר', () => {
    setLangForTest('en');
    expect(translateText('החודש אנחנו בפלוס')).toBe('This month we are in the black');
    expect(translateText('החודש אנחנו בשם כלשהו')).toBe('החודש אנחנו בשם כלשהו');
  });

  it('טקסט לא מוכר ללא עברית או עם עברית נשאר כמות שהוא', () => {
    setLangForTest('en');
    expect(translateText('Hello')).toBe('Hello');
    expect(translateText('טקסט שלא קיים במילון')).toBe('טקסט שלא קיים במילון');
  });

  it('לכל תבנית באנגלית אותם סימני {n} כמו בעברית', () => {
    for (const [he, en] of Object.entries(EN)) {
      const a = (he.match(/\{\d\}/g) ?? []).sort().join();
      const b = (en.match(/\{\d\}/g) ?? []).sort().join();
      expect(b, he).toBe(a);
    }
  });

  it('כותרות מסך עם שם המרחב מתורגמות', () => {
    setLangForTest('en');
    expect(translateText('הכנסות · ביתנו האהוב')).toBe('Income · ביתנו האהוב');
    expect(translateText('חובות · ביתנו האהוב')).toBe('Debts · ביתנו האהוב');
    expect(translateText('מעשרות · ביתנו האהוב')).toBe("Ma'aserot · ביתנו האהוב");
    expect(translateText('הוספת הוצאה · ביתנו האהוב')).toBe('Add expense · ביתנו האהוב');
    expect(translateText('סיכומים והשוואות')).toBe('Summaries & comparisons');
  });

  it('localizes system notifications, registration errors and Safari installation instructions', () => {
    setLangForTest('en');
    expect(translateText('התראות והודעות, 3 שלא נקראו')).toBe('Notifications and messages, 3 unread');
    expect(translateText('יצאה גרסה חדשה של האפליקציה. (1.0.88)')).toBe('A new app version is available. (1.0.88)');
    expect(translateText('כתובת המייל אינה תקינה. (קוד: auth/invalid-email)')).not.toMatch(/[א-ת]/);
    expect(translateText('ב־Safari פותחים את תפריט השיתוף ובוחרים „הוספה למסך הבית”.')).toContain('Add to Home Screen');
    expect(translateProps('input', { value: 'מזון', placeholder: 'שם פרטי' })).toEqual({ value: 'מזון', placeholder: 'First name' });
  });
});
