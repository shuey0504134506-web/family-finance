import { expect, it } from 'vitest';
import { recordNotice } from './SyncNotice';

it('retains both system alerts, suppresses same-day repeats and expires old notices', () => {
  const now = new Date(2026, 11, 3, 12).getTime();
  const backup = 'להמשך הגיבוי השבועי יש להגדיר פעם אחת סיסמת שחזור חדשה בהגדרות הגיבוי.';
  const orders = 'לא הצלחנו ליצור את פעולות הוראות הקבע. הן ייווצרו בפתיחה הבאה.';
  const list = recordNotice(recordNotice([], backup, now), orders, now + 50);
  expect(recordNotice(list, backup, now + 100)).toEqual(list);
  expect(list.map(n => n.body)).toEqual([orders, backup]);
  expect(recordNotice(list, backup, now + 86400000)).toHaveLength(3);
  expect(recordNotice(list, orders, now + 31 * 86400000)).toHaveLength(1);
});
