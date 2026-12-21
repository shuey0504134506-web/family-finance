import { saveActionRows } from '../../services/saveActionRows';
import { useHiddenDebtCategories } from '../../hooks/useHiddenDebtCategories';
import { CategoryBubbles } from '../../components/CategoryBubbles';
import { useMode } from '../../hooks/useCheques';
import { ChequeDialog } from './ChequeDialog';
import { ActionMethod } from './ActionMethod';
import { sessionPayload, useSessionProviders } from '../../services/sessionAi';
import { useEngines } from '../settings/AiEngines';
import { PhoneExpense } from './PhoneExpense';
import { ScreenHeader } from '../../components/ScreenHeader';
import { useState, useRef, useCallback, useEffect } from 'react';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, auth } from '../../firebase/config';
import { Amount } from '../../components/Amount';
import { getLang } from '../../i18n/lang';
import { tr } from '../../i18n/translate';
import { formatDisplayDate, todayIso } from '../../domain/dates';
import { CURRENCY_CODES, getCurrency, isCurrencyCode } from '../../domain/currency';
import { choicesFor, choiceKey, choiceText } from '../../domain/payment';
import { inSpace, type Space } from '../../domain/spaces';
import { useSpaces } from '../spaces/SpacesContext';
import type { Category, TransactionType } from '../../domain/types';
import { useCustomMethods } from '../../hooks/useCustomMethods';
import { newId } from '../../services/ids';
import { REMIND_LABELS, type RemindMode } from '../../domain/tasks';
import { DEFAULT_DEBT_CATEGORIES, GOODS_CATEGORY } from '../../domain/debt';
import { parseShekelsToAgorot } from '../../domain/money';
import { validActionRow, type Proposal, type Row } from '../../domain/aiActionRows';
import { describeAiError } from '../../services/aiService';

import {
  readAiActionPermissions,
  saveAiActionPermissions,
  subscribeAiActionPermissions,
} from './aiActionPermissions';

const noPermissions = { text: false, recording: false, dictation: false };

type Speech = {
  lang: string;
  onresult: null | ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void);
  onerror: null | (() => void);
  onend: null | (() => void);
  start(): void;
  abort(): void;
};
type SpeechConstructor = new () => Speech;

