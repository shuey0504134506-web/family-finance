import {NoticeDownload,type FileInfo} from '../admin/NoticeFile';
import { PhoneCorrection, type PhoneDraft } from '../transactions/PhoneExpense';
import { privateStorage } from '../../services/devicePrivacy';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { collection, doc, setDoc } from 'firebase/firestore';
import { Link, useLocation } from 'react-router-dom';
import { type UpdateInfo } from '../../native/appUpdate';
import { ReleaseChanges, UpdateAction, useUpdateRunner } from '../../native/updateControls';
import { useDeferredUpdate } from '../../native/deferredUpdate';
import { NotificationDialog } from './NotificationDialog';
import { NoticeLinks } from './NoticeLinks';
import { NoticePoll } from './NoticePoll';
import type { NoticeSurvey } from '../../domain/noticeSurvey';
import type { NoticeLink } from '../../domain/noticeLinks';
import { snoozed } from './snooze';
import { ScreenHeader } from '../../components/ScreenHeader';
import { todayIso } from '../../domain/dates';
import { balanceAgorot, isGoodsDebt } from '../../domain/debt';
import { spaceOfItem } from '../../domain/spaces';
import { onSnapshot } from '../../firebase/cacheFirst';
import { db } from '../../firebase/config';
import { useDebts } from '../../hooks/useDebts';
import { subscribeApproval } from '../../services/approvalService';
import { sendMessageToAdmin, subscribeMyMessages } from '../../services/messageService';
import { useReadyAuth } from '../auth/AuthContext';
import { useLists } from '../lists/ListsContext';
import { useSpaces } from '../spaces/SpacesContext';
import { useSyncNotice } from '../sync/SyncNotice';
import './notifications.css';
import { useLang } from '../../i18n/useLang';
import { tr } from '../../i18n/translate';

