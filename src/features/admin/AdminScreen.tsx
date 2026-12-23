import { AdminLog, useAdminLog } from './AdminLog';
import { AccountList, useAccountList } from './AccountList';
import { DailyActivity, ClientVersions, WeeklySignups } from './AdminCharts';
import { useAdminAccounts } from './useAdminAccounts';
import { Directory } from '../settings/Directory';
import { useMemo, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { ScreenHeader } from '../../components/ScreenHeader';
import { isAdminEmail } from '../../config/admin';
import { SectionItem, useOpenSection, useSectionHeader } from '../settings/SectionPages';

import { useReadyAuth } from '../auth/AuthContext';
import { useAdminMessages } from './useAdminMessages';
import { Development } from './Development';
import { Outgoing } from './Outgoing';

import { dateTime } from './adminDates';
import { Messages } from './AdminMessages';
import { SearchBox } from './SearchBox';
import { AdminVerification } from './AdminVerification';

/**
 * מסך מנהל: כל החשבונות ונתוני שימוש כלליים.
 * נפתח רק לחשבון המנהל; השרת בודק את ההרשאה בעצמו, ולכן גם גישה ישירה לכתובת לא חושפת נתונים.
 */
export function AdminScreen() {
  const { user } = useReadyAuth();
  if (!isAdminEmail(user.email) || (user as { offlineOnly?: boolean }).offlineOnly)
    return <Navigate to="/" replace />;
  return <AdminContent uid={user.uid} />;
}

function AdminContent({ uid }: { uid: string }) {
  const accounts = useAdminAccounts();
  const {
    needsVerification,
    data,
    error,
    loading,
    confirmAll,
    setConfirmAll,
    actionError,
    notice,

    approvalRequired,
    approvalBusy,
    toggleApproval,
    load,
    approveAll,
  } = accounts;
  const [targets, setTargets] = useState<string[]>();
  const [openId, openSection] = useOpenSection();
  useEffect(() => {
    if (openId !== 'outgoing') setTargets(undefined);
  }, [openId]);

  const header = useSectionHeader('ניהול מתקדם');
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [messageSearch, setMessageSearch] = useState('');
  const messages = useAdminMessages();
  const unanswered = messages.list?.filter((m) => !m.reply).length ?? 0;
  const audit = useAdminLog(openId);
  const accountList = useAccountList(accounts);
  function contact(uids: string[]) {
    setTargets(uids);
    openSection('outgoing');
  }
  const emailOf = useMemo(() => new Map((data?.users ?? []).map((u) => [u.uid, u.email] as const)), [data]);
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
                <DailyActivity data={data} openDay={openDay} setOpenDay={setOpenDay} />
              </SectionItem>

              <SectionItem id="development" title="הודעות לפיתוח">
                <Development />
              </SectionItem>
              <SectionItem id="outgoing" title="ניהול הודעות">
                <Outgoing key={uid} adminUid={uid} users={data.users} initial={targets} />
              </SectionItem>
              <SectionItem
                id="messages"
                title={`הודעות ממשתמשים${unanswered > 0 ? ` (${unanswered} ללא מענה)` : ''}`}
              >
                <div className="stack">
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
                <ClientVersions data={data} />
              </SectionItem>

              <SectionItem id="signups" title="הרשמות לפי שבוע">
                <WeeklySignups data={data} />
              </SectionItem>

              <SectionItem id="log" title="יומן פעולות מנהל">
                <AdminLog model={audit} />
              </SectionItem>

              <SectionItem id="accounts" title={`חשבונות (${data.users.length})`}>
                <AccountList model={accountList} contact={contact} />
              </SectionItem>
            </Directory>
          </>
        ) : null}
      </main>
    </div>
  );
}
