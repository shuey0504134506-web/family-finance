import { useNotificationInbox } from './useNotificationInbox';
import { NoticeDownload } from '../admin/NoticeFile';
import { PhoneCorrection } from '../transactions/PhoneExpense';
import { useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useDeferredUpdate } from '../../native/deferredUpdate';
import { NoticeLinks } from './NoticeLinks';
import { NoticePoll } from './NoticePoll';
import { ScreenHeader } from '../../components/ScreenHeader';
import { todayIso } from '../../domain/dates';
import { noticeFeed, reminders } from './noticeFeed';

import { useDebts } from '../../hooks/useDebts';
import { useReadyAuth } from '../auth/AuthContext';
import { useLists } from '../lists/ListsContext';
import { useSpaces } from '../spaces/SpacesContext';
import { useSyncNotice } from '../sync/SyncNotice';
import './notifications.css';
import { useLang } from '../../i18n/useLang';
import { tr } from '../../i18n/translate';
import { Context } from './notificationContext';
import { NotificationPopup } from './NotificationPopup';
import { NotificationUpdate } from './NotificationUpdate';
import { NotificationReply } from './NotificationReply';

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
  const scheduled = useMemo(
    () => reminders({ tasks, debts, spaces, nameOf, today, lang }),
    [tasks, debts, spaces, nameOf, today, lang],
  );
  const items = noticeFeed({ notices, deferredUpdate, admin, replies, events, scheduled, flags, now });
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