interface Notice {
  links?: NoticeLink[];
  survey?: NoticeSurvey;
  file?:FileInfo;
  id: string;
  title: string;
  body: string;
  date: number;
  to?: string;
  admin?: boolean;
  reply?: boolean;
  popup?: boolean;
  phoneDraft?: PhoneDraft;
  processingUntil?: number;
  reminderKey?: string;
  update?: UpdateInfo;
}
type Flag = 'read' | 'shown' | 'hidden';
type Flags = Partial<Record<Flag, boolean>>;
const Context = createContext<{ items: Notice[]; flags: Record<string, Flags>; mark: (id: string, flag: Flag) => void }>({ items: [], flags: {}, mark: () => {} });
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
  const [admin, setAdmin] = useState<Notice[]>([]);
  const [replies, setReplies] = useState<Notice[]>([]);
  const [events, setEvents] = useState<Notice[]>([]);
  const [flagsReady, setFlagsReady] = useState(false);
  const storageKey = 'ff.notifications.flags.' + uid;
  const [localFlags, setLocalFlags] = useState<Record<string, Flags>>(() => {
    try { return JSON.parse(privateStorage.getItem(storageKey) ?? '{}') ?? {}; } catch { return {}; }
  });
  const [cloudFlags, setFlags] = useState<Record<string, Flags>>({});
  const flags = { ...cloudFlags };
  for (const [id, value] of Object.entries(localFlags)) flags[id] = { ...flags[id], ...value };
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
    const stopApproval = subscribeApproval(uid, ({ notices, state }) => setAdmin(notices.map(n => ({
      id: 'admin-' + n.id, title: n.title || 'הודעה מהמנהל', body: n.text, file: n.file, links: n.links,
      survey: state === 'approved' ? n.survey : undefined,
      date: n.createdAt ?? 0, admin: true, reply: true, popup: true,
    }))), () => setAdmin([]));
    const stopReplies = subscribeMyMessages(uid, messages => setReplies(messages.filter(m => m.reply).map(m => ({
      id: 'reply-' + m.id, title: 'תשובת המנהל לפנייה', body: m.reply, date: m.repliedAt ?? m.createdAt,
      admin: true, to: '/privacy',
    }))), () => setReplies([]));
    const stopFlags = onSnapshot(collection(db, 'users', uid, 'notificationState'), snap => {
      setFlagsReady(true);
      setFlags(Object.fromEntries(snap.docs.map(d => [d.id, d.data() as Flags])));
    }, () => setFlagsReady(true));
    const stopEvents = onSnapshot(collection(db, 'users', uid, 'notificationEvents'), snap => {
      setEvents(snap.docs.map(d => ({ ...d.data() as Notice, id: d.id, update: undefined, links: undefined, survey: undefined })));
    }, () => setEvents([]));
    return () => { stopApproval(); stopReplies(); stopFlags(); stopEvents(); };
  }, [uid, reportFailure]);

  function mark(id: string, flag: Flag) {
    const updated = { ...localFlags, [id]: { ...localFlags[id], [flag]: true } };
    setLocalFlags(updated);
    try { privateStorage.setItem(storageKey, JSON.stringify(updated)); } catch { /* Storage unavailable. */ }
    if (id.startsWith('update-') || id.startsWith('system-')) return;
    void setDoc(doc(db, 'users', uid, 'notificationState', id), { [flag]: true }, { merge: true })
      .catch((error: { code?: string }) => {
        if (error.code !== 'permission-denied') reportFailure('לא ניתן לשמור את מצב ההתראה.');
      });
  }

  useEffect(() => {
    const offline = () => record('אין חיבור לאינטרנט. אפשר להמשיך לעבוד: פעולות נשמרות במכשיר ויסונכרנו כשהחיבור יחזור.');
    if (!navigator.onLine) offline();
    window.addEventListener('offline', offline);
    return () => window.removeEventListener('offline', offline);
  }, [record]);
  const systemItems: Notice[] = notices.filter(n => now - n.date < 60 * DAY).map<Notice>(entry => {
    const n = { ...entry, reminderKey: JSON.stringify([entry.kind, entry.body]) };
    switch (n.kind) {
      case 'backup': return { ...n, title: 'גיבוי אוטומטי שבועי', to: '/settings?s=manage&panel=backup' };
      case 'standing': return { ...n, title: 'הוראות קבע' };
      case 'install': return { ...n, title: 'הורדה והתקנה', to: '/settings?s=about' };
      case 'inbox': return { ...n, title: 'הודעה חדשה מחשבון', admin: true, to: '/admin?s=messages' };
      default: return { ...n, title: 'התראת מערכת' };
    }
  });
  const taskItems = tasks.flatMap<Notice>(task => {
    const space = spaceOfItem(task, spaces);
    if (!space || task.done) return [];
    if (task.remind === 'daily' || task.remind === 'every-open') {
      return [{ id: 'reminder-' + task.id + '-' + today, title: task.title, date: Date.parse(today),
        body: nameOf(space) + ' · ' + tr(task.remind === 'daily' ? 'פעם ביום' : 'בכל כניסה לאפליקציה'),
        to: `/${space.key}/tasks#task-${task.id}` }];
    }
    if (task.remind !== 'date' || !task.remindDate || task.remindDate > today) return [];
    return [{ id: `task-${task.id}-${task.remindDate}`, title: task.title, date: Date.parse(task.remindDate),
      body: `${nameOf(space)} · ${tr(task.remindDate < today ? 'באיחור' : 'לביצוע היום')}`,
      to: `/${space.key}/tasks#task-${task.id}` }];
  });
  const debtItems = debts.flatMap<Notice>(debt => {
    const space = spaceOfItem(debt, spaces);
    const balance = balanceAgorot(debt);
    if (!space || !debt.dueDate || balance <= 0) return [];
    const days = (Date.parse(debt.dueDate) - Date.parse(today)) / DAY;
    const owe = debt.direction === 'owe';
    if (days > (owe ? 3 : 0)) return [];
    const status = days < 0 ? 'מועד הפירעון עבר' : days === 0 ? (owe ? 'לתשלום היום' : 'לקבלה היום') : 'מועד הפירעון מתקרב';
    const amount = isGoodsDebt(debt) ? '' : ' · ' + new Intl.NumberFormat(lang, { style: 'currency', currency: debt.currency ?? 'ILS' }).format(balance / 100);
    return [{ id: `debt-${debt.id}-${debt.dueDate}`, title: debt.name, body: nameOf(space) + ' · ' + tr(status) + amount,
      date: Date.parse(debt.dueDate), popup: owe && days <= 0, to: `/${space.key}/debts#debt-${debt.id}` }];
  });
  const updateItems: Notice[] = deferredUpdate ? [{
    id: `update-${deferredUpdate.info.kind}-${deferredUpdate.info.version}`,
    title: 'גרסה חדשה זמינה',
    body: `${deferredUpdate.info.kind === 'windows' ? 'יצאה גרסה חדשה של התוכנה.' : 'יצאה גרסה חדשה של האפליקציה.'} (${deferredUpdate.info.version})`,
    date: deferredUpdate.date,
    update: deferredUpdate.info,
  }] : [];
  const items = [...systemItems, ...updateItems, ...admin, ...replies.filter(r=>!admin.some(n=>n.id==='admin-'+r.id+'-'+r.date)), ...taskItems, ...debtItems, ...events.filter(n => (n.processingUntil ?? 0) <= now && (n.phoneDraft || now - n.date < 30 * DAY))]
    .filter(n => !flags[n.id]?.hidden).sort((a, b) => b.date - a.date);
  return <Context.Provider value={{ items, flags, mark }}>
    {children}
    {flagsReady && <NotificationPopup now={now} uid={uid} email={email} />}
  </Context.Provider>;
}

