import { useState, useRef } from 'react';
import {
  MAX_ATOMIC_NOTICE_GROUP,
  MAX_NOTICE_GROUP_SELECTION,
  parseContent,
  type Content,
} from '../../../functions/notice-content.mjs';
import { type AdminUserRow } from '../../services/adminService';
import { isAdminEmail } from '../../config/admin';
import { NoticeEditor } from './NoticeEditor';
import { AdminPollResults } from './AdminPollResults';
import { createNoticeDelivery } from '../../services/outgoingDelivery';
import { auth } from '../../firebase/config';
import { FilePicker, filePayload } from './NoticeFile';
import { workspace, useRows, useHold, type Row } from './workspace';

type Draft = Row & { title: string; content: Content; file: Awaited<ReturnType<typeof filePayload>> };
type Sent = Pick<Draft, 'id' | 'text' | 'title'> & {
  count: number;
  createdAt: number;
  file: string | null;
  content: Content | null;
};
function restore(file: Draft['file']) {
  if (file)
    return new File([Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0))], file.name, { type: file.mime });
}

export function Outgoing({
  users,
  initial,
  adminUid,
}: {
  adminUid: string;
  users: AdminUserRow[];
  initial?: string[];
}) {
  const [deliver] = useState(() => createNoticeDelivery(adminUid));
  const drafts = useRows<Draft>('drafts');
  const hold = useHold();
  const [sent, show] = useState<Sent[]>();
  const [writing, open] = useState(!!initial);
  const [id, edit] = useState<string>();
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [content, setContent] = useState<Content>({ buttons: [] });
  const [file, choose] = useState<File>();
  const [busy, wait] = useState(false);
  const [status, tell] = useState('');
  const [all, broadcast] = useState(false);
  const [selected, select] = useState<string[]>(initial ?? []);
  const [term, search] = useState('');
  const top = useRef<HTMLDivElement>(null);
  const recipients = users.filter((u) => !isAdminEmail(u.email));
  const limit = content.buttons.length || content.poll ? MAX_ATOMIC_NOTICE_GROUP : MAX_NOTICE_GROUP_SELECTION;
  const available = recipients.filter((u) => selected.includes(u.uid));
  function start(d?: Draft) {
    if (busy) return;
    edit(d?.id || undefined);
    setTitle(d?.title ?? '');
    setText(d?.text ?? '');
    setContent(d?.content ?? { buttons: [] });
    choose(restore(d?.file ?? null));
    setCode(null);
    open(true);
    tell('');
    search('');
    broadcast(false);
    select(initial ?? []);
    top.current?.scrollIntoView({ block: 'start' });
  }
  async function run(task: () => Promise<void>) {
    if (busy) return;
    wait(true);
    tell('');
    try {
      await task();
    } catch {
      tell('הפעולה לא הושלמה. רעננו ובדקו את הרשימה לפני ניסיון נוסף.');
    } finally {
      wait(false);
    }
  }
  async function submit(send: boolean) {
    let extra: Content;
    try {
      extra = parseContent(content);
    } catch (e) {
      tell((e as Error).message);
      return;
    }
    if (
      send &&
      !window.confirm(all ? 'לשלוח לכל החשבונות המאושרים?' : 'לשלוח לנמענים שנבחרו (' + available.length + ')?')
    )
      return;
    await run(async () => {
      const account = auth.currentUser;
      if (account?.uid !== adminUid) throw Error('Account changed');
      const payload = await filePayload(file);
      if (auth.currentUser !== account) throw Error('Account changed');
      if (send) {
        const count = await deliver(
          { title, text, content: extra, file: payload },
          all ? 'all' : available.map((u) => u.uid),
        );
        if (count === undefined) return;
        tell('מספר החשבונות שאליהם נשלחה ההודעה ' + count + (id ? ' · הטיוטה המקורית נשמרה לשימוש חוזר.' : ''));
        show(undefined);
      } else {
        await workspace('drafts', 'save', {
          id: id ?? null,
          value: { title, text, content: extra, file: payload },
        });
        tell('הטיוטה נשמרה ללא שליחה.');
        await drafts.load();
      }
      open(false);
    });
  }
  return (
    <div className="stack admin-work" ref={top} style={{ scrollMarginTop: 90 }}>
      <div role="status">{status || drafts.error}</div>
      {writing ? (
        <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }} disabled={busy}>
          <label>
            כותרת (לא חובה)
            <input className="input" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            הודעת מערכת
            <textarea
              className="input"
              rows={4}
              maxLength={1000}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <NoticeEditor
            title={title}
            text={text}
            content={content}
            code={code}
            setCode={setCode}
            change={(d) => {
              setTitle(d.title);
              setText(d.text);
              setContent(d.content);
            }}
          />
          <FilePicker file={file} choose={choose} busy={busy} />
          <button
            className="btn btn-outline"
            disabled={code !== null || !text.trim()}
            onClick={() => void submit(false)}
          >
            שמירת טיוטה ללא שליחה
          </button>
          <label>
            <input type="checkbox" checked={all} onChange={(e) => broadcast(e.target.checked)} /> לכל החשבונות
            המאושרים
          </label>
          {!all && (
            <>
              <input
                className="input"
                type="search"
                aria-label="חיפוש נמענים"
                placeholder="חיפוש נמענים"
                value={term}
                onChange={(e) => search(e.target.value)}
              />
              <div className="recipients">
                {recipients
                  .filter((u) => (u.email || u.uid).toLowerCase().includes(term.toLowerCase()))
                  .map((u) => (
                    <label key={u.uid}>
                      <input
                        type="checkbox"
                        checked={selected.includes(u.uid)}
                        onChange={(e) =>
                          select(e.target.checked ? [...selected, u.uid] : selected.filter((x) => x !== u.uid))
                        }
                      />{' '}
                      <bdi>{u.email || u.uid}</bdi>
                    </label>
                  ))}
              </div>
              <button className="link-btn" onClick={() => select([])}>
                ניקוי בחירה ({available.length})
              </button>
              {available.length > limit && <p>{limit===MAX_ATOMIC_NOTICE_GROUP?"אפשר לבחור עד 250 נמענים בקבוצה.":"אפשר לבחור עד 500 נמענים בקבוצה."}</p>}
            </>
          )}
          <button
            className="btn btn-primary"
            disabled={code !== null || !text.trim() || (!all && (!available.length || available.length > limit))}
            onClick={() => void submit(true)}
          >
            {all ? 'שליחה לכולם' : 'שליחה לנבחרים (' + available.length + ')'}
          </button>
          <button className="link-btn" onClick={() => open(false)}>
            ביטול
          </button>
        </fieldset>
      ) : (
        <>
          <button className="btn btn-primary" disabled={busy} onClick={() => start()}>
            הודעת מערכת חדשה
          </button>
          <h3>טיוטות</h3>
          <p>לחיצה ארוכה על טיוטה פותחת עריכה ובחירת נמענים. השליחה דורשת אישור.</p>
          {drafts.rows.map((d) => (
            <article className="card stack" key={d.id} {...hold(() => start(d))}>
              <strong>{d.title || 'ללא כותרת'}</strong>
              <p dir="auto">{d.text}</p>
              <small>{d.file?.name}</small>
              <button className="btn btn-outline" disabled={busy} onClick={() => start(d)}>
                עריכה ובחירת נמענים
              </button>
              <button
                className="link-btn"
                disabled={busy}
                onClick={() => {
                  if (window.confirm('למחוק את הטיוטה?'))
                    void run(async () => {
                      await workspace('drafts', 'remove', { ids: [d.id] });
                      await drafts.load();
                    });
                }}
              >
                מחיקת טיוטה
              </button>
            </article>
          ))}
          {drafts.error && (
            <button className="link-btn" onClick={() => void drafts.load()}>
              רענון טיוטות
            </button>
          )}
          {drafts.more && (
            <button
              disabled={drafts.loading}
              className="link-btn"
              onClick={() => void drafts.load(drafts.rows.at(-1))}
            >
              עוד טיוטות
            </button>
          )}
          <button
            className="btn btn-outline"
            disabled={busy}
            onClick={() => void run(async () => show(await workspace<Sent[]>('sent', 'list')))}
          >
            {sent ? 'רענון הודעות שנשלחו' : 'הודעות שנשלחו'}
          </button>
          {sent?.length === 0 && <p>אין הודעות שנשלחו.</p>}
          {sent?.map((n) => (
            <article key={n.id} className="card stack">
              <strong>{n.title}</strong>
              <p dir="auto">{n.text}</p>
              <small>
                {new Date(n.createdAt).toLocaleString()} · נמענים {n.count} · {n.file}
              </small>
              <button
                className="link-btn"
                disabled={busy}
                onClick={() =>
                  start({ ...n, id: '', updatedAt: 0, file: null, content: n.content ?? { buttons: [] } })
                }
              >
                שימוש חוזר בטקסט ובכפתורים ללא קובץ
              </button>
              <button
                className="link-btn"
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      'למחוק את ההודעה אצל כל הנמענים, כולל קבצים ותוצאות סקר? עותקים שכבר הורדו יישארו במכשירים.',
                    )
                  )
                    void run(async () => {
                      const count = await workspace<number>('sent', 'remove', { id: n.id });
                      show(sent.filter((row) => row.id !== n.id));
                      tell('ההודעה הוסרה מ־' + count + ' חשבונות.');
                    });
                }}
              >
                מחיקה אצל כל הנמענים
              </button>
            </article>
          ))}
          <AdminPollResults uid={adminUid} />
        </>
      )}
      {busy && <p role="status">מבצע…</p>}
    </div>
  );
}
