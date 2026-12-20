import { useEffect, useRef, useState } from 'react';
import { sendNotice, sendNoticeToGroup } from '../../services/adminService';
import { makeStructuredNoticeId, sendStructuredNotice, type StructuredNoticeAttempt } from '../../services/structuredNoticeService';
import { auth } from '../../firebase/config';
import { useLang } from '../../i18n/useLang';
import { FilePicker, filePayload } from './NoticeFile';
import { NoticeTemplatePreview, NoticePreview } from './NoticeTemplatePreview';
import { ManualNoticeEditor } from './ManualNoticeEditor';
import { checkNoticeDraft, emptyNoticeDraft } from './noticeDraft';

export function NoticeForm({
  target,
  adminUid,
  groupUids,
  existing,
  onDone,
  onCancel,
}: {
  /** מזהה חשבון, 'all', או 'group' (עם groupUids) */
  target: string;
  adminUid?: string;
  groupUids?: string[];
  existing?: boolean;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  useLang();
  const active = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const running = useRef(false);
  const retry = useRef<StructuredNoticeAttempt>();
  const [draft, setDraft] = useState(emptyNoticeDraft);
  const [file, choose] = useState<File>();
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canCompose = Boolean(adminUid && target !== 'all' && !groupUids);
  const locked = busy || uncertain;
  const { content, error: invalidDraft } = checkNoticeDraft(draft);

  const run = async (remove: boolean) => {
    if (running.current || (remove && retry.current)) return;
    if (!remove && !text.trim()) {
      setError('יש לכתוב הודעה.');
      return;
    }
    if (!remove && canCompose && !retry.current && invalidDraft) {
      setError(invalidDraft);
      return;
    }
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      if (!remove && canCompose && adminUid && (content || retry.current)) {
        const account = auth.currentUser;
        if (!account || account.uid !== adminUid) throw Error('Account changed');
        if (!retry.current) {
          if (!content) throw Error('Invalid notice draft');
          const payload = await filePayload(file);
          if (!active.current || auth.currentUser !== account) throw Error('Account changed');
          retry.current = { uid: target, adminUid, operationId: makeStructuredNoticeId(),
            title: title.trim(), text: text.trim(), content, file: payload };
        }
        await sendStructuredNotice(retry.current);
        if (!active.current || auth.currentUser !== account) return;
        retry.current = undefined;
        setUncertain(false);
        onDone('ההודעה נשלחה. תקפוץ אצל המשתמש כשיפתח את האפליקציה.');
        return;
      }
      const sent = groupUids
        ? await sendNoticeToGroup(groupUids, title.trim(), text.trim(),await filePayload(file))
        : await sendNotice(target, title.trim(), remove ? '' : text.trim(),remove?null:await filePayload(file));
      if (!active.current) return;
      onDone(remove ? 'ההודעה הוסרה.' : target === 'all' || groupUids ? `ההודעה נשלחה ל-${sent} חשבונות.` : 'ההודעה נשלחה. תקפוץ אצל המשתמש כשיפתח את האפליקציה.');
    } catch (err) {
      if (!active.current) return;
      if ((err as { code?: string })?.code === 'functions/invalid-argument') retry.current = undefined;
      setUncertain(Boolean(retry.current));
      setError(retry.current ? 'לא התקבל אישור שליחה. אפשר לנסות שוב בלי ליצור הודעה כפולה.' :
        content && !remove ? 'השליחה נכשלה. יש לבדוק את הפרטים ולנסות שוב.' :
          'השליחה נכשלה. יש לבדוק חיבור ולנסות שוב.');
    } finally {
      running.current = false;
      if (active.current) setBusy(false);
    }
  };

  return (
    <div className="stack" role="group" aria-label="שליחת הודעה">
      <label className="field-label" htmlFor={`notice-title-${target}`}>כותרת (לא חובה)</label>
      <input id={`notice-title-${target}`} className="input" maxLength={80} disabled={locked} value={title} onChange={(e) => setTitle(e.target.value)} />
      <label className="field-label" htmlFor={`notice-text-${target}`}>
        {target === 'all' ? 'הודעה לכל החשבונות המאושרים' : groupUids ? `הודעה ל-${groupUids.length} החשבונות המסוננים` : 'הודעה'}
      </label>
      <textarea id={`notice-text-${target}`} className="input" rows={4} maxLength={1000} disabled={locked} value={text} onChange={(e) => setText(e.target.value)} />
      <FilePicker file={file} choose={choose} busy={locked}/>
      {canCompose && !locked && <NoticeTemplatePreview onUse={template => {
        setTitle(template.title);
        setText(template.text);
        setDraft(template.content);
        setError(null);
      }} />}
      {canCompose && !locked && <ManualNoticeEditor draft={draft} change={next => {
        setDraft(next);
        setError(null);
      }} />}
      {content && <NoticePreview template={{ title, text, content }} />}
      {canCompose && !locked && (draft.buttons.length > 0 || draft.poll) &&
        <button type="button" className="btn btn-outline" onClick={() => {
          setDraft(emptyNoticeDraft);
          setError(null);
        }}>הסרת הכפתורים והסקר</button>}
      <p className="muted small">ההודעה תופיע במסך ההתראות. אפשר לסגור את החלון או לדחות את התזכורת בחודש.</p>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <div className="form-actions">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run(false)}>{uncertain ? 'ניסיון שליחה חוזר' : 'שליחה'}</button>
        {existing ? (
          <button type="button" className="btn btn-outline" disabled={locked} onClick={() => void run(true)}>הסרת ההודעה הקיימת</button>
        ) : null}
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onCancel}>{uncertain ? 'סגירה ללא אישור שליחה' : 'ביטול'}</button>
      </div>
    </div>
  );
}