export function NotificationBell() {
  const { items, flags } = useContext(Context);
  const count = items.filter(n => !flags[n.id]?.read).length;
  return <Link to="/notifications" className="icon-btn notification-bell" aria-label={`התראות והודעות, ${count} שלא נקראו`}>
    <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
    </svg>
    {!!count && <span aria-hidden="true">{count > 99 ? '99+' : count}</span>}
  </Link>;
}

function NotificationReply({ notice, uid, email }: { notice: Notice; uid: string; email: string | null }) {
  const [draft, setDraft] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'queued' | 'error'>('idle');
  async function send() {
    setState('sending');
    try {
      setState(await sendMessageToAdmin(uid, email, `תגובה להודעה "${notice.title}" (${notice.id.slice(6)})\n\n${draft.trim()}`));
    } catch {
      setState('error');
    }
  }
  if (state === 'sent' || state === 'queued') return <p role="status">{state === 'sent' ? 'התגובה נשלחה' : 'התגובה ממתינה לחיבור'}</p>;
  return <div className="stack">
    <textarea className="input" aria-label="תגובה למנהל" value={draft} maxLength={1500} onChange={e => setDraft(e.target.value)} />
    <button type="button" className="btn btn-primary reply-submit" disabled={!draft.trim() || state === 'sending'} onClick={() => void send()}>שליחה</button>
    {state === 'error' && <p role="alert">לא ניתן לשלוח את התגובה. יש לנסות שוב.</p>}
  </div>;
}

