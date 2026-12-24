import { balanceAgorot, isGoodsDebt, type Debt } from '../../domain/debt';
import { spaceOfItem, type Space } from '../../domain/spaces';
import type { Task } from '../../domain/tasks';
import type { UpdateInfo } from '../../native/appUpdate';
import { NOTICE_RETENTION_MS, type SystemNotice } from '../sync/noticeHistory';
import type { Notice, Flags } from './notificationContext';
import { tr } from '../../i18n/translate';

const DAY = 86_400_000;

interface ReminderInput {
  tasks: readonly Task[];
  debts: readonly Debt[];
  spaces: readonly Space[];
  nameOf: (space: Space) => string;
  today: string;
  lang: string;
}

export function reminders({ tasks, debts, spaces, nameOf, today, lang }: ReminderInput) {
  const taskItems = tasks.flatMap<Notice>((task) => {
    const space = spaceOfItem(task, spaces);
    if (!space || task.done) return [];
    if (task.remind === 'daily' || task.remind === 'every-open') {
      return [
        {
          id: 'reminder-' + task.id + '-' + today,
          title: task.title,
          date: Date.parse(today),
          body: nameOf(space) + ' · ' + tr(task.remind === 'daily' ? 'פעם ביום' : 'בכל כניסה לאפליקציה'),
          to: `/${space.key}/tasks#task-${task.id}`,
        },
      ];
    }
    if (task.remind !== 'date' || !task.remindDate || task.remindDate > today) return [];
    return [
      {
        id: `task-${task.id}-${task.remindDate}`,
        title: task.title,
        date: Date.parse(task.remindDate),
        body: `${nameOf(space)} · ${tr(task.remindDate < today ? 'באיחור' : 'לביצוע היום')}`,
        to: `/${space.key}/tasks#task-${task.id}`,
      },
    ];
  });
  const debtItems = debts.flatMap<Notice>((debt) => {
    const space = spaceOfItem(debt, spaces);
    const balance = balanceAgorot(debt);
    if (!space || !debt.dueDate || balance <= 0) return [];
    const days = (Date.parse(debt.dueDate) - Date.parse(today)) / DAY;
    const owe = debt.direction === 'owe';
    if (days > (owe ? 3 : 0)) return [];
    const status =
      days < 0 ? 'מועד הפירעון עבר' : days === 0 ? (owe ? 'לתשלום היום' : 'לקבלה היום') : 'מועד הפירעון מתקרב';
    const amount = isGoodsDebt(debt)
      ? ''
      : ' · ' +
        new Intl.NumberFormat(lang, { style: 'currency', currency: debt.currency ?? 'ILS' }).format(balance / 100);
    return [
      {
        id: `debt-${debt.id}-${debt.dueDate}`,
        title: debt.name,
        body: nameOf(space) + ' · ' + tr(status) + amount,
        date: Date.parse(debt.dueDate),
        popup: owe && days <= 0,
        to: `/${space.key}/debts#debt-${debt.id}`,
      },
    ];
  });

  return [...taskItems, ...debtItems];
}

interface FeedInput {
  notices: readonly SystemNotice[];
  deferredUpdate?: { info: UpdateInfo; date: number } | null;
  admin: readonly Notice[];
  replies: readonly Notice[];
  events: readonly Notice[];
  scheduled: readonly Notice[];
  flags: Record<string, Flags>;
  now: number;
}
export function noticeFeed({ notices, deferredUpdate, admin, replies, events, scheduled, flags, now }: FeedInput) {
  const systemItems: Notice[] = notices
    .filter((n) => now - n.date < NOTICE_RETENTION_MS)
    .map<Notice>((entry) => {
      const n = { ...entry, reminderKey: JSON.stringify([entry.kind, entry.body]) };
      switch (n.kind) {
        case 'backup':
          return { ...n, title: 'גיבוי אוטומטי שבועי', to: '/settings?s=manage&panel=backup' };
        case 'standing':
          return { ...n, title: 'הוראות קבע' };
        case 'install':
          return { ...n, title: 'הורדה והתקנה', to: '/settings?s=about' };
        case 'inbox':
          return { ...n, title: 'הודעה חדשה מחשבון', admin: true, to: '/admin?s=messages' };
        default:
          return { ...n, title: 'התראת מערכת' };
      }
    });
  const updateItems: Notice[] = deferredUpdate
    ? [
        {
          id: `update-${deferredUpdate.info.kind}-${deferredUpdate.info.version}`,
          title: 'גרסה חדשה זמינה',
          body: `${deferredUpdate.info.kind === 'windows' ? 'יצאה גרסה חדשה של התוכנה.' : 'יצאה גרסה חדשה של האפליקציה.'} (${deferredUpdate.info.version})`,
          date: deferredUpdate.date,
          update: deferredUpdate.info,
        },
      ]
    : [];
  const adminIds = new Set(admin.map((notice) => notice.id));
  return [
    ...systemItems,
    ...updateItems,
    ...admin,
    ...replies.filter((r) => !adminIds.has('admin-' + r.id + '-' + r.date)),
    ...scheduled,
    ...events.filter((n) => (n.processingUntil ?? 0) <= now && (n.phoneDraft || now - n.date < 30 * DAY)),
  ]
    .filter((n) => !flags[n.id]?.hidden)
    .sort((a, b) => b.date - a.date);
}
