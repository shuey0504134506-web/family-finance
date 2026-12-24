import { listNotice } from '../../native/listNotice';
import { useAdminAccounts } from './useAdminAccounts';
import { useMemo, useState } from 'react';
import { isAdminEmail } from '../../config/admin';
import { setAccountNote } from '../../services/adminService';
import { saveFile } from '../../native/saveFile';
import {
  accountsCsv,
  FILTER_LABEL,
  platformLabel,
  selectAccounts,
  statusLabel,
  USAGE_LABEL,
  SORT_LABEL,
  type AccountFilter,
  type AccountSort,
} from './adminTools';

import { dateTime, dateOnly } from './adminDates';
import { PaymentForm } from './PaymentForm';
import { AccountUsage } from './AccountUsage';
import { SearchBox } from './SearchBox';

export function useAccountList(accounts: ReturnType<typeof useAdminAccounts>) {
  const { data, approvalRequired, setActionError, load } = accounts;
  const [payingUid, setPayingUid] = useState<string | null>(null);

  // פרטי בעל החשבון: פתוחים כברירת מחדל בחשבון שממתין להחלטה, וניתנים להצגה והסתרה בכפתור
  const [detailsOpen, setDetailsOpen] = useState<Record<string, boolean>>({});
  const [accountSearch, setAccountSearch] = useState('');
  const [filter, setFilter] = useState<AccountFilter>('all');
  const [sort, setSort] = useState<AccountSort>('lastSeen');
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const filteredUsers = useMemo(
    () => selectAccounts(data?.users ?? [], sort, filter, data?.generatedAt ?? 0, accountSearch, approvalRequired),
    [data, sort, filter, accountSearch, approvalRequired],
  );

  const exportCsv = async () => {
    setActionError(null);
    try {
      listNotice(await saveFile('accounts.csv', accountsCsv(filteredUsers), 'text/csv;charset=utf-8'));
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
  return {
    accounts,
    payingUid,
    setPayingUid,
    detailsOpen,
    setDetailsOpen,
    accountSearch,
    setAccountSearch,
    filter,
    setFilter,
    sort,
    setSort,
    noteFor,
    setNoteFor,
    noteDraft,
    setNoteDraft,
    filteredUsers,
    exportCsv,
    saveNote,
  };
}
export function AccountList({
  model,
  contact,
}: {
  model: ReturnType<typeof useAccountList>;
  contact: (uids: string[]) => void;
}) {
  const {
    accounts,
    payingUid,
    setPayingUid,
    detailsOpen,
    setDetailsOpen,
    accountSearch,
    setAccountSearch,
    filter,
    setFilter,
    sort,
    setSort,
    noteFor,
    setNoteFor,
    noteDraft,
    setNoteDraft,
    filteredUsers,
    exportCsv,
    saveNote,
  } = model;
  const {
    data,
    load,
    busyUid,
    confirmBlock,
    setConfirmBlock,
    confirmDelete,
    setConfirmDelete,
    approvalRequired,
    change,
    remove,
  } = accounts;
  if (!data) return null;
  return (
    <div className="stack">
      <SearchBox value={accountSearch} onChange={setAccountSearch} label="חיפוש חשבון לפי אימייל או סטטוס" />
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
        <button
          type="button"
          className="btn btn-outline"
          disabled={filteredUsers.length === 0}
          onClick={() => {
            contact(filteredUsers.filter((u) => !isAdminEmail(u.email)).map((u) => u.uid));
          }}
        >
          הודעה לחשבונות המסוננים
        </button>
      </div>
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
                {isAdminEmail(u.email) ? <span className="txc-chip txc-chip-admin">חשבון מנהל</span> : null}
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
                    {u.payment.dueAt <= data.generatedAt ? 'נעול לתשלום' : `תשלום עד ${dateOnly(u.payment.dueAt)}`}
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
                  <button type="button" className="btn btn-primary" onClick={() => void saveNote(u.uid)}>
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
            {isAdminEmail(u.email) ? null : payingUid === u.uid ? (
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
                  <button type="button" className="btn btn-secondary" onClick={() => setConfirmDelete(null)}>
                    ביטול
                  </button>
                </span>
              </div>
            ) : confirmBlock === u.uid ? (
              <div className="txc-confirm" role="alertdialog" aria-label="אישור חסימה">
                <span>לחסום את החשבון? המשתמש ינותק ולא יוכל להיכנס.</span>
                <span className="txc-confirm-actions">
                  <button type="button" className="btn btn-danger" onClick={() => void change(u, 'blocked')}>
                    כן, לחסום
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => setConfirmBlock(null)}>
                    ביטול
                  </button>
                </span>
              </div>
            ) : (
              <div className="form-actions">
                <button type="button" className="btn btn-outline" onClick={() => setPayingUid(u.uid)}>
                  {u.payment ? 'עריכת תשלום' : 'דרישת תשלום'}
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    contact([u.uid]);
                  }}
                >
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
  );
}
