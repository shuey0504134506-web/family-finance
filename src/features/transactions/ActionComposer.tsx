import { requestDraftActions } from '../../services/actionRequests';
import { ActionReviewRow } from './ActionReviewRow';
import { useActionCapture, noPermissions } from './useActionCapture';
import { saveActionRows } from '../../services/saveActionRows';
import { useHiddenDebtCategories } from '../../hooks/useHiddenDebtCategories';
import { useMode } from '../../hooks/useCheques';
import { ChequeDialog } from './ChequeDialog';
import { ActionMethod } from './ActionMethod';
import { PhoneExpense } from './PhoneExpense';
import { ScreenHeader } from '../../components/ScreenHeader';
import { useState, useRef, useCallback, useEffect } from 'react';
import { tr } from '../../i18n/translate';
import { choicesFor, choiceKey, choiceText } from '../../domain/payment';
import { inSpace, type Space } from '../../domain/spaces';
import { useSpaces } from '../spaces/SpacesContext';
import type { Category } from '../../domain/types';
import { hiddenMethods, useCustomMethods } from '../../hooks/useCustomMethods';
import { newId } from '../../services/ids';
import { DEFAULT_DEBT_CATEGORIES } from '../../domain/debt';
import { validActionRow, type Row } from '../../domain/aiActionRows';
import { describeAiError } from '../../services/aiService';

import { saveAiActionPermissions } from './aiActionPermissions';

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
  const [unresolved, setUnresolved] = useState<string[]>([]);
  const [allowPartial, setAllowPartial] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editedId, setEditedId] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const stageTitle = useRef<HTMLHeadingElement>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const {
    listening,
    dictationFailed,
    recorded,
    setRecorded,
    permissions,
    setPermissions,
    permissionDraft,
    setPermissionDraft,
    showPermissions,
    setShowPermissions,
    consentRevision,
    mounted,
    allowed,
    SpeechApi,
    canRecord,
    voice,
    record,
    toggleVoice,
    sendRecording,
  } = useActionCapture(uid, lock, setText, busy, setBusy, setError, setReplacement);
  const methods = useCustomMethods(uid);
  const debtPrefs = useHiddenDebtCategories(uid, space.key);
  const debtChoices = [...new Set([...DEFAULT_DEBT_CATEGORIES, ...debtPrefs.added])].filter(
    (name) => !debtPrefs.hidden.includes(name),
  );
  const available = categories.filter((c) => c.active && inSpace(c, space));
  const types = ['income', 'expense'] as const;
  const payments = types.flatMap((type) =>
    choicesFor(type, methods[type], undefined, hiddenMethods(uid, type)).map((choice) => ({ type, key: choiceKey(choice), name: choiceText(choice) })),
  );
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
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const close = useCallback(() => {
    if (!lock.current) onCloseRef.current();
  }, []);
  async function generate() {
    const revision = consentRevision.current;
    if (lock.current || listening || !allowed('text', revision) || !text.trim()) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setReplacement(null);
    try {
      const result = await requestDraftActions(text, available, payments);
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
                        <button type="button" className="btn btn-secondary" disabled={busy} onClick={toggleVoice}>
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
                  {rows.map((row, i) => (
                    <ActionReviewRow
                      key={row.id}
                      row={row}
                      i={i}
                      editedId={editedId}
                      setEditedId={setEditedId}
                      saving={saving}
                      update={update}
                      remove={(id) => setRows((previous) => previous.filter((r) => r.id !== id))}
                      available={available}
                      debtChoices={debtChoices}
                      payments={payments}
                    />
                  ))}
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
