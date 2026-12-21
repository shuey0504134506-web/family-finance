import { useNotificationInbox } from './useNotificationInbox';
import { NoticeDownload } from '../admin/NoticeFile';
import { PhoneCorrection } from '../transactions/PhoneExpense';
import { useContext, useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useDeferredUpdate } from '../../native/deferredUpdate';
import { NoticeLinks } from './NoticeLinks';
import { NoticePoll } from './NoticePoll';
import { ScreenHeader } from '../../components/ScreenHeader';
import { todayIso } from '../../domain/dates';
import { balanceAgorot, isGoodsDebt } from '../../domain/debt';
import { spaceOfItem } from '../../domain/spaces';
import { useDebts } from '../../hooks/useDebts';
import { useReadyAuth } from '../auth/AuthContext';
import { useLists } from '../lists/ListsContext';
import { useSpaces } from '../spaces/SpacesContext';
import { useSyncNotice } from '../sync/SyncNotice';
import './notifications.css';
import { useLang } from '../../i18n/useLang';
import { tr } from '../../i18n/translate';
import { type Notice, Context } from './notificationContext';
import { NotificationPopup } from './NotificationPopup';
import { NotificationUpdate } from './NotificationUpdate';
import { NotificationReply } from './NotificationReply';

const DAY = 86_400_000;

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const lang = useLang();
  const { user } = useReadyAuth();
  const { uid, email } = user;
  const { spaces, nameOf } = useSpaces();
  const { reportFailure, record, notices } = useSyncNotice();
  const { tasks } = useLists();
  const { debts } = useDebts(uid);
  const deferredUpdate = useDeferredUpdate();
  const { admin, replies, events, flagsReady, flags, mark } = useNotificationInbox(uid, reportFailure);
  const [now, setNow] = useState(Date.now);
  const today = todayIso(new Date(now));
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  useEffect(() => {
    const offline = () =>
      record('אין חיבור לאינטרנט. אפשר להמשיך לעבוד: פעולות נשמרות במכשיר ויסונכרנו כשהחיבור יחזור.');
    if (!navigator.onLine) offline();
    window.addEventListener('offline', offline);
    return () => window.removeEventListener('offline', offline);
  }, [record]);
  const systemItems: Notice[] = notices
    .filter((n) => now - n.date < 60 * DAY)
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
  const items = [
    ...systemItems,
    ...updateItems,
    ...admin,
    ...replies.filter((r) => !adminIds.has('admin-' + r.id + '-' + r.date)),
    ...taskItems,
    ...debtItems,
    ...events.filter((n) => (n.processingUntil ?? 0) <= now && (n.phoneDraft || now - n.date < 30 * DAY)),
  ]
    .filter((n) => !flags[n.id]?.hidden)
    .sort((a, b) => b.date - a.date);
  return (
    <Context.Provider value={{ items, flags, mark }}>
      {children}
      {flagsReady && <NotificationPopup now={now} uid={uid} email={email} />}
    </Context.Provider>
  );
}

export function NotificationBell() {
  const { items, flags } = useContext(Context);
  const count = items.filter((n) => !flags[n.id]?.read).length;
  return (
    <Link
      to="/notifications"
      className="icon-btn notification-bell"
      aria-label={`התראות והודעות, ${count} שלא נקראו`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        width="24"
        height="24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
      </svg>
      {!!count && <span aria-hidden="true">{count > 99 ? '99+' : count}</span>}
    </Link>
  );
}

export function NotificationsScreen() {
  const { items, flags, mark } = useContext(Context);
  const { user } = useReadyAuth();
  const { hash } = useLocation();
  const [filter, setFilter] = useState('all');
  const visible = items.filter((n) => filter === 'all' || (filter === 'admin' ? n.admin : !n.admin));
  const focus = items.find((n) => n.phoneDraft && hash === '#' + n.id)?.id;
  useEffect(() => {
    if (focus) document.getElementById(focus)?.scrollIntoView();
  }, [focus]);
  return (
    <div className="app-shell">
      <ScreenHeader title="התראות והודעות" />
      <main className="content stack">
        <select
          className="input"
          aria-label="סינון התראות"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">הכול</option>
          <option value="system">מערכת</option>
          <option value="admin">מנהל</option>
        </select>
        {!visible.length && <p className="muted">אין התראות להצגה.</p>}
        {visible.map((n) => (
          <article className="card stack" id={n.id} key={n.id}>
            <h2 className="card-title">{n.phoneDraft ? tr('פעולה מהטלפון ממתינה להשלמה') : n.title}</h2>
            <time className="muted small">{new Date(n.date).toLocaleDateString()}</time>
            <p className="notification-body">{n.body}</p>
            {n.file && <NoticeDownload file={n.file} />}
            {n.links && <NoticeLinks links={n.links} onOpen={() => mark(n.id, 'read')} />}
            {n.survey && <NoticePoll uid={user.uid} survey={n.survey} />}
            {n.phoneDraft && <PhoneCorrection uid={user.uid} id={n.id} draft={n.phoneDraft} />}
            {n.update && <NotificationUpdate info={n.update} onStart={() => mark(n.id, 'read')} />}
            {n.to && (
              <Link to={n.to} onClick={() => mark(n.id, 'read')}>
                פתיחה
              </Link>
            )}
            {n.reply && (
              <details>
                <summary>השב</summary>
                <NotificationReply uid={user.uid} email={user.email} notice={n} />
              </details>
            )}
            <div className="form-actions">
              {!flags[n.id]?.read && (
                <button type="button" className="btn btn-secondary" onClick={() => mark(n.id, 'read')}>
                  סימון כנקראה
                </button>
              )}
              {!n.phoneDraft && (
                <button type="button" className="btn btn-secondary" onClick={() => mark(n.id, 'hidden')}>
                  הסרה
                </button>
              )}
            </div>
          </article>
        ))}
      </main>
    </div>
  );
}
