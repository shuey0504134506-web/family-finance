import { Directory } from '../settings/Directory';
import { useMemo, useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { ScreenHeader } from '../../components/ScreenHeader';
import { isAdminEmail } from '../../config/admin';
import {
  approveExistingAccounts,
  deleteAccountByAdmin,
  loadAdminLog,
  loadAdminOverview,
  setAccountNote,
  type AdminLogEntry,
  setAccountStatus,
  setApprovalRequired,
  subscribeApprovalRequired,
  type AdminOverview,
  type AdminUserRow,
} from '../../services/adminService';
import { saveFile } from '../../native/saveFile';
import {
  accountsCsv,
  FILTER_LABEL,
  logLine,
  platformLabel,
  selectAccounts,
  statusLabel,
  USAGE_LABEL,
  SORT_LABEL,
  type AccountFilter,
  type AccountSort,
} from './adminTools';
import { SectionItem, useOpenSection, useSectionHeader } from '../settings/SectionPages';

import { useReadyAuth } from '../auth/AuthContext';
import { useAdminMessages } from './useAdminMessages';
import { AdminPollResults } from './AdminPollResults';
import { NoticeTemplatePreview } from './NoticeTemplatePreview';
import { NoticeForm } from './NoticeForm';
import { dateTime, dateOnly } from './adminDates';
import { PaymentForm } from './PaymentForm';
import { AccountUsage } from './AccountUsage';
import { Messages } from './AdminMessages';
import { SearchBox } from './SearchBox';
import { AdminVerification } from './AdminVerification';

/**
 * מסך מנהל (קריאה בלבד): כל החשבונות ונתוני שימוש כלליים.
 * נפתח רק לחשבון המנהל; השרת בודק את ההרשאה בעצמו, ולכן גם גישה ישירה לכתובת לא חושפת נתונים.
 */
export function AdminScreen() {
  const { user } = useReadyAuth();
  if (!isAdminEmail(user.email) || (user as { offlineOnly?: boolean }).offlineOnly)
    return <Navigate to="/" replace />;
  return <AdminContent uid={user.uid} />;
}

function AdminContent({ uid }: { uid: string }) {
  const [needsVerification, setNeedsVerification] = useState(false);
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [confirmBlock, setConfirmBlock] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [payingUid, setPayingUid] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [noticeFor, setNoticeFor] = useState<string | null>(null);
  const [openId] = useOpenSection();
  const header = useSectionHeader('ניהול מתקדם');
  const [openDay, setOpenDay] = useState<string | null>(null);
  // פרטי בעל החשבון: פתוחים כברירת מחדל בחשבון שממתין להחלטה, וניתנים להצגה והסתרה בכפתור
  const [detailsOpen, setDetailsOpen] = useState<Record<string, boolean>>({});
  const [accountSearch, setAccountSearch] = useState('');
  const [filter, setFilter] = useState<AccountFilter>('all');
  const [sort, setSort] = useState<AccountSort>('lastSeen');
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [log, setLog] = useState<AdminLogEntry[] | null>(null);
  const [logError, setLogError] = useState(false);
  const [messageSearch, setMessageSearch] = useState('');
  const messages = useAdminMessages();
  const unanswered = messages.list?.filter((m) => !m.reply).length ?? 0;
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [approvalRequired, setApprovalRequiredState] = useState<boolean | null>(null);
  const [approvalBusy, setApprovalBusy] = useState(false);
  useEffect(() => subscribeApprovalRequired(setApprovalRequiredState), []);
  const toggleApproval = async () => {
    if (approvalRequired === null) return;
    setApprovalBusy(true);
    setActionError(null);
    try {
      await setApprovalRequired(!approvalRequired);
    } catch {
      setActionError(
        'השינוי נכשל. אם כללי האבטחה החדשים עוד לא פורסמו, יש לפרוס אותם קודם. אחרת, לבדוק חיבור ולנסות שוב.',
      );
    } finally {
      setApprovalBusy(false);
    }
  };

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    setNeedsVerification(false);
    loadAdminOverview()
      .then(setData)
      .catch((e: { code?: string }) => {
        if (e.code === 'functions/permission-denied' || e.code === 'functions/unauthenticated')
          setNeedsVerification(true);
        setError(
          e.code === 'functions/permission-denied'
            ? 'אין הרשאה.'
            : e.code === 'functions/not-found' || e.code === 'functions/unavailable'
              ? 'פונקציות השרת עוד לא פורסמו. יש לבצע את ההוראות בקובץ docs/ADMIN_SETUP.md.'
              : 'לא הצלחנו לטעון את הנתונים. יש לבדוק חיבור ולנסות שוב.',
        );
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  const change = async (row: AdminUserRow, status: 'approved' | 'pending' | 'blocked') => {
    setBusyUid(row.uid);
    setActionError(null);
    setConfirmBlock(null);
    try {
      await setAccountStatus(row.uid, status);
      load();
    } catch {
      setActionError('הפעולה נכשלה. יש לבדוק חיבור ולנסות שוב.');
    } finally {
      setBusyUid(null);
    }
  };

  const remove = async (row: AdminUserRow) => {
    setBusyUid(row.uid);
    setActionError(null);
    setConfirmDelete(null);
    try {
      await deleteAccountByAdmin(row.uid);
      setNotice('החשבון נמחק.');
      load();
    } catch {
      setActionError('המחיקה נכשלה. יש לבדוק חיבור ולנסות שוב.');
    } finally {
      setBusyUid(null);
    }
  };

  const approveAll = async () => {
    setConfirmAll(false);
    setActionError(null);
    try {
      const n = await approveExistingAccounts();
      setNotice(`אושרו ${n} חשבונות.`);
      load();
    } catch {
      setActionError('הפעולה נכשלה. יש לבדוק חיבור ולנסות שוב.');
    }
  };

  const exportCsv = async () => {
    setActionError(null);
    try {
      await saveFile('accounts.csv', accountsCsv(filteredUsers), 'text/csv;charset=utf-8');
    } catch {
      setActionError('הייצוא נכשל.');
    }
  };
  const saveNote = async (uid: string) => {
    setActionError(null);
    try {
      await setAccountNote(uid, noteDraft);
      setNoteFor(null);
      load();
    } catch {
      setActionError('שמירת ההערה נכשלה. יש לבדוק חיבור ולנסות שוב.');
    }
  };
  const loadLogNow = () => {
    setLogError(false);
    loadAdminLog()
      .then(setLog)
      .catch(() => setLogError(true));
  };
  useEffect(() => {
    if (openId === 'log' && log === null) loadLogNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);

  const emailOf = useMemo(() => new Map((data?.users ?? []).map((u) => [u.uid, u.email] as const)), [data]);
  const filteredUsers = useMemo(
    () => selectAccounts(data?.users ?? [], sort, filter, data?.generatedAt ?? 0, accountSearch, approvalRequired),
    [data, sort, filter, accountSearch, approvalRequired],
  );

  return (
    <div className="app-shell">
      <ScreenHeader {...header} />
      <main className="content" aria-busy={loading}>
        {loading && !data ? (
          <div className="card notice-card" role="status">
            טוען נתונים…
          </div>
        ) : needsVerification ? (
          <AdminVerification retry={load} />
        ) : error ? (
          <div className="card error-card" role="alert">
            <p>{error}</p>
            <button type="button" className="btn btn-secondary" onClick={load}>
              ניסיון חוזר
            </button>
          </div>
        ) : data ? (
          <>
            <Directory admin>
              <SectionItem id="summary" title="סיכום כללי">
                <div className="stack">
                  <dl className="detail-list">
                    <div>
                      <dt>חשבונות</dt>
                      <dd>{data.totals.accounts}</dd>
                    </div>
                    <div>
                      <dt>נכנסו ב-24 שעות</dt>
                      <dd>{data.totals.active24h}</dd>
                    </div>
                    <div>
                      <dt>נכנסו בשבוע</dt>
                      <dd>{data.totals.active7d}</dd>
                    </div>
                    <div>
                      <dt>נכנסו בחודש</dt>
                      <dd>{data.totals.active30d}</dd>
                    </div>
                    <div>
                      <dt>חשבונות חדשים בשבוע</dt>
                      <dd>{data.totals.newLast7d}</dd>
                    </div>
                    <div>
                      <dt>חסומים</dt>
                      <dd>{data.totals.disabled}</dd>
                    </div>
                    <div>
                      <dt>עם דרישת תשלום</dt>
                      <dd>{data.totals.paymentRequired}</dd>
                    </div>
                    <div>
                      <dt>{approvalRequired === false ? 'נרשמו בלי אישור (הדרישה כבויה)' : 'ממתינים לאישור'}</dt>
                      <dd>{data.totals.pending}</dd>
                    </div>
                    <div>
                      <dt>בלי החלטה (קיימים)</dt>
                      <dd>{data.totals.undecided}</dd>
                    </div>
                  </dl>
                  {data.totals.pending + data.totals.undecided > 0 && (
                    <div className="stack">
                      {confirmAll ? (
                        <div className="form-actions" role="alertdialog" aria-label="אישור">
                          <p className="muted small">
                            לאשר את כל החשבונות הממתינים והקיימים בלי החלטה? חשבונות חסומים לא ישתנו.
                          </p>
                          <button type="button" className="btn btn-primary" onClick={() => void approveAll()}>
                            כן, לאשר הכול
                          </button>
                          <button type="button" className="btn btn-secondary" onClick={() => setConfirmAll(false)}>
                            ביטול
                          </button>
                        </div>
                      ) : (
                        <button type="button" className="btn btn-secondary" onClick={() => setConfirmAll(true)}>
                          אישור כל החשבונות הקיימים
                        </button>
                      )}
                    </div>
                  )}
                  {notice ? (
                    <p className="muted small" role="status">
                      {notice}
                    </p>
                  ) : null}
                  {actionError ? (
                    <p className="form-error" role="alert">
                      {actionError}
                    </p>
                  ) : null}
                  {data.truncated ? <p className="muted small">מוצגים 1,000 החשבונות הראשונים בלבד.</p> : null}
                  <p className="muted small">
                    עודכן ב-{dateTime(data.generatedAt)}. מוצגים מספרים כלליים בלבד, בלי סכומים ובלי תוכן הפעולות.
                  </p>
                  <button type="button" className="btn btn-secondary" onClick={load} disabled={loading}>
                    {loading ? 'מרענן…' : 'רענון'}
                  </button>
                </div>
              </SectionItem>

              <SectionItem id="approval" title="אישור חשבונות חדשים">
                <div className="stack">
                  <p>
                    {approvalRequired === null
                      ? 'טוען…'
                      : approvalRequired
                        ? 'דרישת האישור פעילה: חשבון חדש ממתין עד שתאשר אותו.'
                        : 'דרישת האישור כבויה: חשבון חדש נכנס ומשתמש באפליקציה מיד, בלי אישור.'}
                  </p>
                  <p className="muted small">
                    אפשר להפעיל או לכבות בכל עת. כשהיא מופעלת, חשבונות ממתינים נעצרים עד אישור, וחשבונות שכבר אושרו
                    ממשיכים כרגיל.
                  </p>
                  <button
                    type="button"
                    className={approvalRequired ? 'btn btn-secondary' : 'btn btn-primary'}
                    disabled={approvalRequired === null || approvalBusy}
                    onClick={() => void toggleApproval()}
                  >
                    {approvalRequired ? 'כיבוי דרישת האישור' : 'הפעלת דרישת אישור'}
                  </button>
                </div>
              </SectionItem>

              <SectionItem id="activity" title="כניסות לאפליקציה (14 ימים)">
                <div className="stack">
                  <ul className="share-list" aria-label="פתיחות לפי יום">
                    {data.daily.map((d) => {
                      const max = Math.max(1, ...data.daily.map((x) => x.opens));
                      const isOpen = openDay === d.date;
                      return (
                        <li key={d.date}>
                          <button
                            type="button"
                            className="day-btn"
                            aria-expanded={isOpen}
                            disabled={d.opens === 0}
                            onClick={() => setOpenDay(isOpen ? null : d.date)}
                          >
                            <span className="row-between">
                              <span>
                                {d.date.slice(8)}/{d.date.slice(5, 7)}
                              </span>
                              <span>
                                {d.opens} פתיחות · {d.activeAccounts} חשבונות
                              </span>
                            </span>
                            <span className="share-bar share-income" aria-hidden="true">
                              <span
                                style={{ width: `${d.opens === 0 ? 0 : Math.max(2, (d.opens / max) * 100)}%` }}
                              />
                            </span>
                          </button>
                          {isOpen ? (
                            d.accounts ? (
                              <ul className="day-accounts">
                                {d.accounts.map((a) => (
                                  <li key={a.uid} className="row-between">
                                    <span className="day-email">{a.email || a.uid}</span>
                                    <span>{a.opens} פתיחות</span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="muted small">
                                הפירוט לפי חשבון זמין אחרי פריסה מחדש של פונקציות השרת.
                              </p>
                            )
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </SectionItem>

              <SectionItem
                id="messages"
                title={`הודעות ממשתמשים${unanswered > 0 ? ` (${unanswered} ללא מענה)` : ''}`}
              >
                <div className="stack">
                  {noticeFor === 'all' ? (
                    <NoticeForm
                      key={uid}
                      target="all"
                      adminUid={uid}
                      onCancel={() => setNoticeFor(null)}
                      onDone={(m) => {
                        setNoticeFor(null);
                        setNotice(m);
                      }}
                    />
                  ) : (
                    <button type="button" className="btn btn-outline" onClick={() => setNoticeFor('all')}>
                      הודעה לכל החשבונות
                    </button>
                  )}
                  {notice ? (
                    <p className="muted small" role="status">
                      {notice}
                    </p>
                  ) : null}
                  <NoticeTemplatePreview key={uid} />
                  <AdminPollResults uid={uid} />
                  <SearchBox value={messageSearch} onChange={setMessageSearch} label="חיפוש בהודעות" />
                  <Messages
                    list={messages.list}
                    loadError={messages.error}
                    search={messageSearch}
                    emailOf={emailOf}
                  />
                </div>
              </SectionItem>

              <SectionItem id="clients" title="פלטפורמות וגרסאות">
                <div className="stack">
                  {data.platforms ? (
                    <>
                      <dl className="detail-list">
                        {Object.entries(data.platforms)
                          .sort((a, b) => b[1] - a[1])
                          .map(([k, n]) => (
                            <div key={k}>
                              <dt>{platformLabel(k)}</dt>
                              <dd>{n}</dd>
                            </div>
                          ))}
                      </dl>
                      {data.versions && Object.keys(data.versions).length > 0 ? (
                        <>
                          <h3 className="section-title">גרסאות בשימוש</h3>
                          <dl className="detail-list">
                            {Object.entries(data.versions)
                              .sort((a, b) => b[0].localeCompare(a[0], 'en', { numeric: true }))
                              .map(([k, n]) => {
                                const [plat, ...ver] = k.split(' ');
                                return (
                                  <div key={k}>
                                    <dt dir="auto">{`${platformLabel(plat)} ${ver.join(' ')}`.trim()}</dt>
                                    <dd>{n}</dd>
                                  </div>
                                );
                              })}
                          </dl>
                        </>
                      ) : null}
                      <p className="muted small">
                        לפי הפתיחה האחרונה של כל חשבון. חשבון שלא פתח את האפליקציה מאז העדכון מופיע כ"לא ידוע".
                      </p>
                    </>
                  ) : (
                    <p className="muted small">הנתונים יופיעו אחרי פריסה מחדש של פונקציות השרת.</p>
                  )}
                </div>
              </SectionItem>

              <SectionItem id="signups" title="הרשמות לפי שבוע">
                <div className="stack">
                  {data.signups ? (
                    <ul className="share-list" aria-label="הרשמות לפי שבוע">
                      {data.signups.map((w) => {
                        const max = Math.max(1, ...data.signups!.map((x) => x.count));
                        return (
                          <li key={w.weekStart}>
                            <span className="row-between">
                              <span>{`שבוע מ-${w.weekStart.slice(8)}/${w.weekStart.slice(5, 7)}`}</span>
                              <span>{w.count} הרשמות</span>
                            </span>
                            <span className="share-bar share-income" aria-hidden="true">
                              <span
                                style={{ width: `${w.count === 0 ? 0 : Math.max(2, (w.count / max) * 100)}%` }}
                              />
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="muted small">הנתונים יופיעו אחרי פריסה מחדש של פונקציות השרת.</p>
                  )}
                </div>
              </SectionItem>

              <SectionItem id="log" title="יומן פעולות מנהל">
                <div className="stack">
                  {logError ? (
                    <p className="form-error" role="alert">
                      לא הצלחנו לטעון את היומן.
                    </p>
                  ) : null}
                  {log && log.length === 0 ? <p className="muted">עוד לא נרשמו פעולות.</p> : null}
                  <ul className="tx-list admin-list" aria-label="יומן פעולות">
                    {(log ?? []).map((e) => (
                      <li key={e.id} className="txc">
                        <div dir="auto">{logLine(e)}</div>
                        <div className="txc-note">{dateTime(e.at)}</div>
                      </li>
                    ))}
                  </ul>
                  <button type="button" className="btn btn-secondary" onClick={loadLogNow}>
                    רענון היומן
                  </button>
                </div>
              </SectionItem>

              <SectionItem id="accounts" title={`חשבונות (${data.users.length})`}>
                <div className="stack">
                  <SearchBox
                    value={accountSearch}
                    onChange={setAccountSearch}
                    label="חיפוש חשבון לפי אימייל או סטטוס"
                  />
                  <div className="segmented choice-grid" role="group" aria-label="סינון">
                    {(Object.keys(FILTER_LABEL) as AccountFilter[]).map((f) => (
                      <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                        {FILTER_LABEL[f]}
                      </button>
                    ))}
                  </div>
                  <label className="field-label" htmlFor="acc-sort">
                    מיון לפי
                  </label>
                  <select
                    id="acc-sort"
                    className="input"
                    value={sort}
                    onChange={(e) => setSort(e.target.value as AccountSort)}
                  >
                    {(Object.keys(SORT_LABEL) as AccountSort[]).map((k) => (
                      <option key={k} value={k}>
                        {SORT_LABEL[k]}
                      </option>
                    ))}
                  </select>
                  <p className="muted small">{`מוצגים ${filteredUsers.length} חשבונות`}</p>
                  <div className="form-actions">
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={filteredUsers.length === 0}
                      onClick={() => void exportCsv()}
                    >
                      ייצוא לאקסל (CSV)
                    </button>
                    {noticeFor !== 'group' ? (
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={filteredUsers.length === 0}
                        onClick={() => setNoticeFor('group')}
                      >
                        הודעה לחשבונות המסוננים
                      </button>
                    ) : null}
                  </div>
                  {noticeFor === 'group' ? (
                    <NoticeForm
                      key={uid}
                      target="group"
                      adminUid={uid}
                      groupUids={filteredUsers.filter((u) => !isAdminEmail(u.email)).map((u) => u.uid)}
                      onCancel={() => setNoticeFor(null)}
                      onDone={(m) => {
                        setNoticeFor(null);
                        setNotice(m);
                      }}
                    />
                  ) : null}
                  <ul className="tx-list admin-list" aria-label="חשבונות">
                    {filteredUsers.map((u) => (
                      <li key={u.uid} className={`txc${isAdminEmail(u.email) ? ' txc-admin' : ''}`}>
                        <div className="txc-top">
                          <span className="txc-title" dir="ltr">
                            {u.email || u.uid}
                          </span>
                        </div>
                        <div className="txc-mid">
                          <span className="txc-chips">
                            {isAdminEmail(u.email) ? (
                              <span className="txc-chip txc-chip-admin">חשבון מנהל</span>
                            ) : null}
                            <span className="txc-chip">{USAGE_LABEL[u.usage]}</span>
                            <span className="txc-chip">{statusLabel(u.status, approvalRequired)}</span>
                            {u.client ? (
                              <span
                                className="txc-chip"
                                dir="auto"
                              >{`${platformLabel(u.client.platform)}${u.client.version ? ` ${u.client.version}` : ''}`}</span>
                            ) : null}
                            {u.notice ? <span className="txc-chip">הודעה פעילה</span> : null}
                            {u.payment ? (
                              <span className="txc-chip">
                                {u.payment.dueAt <= data.generatedAt
                                  ? 'נעול לתשלום'
                                  : `תשלום עד ${dateOnly(u.payment.dueAt)}`}
                              </span>
                            ) : null}
                          </span>
                        </div>
                        {(() => {
                          const open =
                            detailsOpen[u.uid] ??
                            ((u.status === 'pending' && approvalRequired !== false) || u.status === 'none');
                          const d = u.details;
                          const empty = 'לא הוזן';
                          return (
                            <>
                              <button
                                type="button"
                                className="btn btn-outline btn-small"
                                aria-expanded={open}
                                onClick={() => setDetailsOpen((m) => ({ ...m, [u.uid]: !open }))}
                              >
                                {open ? 'הסתרת פרטים' : 'הצגת פרטים'}
                              </button>
                              {open ? (
                                d ? (
                                  <dl className="admin-details">
                                    <AccountUsage key={u.uid} uid={u.uid} />
                                    <div>
                                      <dt>שם</dt>
                                      <dd>{`${d.firstName} ${d.lastName}`.trim() || empty}</dd>
                                    </div>
                                    <div>
                                      <dt>טלפון</dt>
                                      <dd dir="ltr">{d.phone || empty}</dd>
                                    </div>
                                    <div>
                                      <dt>מייל</dt>
                                      <dd dir="ltr">{u.email || empty}</dd>
                                    </div>
                                    <div>
                                      <dt>שם העסק</dt>
                                      <dd>{d.businessName || empty}</dd>
                                    </div>
                                  </dl>
                                ) : (
                                  <p className="muted small">הפרטים יוצגו אחרי פריסה מחדש של פונקציות השרת.</p>
                                )
                              ) : null}
                            </>
                          );
                        })()}
                        <div className="txc-note">
                          נרשם: {dateTime(u.createdAt)} · כניסה אחרונה: {dateTime(u.lastSignInAt)}
                        </div>
                        {noteFor === u.uid ? (
                          <div className="stack">
                            <label className="field-label" htmlFor={`note-${u.uid}`}>
                              הערה פרטית (רק אתה רואה)
                            </label>
                            <textarea
                              id={`note-${u.uid}`}
                              className="input"
                              rows={2}
                              maxLength={500}
                              value={noteDraft}
                              onChange={(e) => setNoteDraft(e.target.value)}
                            />
                            <div className="form-actions">
                              <button
                                type="button"
                                className="btn btn-primary"
                                onClick={() => void saveNote(u.uid)}
                              >
                                שמירה
                              </button>
                              <button type="button" className="btn btn-secondary" onClick={() => setNoteFor(null)}>
                                ביטול
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="txc-note" style={{ whiteSpace: 'pre-wrap' }}>
                            {u.note ? `הערה: ${u.note} ` : ''}
                            <button
                              type="button"
                              className="link-btn"
                              onClick={() => {
                                setNoteFor(u.uid);
                                setNoteDraft(u.note ?? '');
                              }}
                            >
                              {u.note ? 'עריכת הערה' : 'הוספת הערה'}
                            </button>
                          </div>
                        )}
                        <div className="txc-note">
                          פעולות: {u.txTotal} בסך הכול, {u.tx7d} בשבוע האחרון · פתיחות בשבוע: {u.opens7d}
                        </div>
                        {isAdminEmail(u.email) ? null : noticeFor === u.uid ? (
                          <NoticeForm
                            key={`${uid}:${u.uid}`}
                            target={u.uid}
                            adminUid={uid}
                            existing={Boolean(u.notice)}
                            onCancel={() => setNoticeFor(null)}
                            onDone={(m) => {
                              setNoticeFor(null);
                              setNotice(m);
                              load();
                            }}
                          />
                        ) : payingUid === u.uid ? (
                          <PaymentForm
                            row={u}
                            onCancel={() => setPayingUid(null)}
                            onSaved={() => {
                              setPayingUid(null);
                              load();
                            }}
                          />
                        ) : confirmDelete === u.uid ? (
                          <div className="txc-confirm" role="alertdialog" aria-label="אישור מחיקה">
                            <span dir="auto">למחוק לצמיתות את {u.email} וכל הנתונים שלו? אי אפשר לשחזר.</span>
                            <span className="txc-confirm-actions">
                              <button type="button" className="btn btn-danger" onClick={() => void remove(u)}>
                                כן, למחוק
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={() => setConfirmDelete(null)}
                              >
                                ביטול
                              </button>
                            </span>
                          </div>
                        ) : confirmBlock === u.uid ? (
                          <div className="txc-confirm" role="alertdialog" aria-label="אישור חסימה">
                            <span>לחסום את החשבון? המשתמש ינותק ולא יוכל להיכנס.</span>
                            <span className="txc-confirm-actions">
                              <button
                                type="button"
                                className="btn btn-danger"
                                onClick={() => void change(u, 'blocked')}
                              >
                                כן, לחסום
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={() => setConfirmBlock(null)}
                              >
                                ביטול
                              </button>
                            </span>
                          </div>
                        ) : (
                          <div className="form-actions">
                            <button type="button" className="btn btn-outline" onClick={() => setPayingUid(u.uid)}>
                              {u.payment ? 'עריכת תשלום' : 'דרישת תשלום'}
                            </button>
                            <button type="button" className="btn btn-outline" onClick={() => setNoticeFor(u.uid)}>
                              הודעה
                            </button>
                            {u.status !== 'approved' && u.status !== 'blocked' && (
                              <button
                                type="button"
                                className="btn btn-primary"
                                disabled={busyUid === u.uid}
                                onClick={() => void change(u, 'approved')}
                              >
                                אישור
                              </button>
                            )}
                            {u.status === 'blocked' ? (
                              <button
                                type="button"
                                className="btn btn-outline"
                                disabled={busyUid === u.uid}
                                onClick={() => void change(u, 'approved')}
                              >
                                ביטול חסימה
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-outline"
                                disabled={busyUid === u.uid}
                                onClick={() => setConfirmBlock(u.uid)}
                              >
                                חסימה
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-outline"
                              disabled={busyUid === u.uid}
                              onClick={() => setConfirmDelete(u.uid)}
                            >
                              מחיקה
                            </button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              </SectionItem>
            </Directory>
          </>
        ) : null}
      </main>
    </div>
  );
}
