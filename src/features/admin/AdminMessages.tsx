import {filePayload} from '../../services/noticeAttachments';
import { FilePicker } from './NoticeFile';
import { useState } from 'react';
import { deleteMessage, replyToMessage, type AdminMessage } from '../../services/adminService';
import { REPLY_TEMPLATES } from './adminTools';

import { dateTime } from './adminDates';

export function Messages({
  list,
  loadError,
  search,
  emailOf,
}: {
  list: AdminMessage[] | null;
  loadError: boolean;
  search: string;
  /** אימייל לפי מזהה חשבון, להודעות ישנות שנשמרו בלי אימייל */
  emailOf: ReadonlyMap<string, string>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [replyId, setReplyId] = useState<string | null>(null);
  const [file, choose] = useState<File>();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async (m: AdminMessage) => {
    if (!draft.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await replyToMessage(m.id, draft.trim(), await filePayload(file));
      setReplyId(null);
      setDraft('');
      choose(undefined);
    } catch {
      setError('המענה לא נשלח. יש לנסות שוב.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (m: AdminMessage) => {
    setBusy(true);
    setError(null);
    try {
      await deleteMessage(m.id);
    } catch {
      setError('המחיקה נכשלה.');
    } finally {
      setBusy(false);
    }
  };

  const q = search.trim().toLowerCase();
  const shown = (list ?? []).filter(
    (m) => !q || `${m.email || emailOf.get(m.uid) || ''} ${m.text} ${m.reply}`.toLowerCase().includes(q),
  );
  return (
    <div className="stack">
      {loadError ? (
        <p className="form-error" role="alert">
          לא הצלחנו לטעון את ההודעות. ייתכן שכללי Firestore החדשים עוד לא פורסמו.
        </p>
      ) : null}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      {list && shown.length === 0 ? <p className="muted">{q ? 'לא נמצאו הודעות.' : 'אין הודעות.'}</p> : null}
      <ul className="tx-list admin-list" aria-label="הודעות">
        {shown.map((m) => (
          <li key={m.id} className="txc">
            <div className="txc-top">
              <span className="txc-title" dir="ltr">
                {m.email || emailOf.get(m.uid) || 'חשבון שנמחק'}
              </span>
            </div>
            <div className="txc-note">
              {dateTime(m.createdAt)}
              {m.reply ? '' : ' · ללא מענה'}
            </div>
            <div style={{ whiteSpace: 'pre-wrap' }}>{m.text}</div>
            {m.reply ? (
              <div className="txc-note" style={{ whiteSpace: 'pre-wrap' }}>
                {`עניתי (${dateTime(m.repliedAt)}): ${m.reply}`}
              </div>
            ) : null}
            {replyId === m.id ? (
              <div className="stack">
                <label className="field-label" htmlFor={`reply-${m.id}`}>
                  תשובה (קופצת אצל המשתמש)
                </label>
                <div className="form-actions" aria-label="תבניות תשובה">
                  {REPLY_TEMPLATES.map((t) => (
                    <button
                      key={t.label}
                      type="button"
                      className="btn btn-outline btn-small"
                      onClick={() => setDraft(t.text)}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <textarea
                  id={`reply-${m.id}`}
                  className="input"
                  rows={3}
                  maxLength={1000}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
                <FilePicker file={file} choose={choose} busy={busy} />
                <div className="form-actions">
                  <button
                    type="button"
                    className="btn btn-primary reply-submit"
                    disabled={busy || !draft.trim()}
                    onClick={() => void send(m)}
                  >
                    שליחת תשובה
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={busy}
                    onClick={() => setReplyId(null)}
                  >
                    ביטול
                  </button>
                </div>
              </div>
            ) : (
              <div className="form-actions">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    setReplyId(m.id);
                    setDraft('');
                    choose(undefined);
                  }}
                >
                  {m.reply ? 'מענה נוסף' : 'מענה'}
                </button>
                <button type="button" className="btn btn-outline" disabled={busy} onClick={() => void remove(m)}>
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