export function AiActionEntry({
  uid,
  space,
  categories,
  onClose,
  onSaved,
  inline = false,
}: {
  uid: string;
  space: Space;
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
  inline?: boolean;
}) {
  const { nameOf } = useSpaces();
  const [phoneMode, setPhoneMode] = useState(false);
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [editingDescription, setEditingDescription] = useState(false);
  const [replacement, setReplacement] = useState<{ rows: Row[]; unresolved: string[] } | null>(null);
  const [dictationFailed, setDictationFailed] = useState(false);
  const [recorded, setRecorded] = useState<Blob | null>(null);
  const [unresolved, setUnresolved] = useState<string[]>([]);
  const [allowPartial, setAllowPartial] = useState(false);
  const [busy, setBusy] = useState(false);
  const [permissions, setPermissions] = useState(() => readAiActionPermissions(uid));
  const [permissionDraft, setPermissionDraft] = useState(() => permissions ?? noPermissions);
  const [showPermissions, setShowPermissions] = useState(() => !permissions?.text);
  const [editedId, setEditedId] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const stageTitle = useRef<HTMLHeadingElement>(null);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const speech = useRef<Speech | null>(null);
  const consentRevision = useRef(0);
  const mounted = useRef(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<number>();
  const methods = useCustomMethods(uid);
  const debtPrefs = useHiddenDebtCategories(uid, space.key);
  const debtChoices = [...new Set([...DEFAULT_DEBT_CATEGORIES, ...debtPrefs.added])].filter(
    (name) => !debtPrefs.hidden.includes(name),
  );
  const available = categories.filter((c) => c.active && inSpace(c, space));
  const types = ['income', 'expense'] as const;
  const payments = types.flatMap((type) =>
    choicesFor(type, methods[type]).map((choice) => ({ type, key: choiceKey(choice), name: choiceText(choice) })),
  );
  const browser = (typeof window === 'undefined' ? {} : window) as {
    SpeechRecognition?: SpeechConstructor;
    webkitSpeechRecognition?: SpeechConstructor;
  };
  const SpeechApi = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const temp = useSessionProviders(uid);
  const groq = useEngines()?.providers.includes('groq') || temp.includes('groq');
  const canRecord =
    !!groq && typeof MediaRecorder !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function';
  const voice =
    SpeechApi && permissions?.dictation ? 'dictation' : canRecord && permissions?.recording ? 'recording' : null;
  const reviewing = rows.length > 0 && !editingDescription;
  const stage = phoneMode ? 'phone' : showPermissions ? 'permissions' : reviewing ? 'review' : 'capture';
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
    stageTitle.current?.focus();
  }, [stage]);
  useEffect(() => {
    mounted.current = true;
    const stopCapture = () => {
      if (speech.current) {
        speech.current.onresult = null;
        speech.current.onerror = null;
        speech.current.onend = null;
        speech.current.abort();
      }
      window.clearTimeout(timer.current);
      if (recorder.current && recorder.current.state !== 'inactive') {
        recorder.current.onstop = null;
        recorder.current.ondataavailable = null;
        recorder.current.stop();
        lock.current = false;
      }
      stream.current?.getTracks().forEach((track) => track.stop());
    };
    const stopWatching = subscribeAiActionPermissions(uid, () => {
      const next = readAiActionPermissions(uid);
      consentRevision.current++;
      stopCapture();
      setRecorded(null);
      setReplacement(null);
      setListening(false);
      setPermissions(next);
      setPermissionDraft(next ?? noPermissions);
      setShowPermissions(!next?.text);
    });
    return () => {
      mounted.current = false;
      stopWatching();
      stopCapture();
    };
  }, [uid]);
  const allowed = (field: keyof typeof noPermissions, revision: number) =>
    mounted.current &&
    consentRevision.current === revision &&
    auth.currentUser?.uid === uid &&
    readAiActionPermissions(uid)?.[field] === true;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const close = useCallback(() => {
    if (!lock.current) onCloseRef.current();
  }, []);
  function dictate() {
    const revision = consentRevision.current;
    if (!SpeechApi || !allowed('dictation', revision) || listening || lock.current) return;
    setError('');
    setDictationFailed(false);
    const recognition = new SpeechApi();
    speech.current = recognition;
    recognition.lang = getLang() === 'en' ? 'en-US' : 'he-IL';
    recognition.onresult = (e) => {
      if (!allowed('dictation', revision)) return;
      const transcript = Array.from(e.results)
        .map((r) => r[0]?.transcript ?? '')
        .join(' ');
      setText((previous) => [previous, transcript].filter(Boolean).join(' ').slice(0, 3000));
    };
    recognition.onerror = () => {
      setDictationFailed(true);
      setError(tr('ההכתבה נכשלה'));
      setListening(false);
    };
    recognition.onend = () => setListening(false);
    try {
      setListening(true);
      recognition.start();
    } catch {
      setDictationFailed(true);
      setListening(false);
      setError(tr('ההכתבה נכשלה'));
    }
  }
  async function record() {
    const revision = consentRevision.current;
    if (!allowed('recording', revision) || busy || !canRecord) return;
    if (recorder.current?.state === 'recording') {
      recorder.current.stop();
      return;
    }
    if (lock.current) return;
    lock.current = true;
    setError('');
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false,
      });
      if (!allowed('recording', revision)) {
        media.getTracks().forEach((track) => track.stop());
        lock.current = false;
        return;
      }
      stream.current = media;
      const mime = ['audio/webm', 'audio/mp4', 'audio/ogg'].find((x) => MediaRecorder.isTypeSupported(x));
      if (!mime) throw Error('unsupported');
      const rec = new MediaRecorder(media, { mimeType: mime, audioBitsPerSecond: 32000 });
      recorder.current = rec;
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      rec.onstop = async () => {
        window.clearTimeout(timer.current);
        media.getTracks().forEach((t) => t.stop());
        setListening(false);
        lock.current = false;
        if (!allowed('recording', revision)) return;
        const blob = new Blob(chunks, { type: mime });
        if (!blob.size || blob.size > 1200000) setError(tr('ההכתבה נכשלה'));
        else setRecorded(blob);
      };
      rec.start();
      setListening(true);
      timer.current = window.setTimeout(() => {
        if (rec.state === 'recording') rec.stop();
      }, 30000);
    } catch {
      stream.current?.getTracks().forEach((t) => t.stop());
      lock.current = false;
      setListening(false);
      setError(tr('ההכתבה נכשלה'));
    }
  }
  async function sendRecording() {
    const revision = consentRevision.current;
    if (!recorded || !allowed('recording', revision) || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const encoded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(recorded);
      });
      if (!allowed('recording', revision)) return;
      const call = httpsCallable<unknown, { text: string }>(
        getFunctions(app, 'europe-west1'),
        'aiTranscribeAction',
        { timeout: 60000 },
      );
      const result = await call({
        ...sessionPayload(),
        audio: encoded,
        mime: recorded.type,
        lang: getLang(),
        consent: true,
      });
      if (!allowed('recording', revision)) return;
      setText((previous) => [previous, result.data.text].filter(Boolean).join(' ').slice(0, 3000));
      setRecorded(null);
    } catch (e) {
      setError(describeAiError(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function generate() {
    const revision = consentRevision.current;
    if (lock.current || listening || !allowed('text', revision) || !text.trim()) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setReplacement(null);
    try {
      const call = httpsCallable<
        unknown,
        { drafts: (Partial<Proposal> & Pick<Proposal, 'kind'>)[]; unresolved?: string[] }
      >(getFunctions(app, 'europe-west1'), 'aiDraftActions', { timeout: 65000 });
      const result = await call({
        ...sessionPayload(),
        text: text.trim(),
        date: todayIso(),
        currency: getCurrency(),
        categories: available.map(({ id, name, type }) => ({ id, name, type })),
        payments,
        consent: true,
      });

      if (!allowed('text', revision)) return;
      const drafts: Row[] = result.data.drafts.map((row) => ({
        type: 'expense',
        amountText: '',
        date: '',
        currency: '',
        counterparty: '',
        note: '',
        categoryId: '',
        payment: '',
        title: '',
        remind: 'none',
        remindDate: '',
        direction: '',
        dueDate: '',
        debtCategory: '',
        ...row,
        id: newId(),
        createdAt: Date.now(),
        titheStatus: 'liable',
        isTithePayment: false,
      }));
      if (rows.length) {
        setReplacement({ rows: drafts, unresolved: result.data.unresolved ?? [] });
        return;
      }
      setUnresolved(result.data.unresolved ?? []);
      setAllowPartial(false);
      setRows(drafts);
      setEditedId((drafts.find((row) => !valid(row)) ?? (drafts.length === 1 ? drafts[0] : null))?.id ?? null);
      if (!result.data.drafts.length) setError(tr('לא זוהו פעולות. יש להוסיף פרטים.'));
    } catch (e) {
      setError(describeAiError(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const update = (id: string, patch: Partial<Row>) =>
    setRows((previous) => previous.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  const valid = (row: Row) => validActionRow(row, available, payments);
  const mode = useMode(uid);
  const [dates, setDates] = useState<Record<string, string>>({});
  const [asking, ask] = useState<Row>();
  async function save() {
    if (lock.current || !rows.length || !rows.every(valid) || (unresolved.length > 0 && !allowPartial)) return;
    lock.current = true;
    setSaving(true);
    setError('');
    try {
      const missing = await saveActionRows(uid, space, rows, available, dates, mode);
      if (missing) {
        ask(missing);
        return;
      }
      if (mounted.current) onSaved();
    } catch {
      setError(tr('לא הצלחנו לשמור את הפעולות. ניתן לנסות שוב.'));
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }
  const canSave = rows.length > 0 && rows.every(valid) && (!unresolved.length || allowPartial);
  const typeLabels = {
    transaction: 'פעולה',
    standing: 'הוראת קבע',
    task: 'משימה',
    shopping: 'פריט קנייה',
    debt: 'חוב',
  };
  const moneyRow = (row: Row) => row.kind === 'transaction' || row.kind === 'standing' || row.kind === 'debt';
  const goodsRow = (row: Row) => row.kind === 'debt' && row.debtCategory === GOODS_CATEGORY;
  function savePermissions() {
    const next = permissionDraft.text ? permissionDraft : noPermissions;
    try {
      saveAiActionPermissions(uid, next);
    } catch {
      setError(tr('לא ניתן לשמור את הרשאות ה-AI במכשיר.'));
      return;
    }
    setPermissions(next);
    if (next.text) setShowPermissions(false);
    else close();
  }

  const ScrollArea = inline ? 'main' : 'div';
  const body = (
    <>
      <ScreenHeader
        titleId="ai-action-title"
        titleRef={stageTitle}
        onBack={close}
        backDisabled={busy || saving || listening}
        title={
          phoneMode
            ? 'רישום פעולות בטלפון'
            : showPermissions
              ? 'הרשאות ליצירת פעולות'
              : reviewing
                ? 'בדיקת הפעולות לפני שמירה'
                : 'הוספת פעולות באמצעות AI'
        }
      />
      <ScrollArea ref={scroll} className={inline ? 'content ai-action-page-content' : 'ai-action-scroll'}>
        {!reviewing && (
          <ActionMethod
            phone={phoneMode}
            voice={!!voice}
            disabled={busy || saving || listening}
            onChange={setPhoneMode}
          />
        )}
        <div className={inline ? 'card stack ai-action-entry' : 'stack ai-action-entry'}>
          {phoneMode ? (
            <PhoneExpense key={uid} uid={uid} />
          ) : (
            <>
              {showPermissions ? (
                <div className="stack">
                  <p className="muted">הבחירה נשמרת לחשבון הזה במכשיר. אפשר לשנות אותה דרך כפתור ההרשאות.</p>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={permissionDraft.text}
                      onChange={(e) => setPermissionDraft({ ...permissionDraft, text: e.target.checked })}
                    />{' '}
                    {tr('אני מסכים לשלוח את התיאור, הקטגוריות וצורות התשלום לספקי AI שהוגדרו')}
                  </label>
                  {canRecord && (
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={permissionDraft.recording}
                        onChange={(e) => setPermissionDraft({ ...permissionDraft, recording: e.target.checked })}
                      />{' '}
                      {tr('אני מסכים לשלוח הקלטה ל-Groq לתמלול')}
                    </label>
                  )}
                  {SpeechApi && (
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={permissionDraft.dictation}
                        onChange={(e) => setPermissionDraft({ ...permissionDraft, dictation: e.target.checked })}
                      />{' '}
                      {tr('אני מסכים שההכתבה עשויה להישלח לשירות זיהוי הדיבור של המכשיר')}
                    </label>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!permissionDraft.text && !permissions?.text}
                    onClick={savePermissions}
                  >
                    {permissionDraft.text ? 'שמירה והמשך' : 'ביטול הרשאות AI'}
                  </button>
                </div>
              ) : (
                !reviewing && (
                  <div className="stack">
                    <label className="field-label">
                      {tr('תאר את הפעולות')}
                      <textarea
                        className="input ai-action-text"
                        rows={6}
                        maxLength={3000}
                        disabled={busy}
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        placeholder={tr(
                          'קיבלתי 500 מיוסי בהעברה\nקיבלתי 700 מדני במזומן\nשילמתי 250 לרמי לוי בדיירקט',
                        )}
                      />
                    </label>
                    <div className="ai-action-capture-buttons">
                      {voice && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          disabled={busy}
                          onClick={() => {
                            if (recorder.current?.state === 'recording' || voice === 'recording') void record();
                            else if (listening) speech.current?.abort();
                            else dictate();
                          }}
                        >
                          {listening ? 'הפסקת הכתבה' : 'הכתבה קולית'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={!permissions?.text || busy || listening || !text.trim()}
                        onClick={() => void generate()}
                      >
                        {busy ? 'מעבד…' : 'זיהוי פעולות'}
                      </button>
                    </div>
                    {dictationFailed && canRecord && permissions?.recording && !recorded && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={busy || listening}
                        onClick={() => void record()}
                      >
                        נסה הקלטה במקום הכתבה
                      </button>
                    )}
                    {recorded && (
                      <div className="form-actions">
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={busy}
                          onClick={() => void sendRecording()}
                        >
                          שליחת ההקלטה לתמלול
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          disabled={busy}
                          onClick={() => setRecorded(null)}
                        >
                          מחיקת ההקלטה
                        </button>
                      </div>
                    )}
                    {editingDescription && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={busy || listening}
                        onClick={() => {
                          setEditingDescription(false);
                          setReplacement(null);
                        }}
                      >
                        חזרה לטיוטות הקיימות
                      </button>
                    )}
                    {replacement && (
                      <section className="card stack">
                        <p role="status">
                          התיאור החדש יצר טיוטות חדשות. הטיוטות הקודמות והעריכות שלך עדיין שמורות.
                        </p>
                        <h3>טיוטות קיימות</h3>
                        <ul>
                          {rows.map((r) => (
                            <li key={r.id}>
                              {r.counterparty || r.title} · {r.amountText} · {r.date} ·{' '}
                              {available.find((c) => c.id === r.categoryId)?.name || r.debtCategory}
                            </li>
                          ))}
                        </ul>
                        <h3>טיוטות מוצעות</h3>
                        <ul>
                          {replacement.rows.map((r) => (
                            <li key={r.id}>
                              {r.counterparty || r.title} · {r.amountText} · {r.date} ·{' '}
                              {available.find((c) => c.id === r.categoryId)?.name || r.debtCategory}
                            </li>
                          ))}
                        </ul>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => {
                            setEditingDescription(false);
                            setReplacement(null);
                          }}
                        >
                          שמור את הטיוטות הקיימות
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          disabled={!replacement.rows.length}
                          onClick={() => {
                            setRows(replacement.rows);
                            setUnresolved(replacement.unresolved);
                            setAllowPartial(false);
                            setEditedId(null);
                            setEditingDescription(false);
                            setReplacement(null);
                          }}
                        >
                          החלף בטיוטות המוצעות
                        </button>
                      </section>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary ai-action-permissions-link"
                      disabled={busy || listening}
                      onClick={() => {
                        if (lock.current) return;
                        setPermissionDraft(permissions ?? noPermissions);
                        setShowPermissions(true);
                      }}
                    >
                      הרשאות AI
                    </button>
                  </div>
                )
              )}
              {!showPermissions && unresolved.length > 0 && (
                <section className="card stack" aria-label="קטעים שדורשים בדיקה">
                  <p role="status">חלק מהתיאור לא זוהה במלואו. אפשר לחזור לתיאור, לתקן ולנסות שוב.</p>
                  <ul>
                    {unresolved.map((part, i) => (
                      <li key={i} translate="no">
                        {part}
                      </li>
                    ))}
                  </ul>
                  {reviewing && (
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={allowPartial}
                        disabled={saving}
                        onChange={(e) => setAllowPartial(e.target.checked)}
                      />{' '}
                      אישור שמירה של הפעולות שמופיעות ברשימה בלבד
                    </label>
                  )}
                </section>
              )}
              {reviewing && (
                <p className="muted small">
                  הפעולות יישמרו ב־
                  <strong dir="auto" translate="no">
                    {nameOf(space)}
                  </strong>
                </p>
              )}
              {reviewing && (
                <ol className="tx-list ai-action-review" aria-label="פעולות שממתינות לאישור">
                  {rows.map((row, i) => {
                    const complete = valid(row);
                    const amount = moneyRow(row) && !goodsRow(row) ? parseShekelsToAgorot(row.amountText) : null;
                    const category = available.find((c) => c.id === row.categoryId && c.type === row.type);
                    const payment = payments.find(
                      (p) => p.type === (row.kind === 'debt' ? 'expense' : row.type) && p.key === row.payment,
                    );
                    const label =
                      row.kind === 'transaction'
                        ? row.type === 'income'
                          ? 'הכנסה'
                          : 'הוצאה'
                        : typeLabels[row.kind];
                    const title = (moneyRow(row) ? row.counterparty : row.title).trim() || tr(label);
                    return (
                      <li key={row.id} className="txc ai-action-review-row">
                        <div className="txc-top">
                          <div className="txc-head">
                            <strong className="txc-title" dir="auto" translate="no">
                              {title}
                            </strong>
                            <span className="txc-date">{row.date ? formatDisplayDate(row.date) : ''}</span>
                          </div>
                        </div>
                        <div className="txc-mid">
                          <span className="txc-chips">
                            <span className="txc-chip">{label}</span>
                            {category && (
                              <span className="txc-chip" translate="no">
                                {category.name}
                              </span>
                            )}
                            {payment && <span className="txc-chip">{payment.name}</span>}
                          </span>
                          {amount !== null && isCurrencyCode(row.currency) && (
                            <Amount
                              agorot={amount}
                              currency={row.currency}
                              className={
                                row.kind !== 'debt' && row.type === 'income' ? 'tone-income' : 'tone-expense'
                              }
                            />
                          )}
                        </div>
                        {!complete && (
                          <p className="field-error">
                            {moneyRow(row)
                              ? 'יש להשלים את השדות החסרים לפני השמירה.'
                              : 'יש להשלים את פרטי הפעולה.'}
                          </p>
                        )}
                        <div className="ai-action-row-controls">
                          <button
                            type="button"
                            className="btn btn-secondary"
                            disabled={saving}
                            aria-label={`${tr(editedId === row.id ? 'סיום עריכה' : 'עריכת פעולה')} ${i + 1}`}
                            aria-expanded={editedId === row.id}
                            onClick={() => setEditedId(editedId === row.id ? null : row.id)}
                          >
                            {editedId === row.id ? 'סיום עריכה' : 'עריכת פעולה'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            disabled={saving}
                            onClick={() => setRows((previous) => previous.filter((r) => r.id !== row.id))}
                          >
                            הסרת פעולה
                          </button>
                        </div>
                        {editedId === row.id && (
                          <fieldset className="stack ai-action-fields" disabled={saving}>
                            {row.kind === 'task' || row.kind === 'shopping' ? (
                              <>
                                <label>
                                  תיאור
                                  <input
                                    className="input"
                                    value={row.title}
                                    maxLength={row.kind === 'task' ? 200 : 120}
                                    onChange={(e) => update(row.id, { title: e.target.value })}
                                  />
                                </label>
                                {row.kind === 'task' && (
                                  <>
                                    <label>
                                      תזכורת
                                      <select
                                        className="input"
                                        value={row.remind}
                                        onChange={(e) => update(row.id, { remind: e.target.value as RemindMode })}
                                      >
                                        {Object.entries(REMIND_LABELS).map(([key, label]) => (
                                          <option key={key} value={key}>
                                            {label}
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                    {row.remind === 'date' && (
                                      <label>
                                        תאריך
                                        <input
                                          className="input"
                                          type="date"
                                          value={row.remindDate}
                                          onChange={(e) => update(row.id, { remindDate: e.target.value })}
                                        />
                                      </label>
                                    )}
                                  </>
                                )}
                              </>
                            ) : (
                              <>
                                {row.kind === 'debt' ? (
                                  <label>
                                    כיוון החוב
                                    <select
                                      className="input"
                                      value={row.direction}
                                      onChange={(e) =>
                                        update(row.id, { direction: e.target.value as Row['direction'] })
                                      }
                                    >
                                      <option value="">בחר כיוון</option>
                                      <option value="owe">אני חייב</option>
                                      <option value="owed">חייבים לי</option>
                                    </select>
                                  </label>
                                ) : (
                                  <label>
                                    {tr('סוג פעולה')}
                                    <select
                                      className="input"
                                      value={row.type}
                                      onChange={(e) =>
                                        update(row.id, {
                                          type: e.target.value as TransactionType,
                                          categoryId: '',
                                          payment: '',
                                        })
                                      }
                                    >
                                      <option value="expense">הוצאה</option>
                                      <option value="income">הכנסה</option>
                                    </select>
                                  </label>
                                )}
                                {row.kind === 'debt' && (
                                  <label className="check-row">
                                    <input
                                      type="checkbox"
                                      checked={goodsRow(row)}
                                      onChange={(e) =>
                                        update(row.id, { debtCategory: e.target.checked ? GOODS_CATEGORY : '' })
                                      }
                                    />
                                    חוב במצרכים או בחפצים
                                  </label>
                                )}
                                {!goodsRow(row) && (
                                  <>
                                    <label>
                                      סכום
                                      <input
                                        className="input"
                                        inputMode="decimal"
                                        value={row.amountText}
                                        onChange={(e) => update(row.id, { amountText: e.target.value })}
                                      />
                                    </label>
                                    <label>
                                      מטבע
                                      <select
                                        className="input"
                                        value={row.currency}
                                        onChange={(e) => update(row.id, { currency: e.target.value })}
                                      >
                                        <option value="">בחר מטבע</option>
                                        {CURRENCY_CODES.map((c) => (
                                          <option key={c}>{c}</option>
                                        ))}
                                      </select>
                                    </label>
                                  </>
                                )}
                                <label>
                                  תאריך
                                  <input
                                    className="input"
                                    type="date"
                                    value={row.date}
                                    onChange={(e) => update(row.id, { date: e.target.value })}
                                  />
                                </label>
                                <label>
                                  שם
                                  <input
                                    className="input"
                                    value={row.counterparty}
                                    maxLength={120}
                                    onChange={(e) => update(row.id, { counterparty: e.target.value })}
                                  />
                                </label>
                                {row.kind === 'debt' ? (
                                  <>
                                    <label>
                                      קטגוריה
                                      <input
                                        className="input"
                                        maxLength={40}
                                        value={row.debtCategory}
                                        onChange={(e) => update(row.id, { debtCategory: e.target.value })}
                                      />
                                    </label>
                                    <CategoryBubbles
                                      items={debtChoices.map((name) => ({ id: name, name }))}
                                      value={row.debtCategory}
                                      change={(debtCategory) => update(row.id, { debtCategory })}
                                    />
                                    <label>
                                      תאריך יעד
                                      <input
                                        className="input"
                                        type="date"
                                        value={row.dueDate}
                                        onChange={(e) => update(row.id, { dueDate: e.target.value })}
                                      />
                                    </label>
                                  </>
                                ) : (
                                  <CategoryBubbles
                                    items={available.filter((c) => c.type === row.type)}
                                    value={row.categoryId}
                                    change={(categoryId) => update(row.id, { categoryId })}
                                  />
                                )}
                                {!goodsRow(row) && (
                                  <label>
                                    אמצעי תשלום
                                    <select
                                      className="input"
                                      value={row.payment}
                                      onChange={(e) => update(row.id, { payment: e.target.value })}
                                    >
                                      <option value="">בחר אמצעי תשלום</option>
                                      {payments
                                        .filter((p) => p.type === (row.kind === 'debt' ? 'expense' : row.type))
                                        .map((p) => (
                                          <option key={p.key} value={p.key}>
                                            {p.name}
                                          </option>
                                        ))}
                                    </select>
                                  </label>
                                )}
                                <label>
                                  הערה
                                  <input
                                    className="input"
                                    value={row.note}
                                    maxLength={1000}
                                    onChange={(e) => update(row.id, { note: e.target.value })}
                                  />
                                </label>
                                {row.kind !== 'debt' &&
                                  (row.type === 'income' ? (
                                    <label>
                                      מעשרות
                                      <select
                                        className="input"
                                        value={row.titheStatus}
                                        onChange={(e) =>
                                          update(row.id, { titheStatus: e.target.value as Row['titheStatus'] })
                                        }
                                      >
                                        <option value="liable">חייב במעשר</option>
                                        <option value="exempt">פטור ממעשר</option>
                                      </select>
                                    </label>
                                  ) : (
                                    <label>
                                      <input
                                        type="checkbox"
                                        checked={row.isTithePayment}
                                        onChange={(e) => update(row.id, { isTithePayment: e.target.checked })}
                                      />{' '}
                                      תשלום מעשר
                                    </label>
                                  ))}
                                {row.kind === 'standing' && (
                                  <p className="small">הפעולה תחזור אוטומטית מדי חודש החל מהתאריך שנבחר.</p>
                                )}
                              </>
                            )}
                            {row.evidence && (
                              <p className="muted small" dir="auto" translate="no">
                                {row.evidence}
                              </p>
                            )}
                          </fieldset>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
              {error && (
                <p role="alert" className="field-error">
                  {error}
                </p>
              )}
            </>
          )}
        </div>
      </ScrollArea>
      {reviewing && (
        <footer className="ai-action-review-footer">
          <div className="ai-action-footer-content">
            {asking && (
              <ChequeDialog
                name={asking.counterparty}
                initial={asking.date}
                close={() => ask(undefined)}
                accept={(date) => {
                  setDates({ ...dates, [asking.id]: date });
                  ask(undefined);
                }}
              />
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving || !canSave}
              onClick={() => void save()}
            >
              {saving ? 'שומר…' : tr(`אישור ושמירת כל הפעולות (${rows.length})`)}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={saving}
              onClick={() => {
                setEditingDescription(true);
                setReplacement(null);
                setError('');
              }}
            >
              עריכת התיאור
            </button>
          </div>
        </footer>
      )}
    </>
  );
  if (inline)
    return (
      <section
        className="app-shell ai-action-panel"
        aria-labelledby="ai-action-title"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.defaultPrevented && !listening && !busy && !saving) close();
        }}
      >
        {body}
      </section>
    );
  return (
    <dialog
      ref={dialog}
      className="ai-action-screen"
      aria-labelledby="ai-action-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!listening) close();
      }}
    >
      {body}
    </dialog>
  );
}
