import { expect, it } from 'vitest';
import { recordNotice } from './SyncNotice';

it('retains both system alerts, suppresses same-day repeats and expires old notices', () => {
  const now = new Date(2026, 11, 3, 12).getTime();
  const backup = 'להמשך הגיבוי השבועי יש להגדיר פעם אחת סיסמת שחזור חדשה בהגדרות הגיבוי.';
  const orders = 'לא הצלחנו ליצור את פעולות הוראות הקבע. הן ייווצרו בפתיחה הבאה.';
  const list = recordNotice(recordNotice([], backup, now, 'backup'), orders, now + 50, 'standing');
  expect(recordNotice(list, backup, now + 100, 'backup')).toEqual(list);
  expect(list.map(n => n.kind)).toEqual(['standing', 'backup']);
  expect(list.map(n => n.body)).toEqual([orders, backup]);
  expect(recordNotice(list, backup, now + 86400000)).toHaveLength(3);
  expect(recordNotice(list, orders, now + 31 * 86400000)).toHaveLength(1);
});
