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
  expect(recordNotice(list, orders, now + 61 * 86400000)).toHaveLength(1);
});

it('upgrades a same-day non-popup and replaces previous-day matches for popups only', () => {
  const now = new Date(2026, 11, 3, 12).getTime();
  const later = new Date(2026, 11, 4, 12).getTime();
  const body = 'synthetic reminder';
  const old = recordNotice([], body, now, 'backup');
  const upgraded = recordNotice(old, body, now + 10, 'backup', true);
  expect(upgraded).toHaveLength(1);
  expect(upgraded[0].popup).toBe(true);
  expect(upgraded[0].id).not.toBe(old[0].id);
  expect(recordNotice(upgraded, body, now + 20, 'backup', true)).toEqual(upgraded);
  const newer = recordNotice(old, body, later, 'backup', true);
  expect(newer).toHaveLength(1);
  expect(newer[0]).toMatchObject({ popup: true, date: later });
  expect(newer[0].id).not.toBe(old[0].id);
  expect(recordNotice(old, body, later, 'standing', true)).toHaveLength(2);
});

it('retains at most 100 rows after adding a distinct notice', () => {
  const now = Date.now();
  const existing = Array.from({ length: 100 }, (_, i) => ({
    id: 'system-synthetic-' + i, kind: 'backup' as const, body: String(i), date: now - i,
  }));
  const rows = recordNotice(existing, 'new', now, 'backup');
  expect(rows).toHaveLength(100);
  expect(rows[0].body).toBe('new');
  expect(rows.slice(1)).toEqual(existing.slice(0, 99));
});
