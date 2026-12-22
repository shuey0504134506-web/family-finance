import { expect, it } from 'vitest';
import { businessSpace, HOUSEHOLD_SPACE } from '../../domain/spaces';
import type { Task } from '../../domain/tasks';
import type { Debt } from '../../domain/debt';
import type { Notice } from './notificationContext';
import { noticeFeed, reminders } from './noticeFeed';

const day = 86_400_000;
const now = 100 * day;
const row = (id: string, date: number): Notice => ({ id, date, title: id, body: '' });

it('keeps a pending phone correction across retention boundaries and sorts visible items only', () => {
  const items = noticeFeed({
    now,
    notices: [
      { id: 'old', kind: 'install', date: now - 60 * day, body: '' },
      { id: 'backup', kind: 'backup', date: now, body: 'retry' },
    ],
    admin: [row('admin-m-8', 8)],
    replies: [row('m', 8), row('n', 9)],
    events: [
      row('expired', now - 30 * day),
      {
        ...row('phone', 1),
        phoneDraft: { amountText: '', counterparty: '', categoryId: '', payment: '', date: '' },
      },
      { ...row('busy', now), processingUntil: now + 1 },
      { ...row('ready', now), processingUntil: now },
    ],
    scheduled: [row('hidden', now)],
    flags: { hidden: { hidden: true }, n: { read: true } },
  });
  expect(items.map((n) => n.id)).toEqual(['backup', 'ready', 'n', 'admin-m-8', 'phone']);
  expect(items[0].to).toBe('/settings?s=manage&panel=backup');
});
it('filters the hidden business and completed rows and preserves deadlines and routes', () => {
  const task: Task = {
    id: 't',
    title: 'T',
    scope: 'business',
    businessId: 'b2',
    remind: 'daily',
    remindDate: '',
    done: false,
    createdAt: 1,
    updatedAt: 1,
  };
  const debt: Debt = {
    id: 'd',
    direction: 'owe',
    name: 'D',
    scope: 'household',
    category: 'A',
    amountAgorot: 100,
    date: '2026-12-10',
    dueDate: '2026-12-25',
    note: '',
    paymentMethod: 'cash',
    payments: [],
    createdAt: 1,
    updatedAt: 1,
  };
  const items = reminders({
    today: '2026-12-22',
    lang: 'en',
    nameOf: (s) => s.key,
    spaces: [HOUSEHOLD_SPACE, businessSpace('b2')],
    tasks: [task, { ...task, done: true }, { ...task, businessId: 'main' }],
    debts: [
      debt,
      { ...debt, id: 'later', dueDate: '2026-12-26' },
      { ...debt, id: 'today', dueDate: '2026-12-22' },
      { ...debt, direction: 'owed' },
    ],
  });
  expect(items.map((n) => [n.id, n.to, n.popup])).toEqual([
    ['reminder-t-2026-12-22', '/business.b2/tasks#task-t', undefined],
    ['debt-d-2026-12-25', '/household/debts#debt-d', false],
    ['debt-today-2026-12-22', '/household/debts#debt-today', true],
  ]);
});