function NotificationPopup({ uid, email, now }: { now: number; uid: string; email: string | null }) {
  const { items, flags, mark } = useContext(Context);
  const { pathname,hash } = useLocation();
  useEffect(()=>{
    if(!/^#(shopping-|task-|debt-)tel_[a-f0-9]{32}$/.test(hash))return;
    const reveal=()=>{
      const node=document.getElementById(hash.slice(1));
      if(!node)return false;
      node.scrollIntoView({block:'center'});
      node.animate?.([{outline:'2px solid currentColor'},{outline:'2px solid transparent'}],{duration:2400});
      return true;
    };
    if(reveal())return;
    const obs=new MutationObserver(()=>{if(reveal())obs.disconnect();});
    obs.observe(document.body,{subtree:true,childList:true});
    const timer=setTimeout(()=>obs.disconnect(),10000);
    return ()=>{clearTimeout(timer);obs.disconnect();};
  },[pathname,hash]);
  const [, refresh] = useState(0);
  let seen: string | null = null;
  try { seen = privateStorage.getItem('ff.notice.seen.' + uid); } catch { /* storage unavailable */ }
  const next = [...items].reverse().find(n => n.popup && !flags[n.id]?.shown && !snoozed(uid, n.reminderKey ?? n.id, now) &&
    (!n.reply || seen !== n.id.slice(6)));
  if (!next || /\/(edit|add|new|admin|notifications)(\/|$)/.test(pathname)) return null;
  function close() {
    if (!next) return;
    mark(next.id, 'shown');
  }
  return <NotificationDialog key={next.id} title={next.phoneDraft?tr('פעולה מהטלפון ממתינה להשלמה'):next.title} onClose={close}
    uid={uid} ids={[next.reminderKey ?? next.id]} onLater={() => refresh(n => n + 1)}>
      <p className="notification-body">{next.body}</p>
      {next.file&&<NoticeDownload file={next.file}/>}
      {next.links && <NoticeLinks links={next.links} onOpen={close} />}
      {next.survey && <NoticePoll uid={uid} survey={next.survey} />}
      {next.phoneDraft && <Link className="btn btn-primary" to={"/notifications#"+next.id} onClick={close}>השלמת הפעולה</Link>}
      {next.reply && <NotificationReply uid={uid} email={email} notice={next} />}
      {next.to && <Link className="btn btn-primary" to={next.to} onClick={close}>פתיחה</Link>}
  </NotificationDialog>;
}

function NotificationUpdate({ info, onStart }: { info: UpdateInfo; onStart: () => void }) {
  const runner = useUpdateRunner(info);
  return <>
    <ReleaseChanges changes={info.changes} changesEn={info.changesEn} />
    <UpdateAction info={info} runner={runner} onStart={onStart} />
  </>;
}

export function NotificationsScreen() {
  const { items, flags, mark } = useContext(Context);
  const { user } = useReadyAuth();
  const {hash}=useLocation();
  const [filter, setFilter] = useState('all');
  const visible = items.filter(n => filter === 'all' || (filter === 'admin' ? n.admin : !n.admin));
  const focus=items.find(n=>n.phoneDraft&&hash==="#"+n.id)?.id;
  useEffect(()=>{if(focus)document.getElementById(focus)?.scrollIntoView();},[focus]);
  return <div className="app-shell">
    <ScreenHeader title="התראות והודעות" />
    <main className="content stack">
      <select className="input" aria-label="סינון התראות" value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="all">הכול</option><option value="system">מערכת</option><option value="admin">מנהל</option>
      </select>
      {!visible.length && <p className="muted">אין התראות להצגה.</p>}
      {visible.map(n => <article className="card stack" id={n.id} key={n.id}>
        <h2 className="card-title">{n.phoneDraft?tr('פעולה מהטלפון ממתינה להשלמה'):n.title}</h2>
        <time className="muted small">{new Date(n.date).toLocaleDateString()}</time><p className="notification-body">{n.body}</p>
        {n.file&&<NoticeDownload file={n.file}/>}
        {n.links && <NoticeLinks links={n.links} onOpen={() => mark(n.id, 'read')} />}
        {n.survey && <NoticePoll uid={user.uid} survey={n.survey} />}
        {n.phoneDraft&&<PhoneCorrection uid={user.uid} id={n.id} draft={n.phoneDraft}/>}
        {n.update && <NotificationUpdate info={n.update} onStart={() => mark(n.id, 'read')} />}
        {n.to && <Link to={n.to} onClick={() => mark(n.id, 'read')}>פתיחה</Link>}
        {n.reply && <details><summary>השב</summary><NotificationReply uid={user.uid} email={user.email} notice={n} /></details>}
        <div className="form-actions">
          {!flags[n.id]?.read && <button type="button" className="btn btn-secondary" onClick={() => mark(n.id, 'read')}>סימון כנקראה</button>}
          {!n.phoneDraft&&<button type="button" className="btn btn-secondary" onClick={() => mark(n.id, 'hidden')}>הסרה</button>}
        </div>
      </article>)}
    </main>
  </div>;
}
