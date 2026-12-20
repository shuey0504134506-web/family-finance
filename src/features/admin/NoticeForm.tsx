import { useEffect, useRef, useState } from 'react';
import { sendNotice, sendNoticeToGroup } from '../../services/adminService';
import {
  makeStructuredNoticeId, prepareStructuredBroadcast, sendStructuredNotice,
  type BroadcastPlan, type StructuredNoticeAttempt,
} from '../../services/structuredNoticeService';
import { auth } from '../../firebase/config';
import { useLang } from '../../i18n/useLang';
import { FilePicker, filePayload } from './NoticeFile';
import { NoticeTemplatePreview, NoticePreview } from './NoticeTemplatePreview';
import { ManualNoticeEditor } from './ManualNoticeEditor';
import { checkNoticeDraft, emptyNoticeDraft } from './noticeDraft';
import { MAX_ATOMIC_NOTICE_GROUP, MAX_NOTICE_GROUP_SELECTION } from '../../../functions/notice-content.mjs';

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
  // Capture the explicit selection when the form opens; later filters cannot widen the send.
  const [group] = useState(() => groupUids ? [...new Set(groupUids)] : undefined);
  const [confirmGroup, setConfirmGroup] = useState(false);
  const [broadcastPlan, setBroadcastPlan] = useState<{ operationId: string; audience: BroadcastPlan; account: typeof auth.currentUser }>();
  const confirming = confirmGroup || Boolean(broadcastPlan);
  const confirmation = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (confirming) confirmation.current?.focus(); }, [confirming]);
  const [draft, setDraft] = useState(emptyNoticeDraft);
  const [file, choose] = useState<File>();
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canCompose = Boolean(adminUid && (!group || (group.length > 0 && group.length <= MAX_ATOMIC_NOTICE_GROUP)));
  const broadcast = target === 'all';
  const groupTooLarge = Boolean(group && group.length > MAX_NOTICE_GROUP_SELECTION);
  const locked = busy || uncertain || confirming;
  const { content, error: invalidDraft } = checkNoticeDraft(draft);

  const run = async (remove: boolean, confirmed = false) => {
    if (running.current || groupTooLarge || (remove && retry.current)) return;
    if (!remove && !text.trim()) {
      setError('יש לכתוב הודעה.');
      return;
    }
    if (!remove && canCompose && !retry.current && invalidDraft) {
      setError(invalidDraft);
      return;
    }
    if (!remove && group && !retry.current && !confirmed) {
      if (!group.length) return;
      setConfirmGroup(true);
      setError(null);
      return;
    }
    running.current = true;
    setConfirmGroup(false);
    setBroadcastPlan(undefined);
    setBusy(true);
    setError(null);
    try {
      const account = auth.currentUser;
      if (adminUid && account?.uid !== adminUid) throw Error('Account changed');
      if (!remove && canCompose && adminUid && (content || retry.current)) {
        if (broadcast && !confirmed && !retry.current) {
          const operationId = makeStructuredNoticeId();
          const audience = await prepareStructuredBroadcast(adminUid, operationId);
          if (active.current && auth.currentUser === account) setBroadcastPlan({ operationId, audience, account });
          return;
        }
        if (!retry.current) {
          if (!content) throw Error('Invalid notice draft');
          if (broadcast && broadcastPlan?.account !== account) throw Error('Account changed');
          const payload = await filePayload(file);
          if (!active.current || auth.currentUser !== account) throw Error('Account changed');
          const draftAttempt = { adminUid, title: title.trim(), text: text.trim(), content, file: payload };
          if (broadcast) {
            if (!broadcastPlan) throw Error('Broadcast not confirmed');
            const { audienceKey, ...counts } = broadcastPlan.audience;
            retry.current = { ...draftAttempt, broadcast: true, audienceKey, confirmation: counts,
              operationId: broadcastPlan.operationId };
          } else {
            retry.current = { ...draftAttempt, ...(group ? { uids: group } : { uid: target }),
              operationId: makeStructuredNoticeId() };
          }
        }
        const result = await sendStructuredNotice(retry.current);
        if (!active.current || auth.currentUser !== account) return;
        retry.current = undefined;
        setUncertain(false);
        onDone(group || broadcast ? `ההודעה נשמרה ל-${result.sent} מתוך ${result.requested} חשבונות. דולגו ${result.skipped}.` :
          'ההודעה נשלחה. תקפוץ אצל המשתמש כשיפתח את האפליקציה.');
        return;
      }
      const payload = remove ? null : await filePayload(file);
      if (!active.current) return;
      if (adminUid && auth.currentUser !== account) throw Error('Account changed');
      const sent = group
        ? await sendNoticeToGroup(group, title.trim(), text.trim(), payload)
        : await sendNotice(target, title.trim(), remove ? '' : text.trim(), payload);
      if (!active.current || (adminUid && auth.currentUser !== account)) return;
      onDone(remove ? 'ההודעה הוסרה.' : target === 'all' || group ? `ההודעה נשלחה ל-${sent} חשבונות.` : 'ההודעה נשלחה. תקפוץ אצל המשתמש כשיפתח את האפליקציה.');
    } catch (err) {
      if (!active.current) return;
      const problem = err as { code?: string; details?: { reason?: string } } | null;
      const noRecipients = problem?.code === 'functions/failed-precondition' &&
        problem.details?.reason === 'no-eligible-recipients';
      const changedScope = problem?.code === 'functions/failed-precondition' &&
        problem.details?.reason === 'broadcast-scope-changed';
      const tooLarge = problem?.code === 'functions/resource-exhausted' &&
        problem.details?.reason === 'broadcast-capacity';
      if (problem?.code === 'functions/invalid-argument' || noRecipients || changedScope || tooLarge) retry.current = undefined;
      setUncertain(Boolean(retry.current));
      if (changedScope) setError('הקהל השתנה. בדקו ואשרו אותו מחדש לפני השליחה.');
      else if (tooLarge) setError('יותר מדי חשבונות להודעה אחת. בחרו קבוצה קטנה יותר.');
      else if (noRecipients) setError(broadcast ? 'אין כרגע נמענים זמינים לשליחה לכולם.' : 'אין נמענים זמינים בקבוצה שנבחרה.');
      else setError(retry.current ? 'לא התקבל אישור שליחה. אפשר לנסות שוב בלי ליצור הודעה כפולה.' :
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
        {target === 'all' ? 'הודעה לכל החשבונות המאושרים' : group ? `הודעה ל-${group.length} החשבונות שנבחרו` : 'הודעה'}
      </label>
      <textarea id={`notice-text-${target}`} className="input" rows={4} maxLength={1000} disabled={locked} value={text} onChange={(e) => setText(e.target.value)} />
      <FilePicker file={file} choose={choose} busy={locked}/>
      {groupTooLarge ? <p className="muted small">
        {`יש לצמצם את הבחירה ל-${MAX_NOTICE_GROUP_SELECTION} חשבונות לכל היותר ולפתוח טופס שליחה חדש.`}
      </p> : group && !canCompose && group.length > MAX_ATOMIC_NOTICE_GROUP && <p className="muted small">
        {`לקבוצה של יותר מ-${MAX_ATOMIC_NOTICE_GROUP} חשבונות אפשר לשלוח הודעת טקסט וקובץ בלבד.`}
      </p>}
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
        {confirming ? <div className="stack" role="group" aria-label={broadcastPlan ? 'אישור שליחה לכולם' : 'אישור קבוצה'}>
          <p ref={confirmation} tabIndex={-1}>{broadcastPlan ?
            `לשלוח לעד ${broadcastPlan.audience.eligible} מתוך ${broadcastPlan.audience.requested} חשבונות מאושרים? עדיין לא נשלחה הודעה.` :
            `לשלוח לקבוצה שנבחרה (${group?.length ?? 0} חשבונות)? שינוי הסינון לא משנה את הקבוצה הזו.`}</p>
          <div className="form-actions">
            <button type="button" className="btn btn-primary" onClick={() => void run(false, true)}>אישור ושליחה</button>
            <button type="button" className="btn btn-outline" onClick={() => { setConfirmGroup(false); setBroadcastPlan(undefined); }}>חזרה לעריכה</button>
          </div>
        </div> : <button type="button" className="btn btn-primary" disabled={busy || groupTooLarge || group?.length === 0}
          onClick={() => void run(false)}>{uncertain ? 'ניסיון שליחה חוזר' : broadcast && (draft.buttons.length > 0 || draft.poll) ? 'בדיקת קהל לשליחה' : 'שליחה'}</button>}
        {existing ? (
          <button type="button" className="btn btn-outline" disabled={locked} onClick={() => void run(true)}>הסרת ההודעה הקיימת</button>
        ) : null}
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onCancel}>{uncertain ? 'סגירה ללא אישור שליחה' : 'ביטול'}</button>
      </div>
    </div>
  );
}
