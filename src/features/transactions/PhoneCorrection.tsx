import { requestPhoneTicket as call } from '../../services/phoneTicket';
import { businessSpace, HOUSEHOLD_SPACE } from '../../domain/spaces';
import { useCategories } from '../../hooks/useCategories';
import { useEffect, useState } from 'react';
import { CategoryField } from './PhoneCategoryField';

const recordingLabels = {
  counterparty: 'שם העסק או האדם',
  category: 'קטגוריה',
  title: 'תיאור הפעולה',
} as const;
const recordingButtons = {
  counterparty: 'טעינת הקלטה של שם העסק או האדם',
  category: 'טעינת הקלטה של קטגוריה',
  title: 'טעינת הקלטה של תיאור הפעולה',
} as const;
type RecordingField = keyof typeof recordingLabels;
export type PhoneDraft = {
  businessId?: string;
  businessName?: string;
  recordings?: Partial<Record<RecordingField, string>>;
  kind?: string;
  title?: string;
  direction?: string;
  amountText: string;
  counterparty: string;
  categoryId: string;
  payment: string;
  date: string;
};
export function PhoneCorrection({ uid, id, draft }: { uid: string; id: string; draft: PhoneDraft }) {
  const { categories } = useCategories(uid, draft.businessId ? businessSpace(draft.businessId) : HOUSEHOLD_SPACE);
  const [data, set] = useState({ kind: 'expense', title: '', direction: '', ...draft });
  const goods = data.kind === 'goods';
  const list = data.kind === 'task' || data.kind === 'shopping';
  const [busy, wait] = useState(false);
  const [error, report] = useState(false);
  const [discard, ask] = useState(false);
  const [recording, setRecording] = useState<{ field: RecordingField; blob: Blob } | null>(null);
  const [audioUrl, setAudioUrl] = useState('');
  const [loadingRecording, setLoadingRecording] = useState(false);
  const [recordingError, setRecordingError] = useState(false);
  useEffect(() => {
    if (!recording) return;
    const url = URL.createObjectURL(recording.blob);
    setAudioUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [recording]);
  async function loadRecording(field: RecordingField) {
    setLoadingRecording(true);
    setRecordingError(false);
    try {
      const { audio } = await call(uid, { playRecording: id, field });
      if (!audio) throw Error();
      const bytes = Uint8Array.from(atob(audio), (c) => c.charCodeAt(0));
      setRecording({ field, blob: new Blob([bytes], { type: 'audio/wav' }) });
    } catch {
      setRecordingError(true);
    } finally {
      setLoadingRecording(false);
    }
  }
  const change = (key: keyof PhoneDraft, v: string) => set((old) => ({ ...old, [key]: v }));
  async function resolve(remove: boolean) {
    if (busy) return;
    wait(true);
    report(false);
    try {
      const { kind, title, direction, amountText, counterparty, categoryId, payment } = data;
      if (!remove && !list && !goods && kind !== 'debt' && !categoryId) throw Error();
      await call(uid, {
        kind,
        title,
        direction,
        amountText: amountText.replace(',', '.'),
        counterparty,
        categoryId,
        payment,
        resolve: id,
        discard: remove,
      });
    } catch {
      report(true);
      wait(false);
    }
  }
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        void resolve(false);
      }}
    >
      {draft.businessName && (
        <strong translate="no" dir="auto">
          {draft.businessName}
        </strong>
      )}
      <p>הפעולה עדיין לא נשמרה.</p>
      <time>{draft.date}</time>
      {draft.recordings && (
        <div className="stack">
          {(Object.keys(recordingLabels) as RecordingField[])
            .filter((field) => draft.recordings?.[field])
            .map((field) => (
              <button
                key={field}
                type="button"
                className="btn btn-secondary"
                disabled={busy || loadingRecording}
                onClick={() => void loadRecording(field)}
              >
                {recordingButtons[field]}
              </button>
            ))}
          {recording && audioUrl && (
            <audio
              key={audioUrl}
              controls
              src={audioUrl}
              style={{ maxWidth: '100%' }}
              aria-label={recordingLabels[recording.field]}
            />
          )}
          {loadingRecording && <p role="status">ההקלטה נטענת.</p>}
          {recordingError && <p role="alert">לא ניתן לטעון את ההקלטה.</p>}
        </div>
      )}
      <label>
        סוג פעולה
        <select
          className="input"
          value={data.kind}
          onChange={(e) => set({ ...data, kind: e.target.value, categoryId: '' })}
        >
          <option value="expense">הוצאה</option>
          <option value="income">הכנסה</option>
          <option value="debt">חוב כספי</option>
          <option value="goods">מצרכים / חפצים</option>
          <option value="standing">הוראת קבע</option>
          <option value="task">משימה</option>
          <option value="shopping">רשימת קניות</option>
        </select>
      </label>
      {list ? (
        <label>
          תיאור
          <input
            className="input"
            required
            maxLength={data.kind === 'task' ? 200 : 120}
            value={data.title}
            onChange={(e) => change('title', e.target.value)}
          />
        </label>
      ) : (
        <>
          {goods ? (
            <label>
              תיאור
              <input
                className="input"
                required
                maxLength={1000}
                value={data.title}
                onChange={(e) => change('title', e.target.value)}
              />
            </label>
          ) : (
            <label>
              סכום בשקלים
              <input
                className="input"
                inputMode="decimal"
                required
                pattern="[0-9]{1,6}([.,][0-9]{1,2})?"
                value={data.amountText}
                onChange={(e) => change('amountText', e.target.value)}
              />
            </label>
          )}
          <label>
            שם העסק או האדם
            <input
              className="input"
              required
              maxLength={goods || data.kind === 'debt' ? 80 : 100}
              value={data.counterparty}
              onChange={(e) => change('counterparty', e.target.value)}
            />
          </label>
          {goods || data.kind === 'debt' ? (
            <label>
              כיוון החוב
              <select
                required
                className="input"
                value={data.direction}
                onChange={(e) => change('direction', e.target.value)}
              >
                <option value="">בחירה</option>
                <option value="owe">אני חייב</option>
                <option value="owed">חייבים לי</option>
              </select>
            </label>
          ) : (
            <CategoryField
              businessId={draft.businessId}
              income={data.kind === 'income'}
              categories={categories}
              value={data.categoryId}
              change={(v) => change('categoryId', v)}
            />
          )}
          {!goods && (
            <label>
              אמצעי תשלום
              <select
                required
                className="input"
                value={data.payment}
                onChange={(e) => change('payment', e.target.value)}
              >
                <option value="">בחירת אמצעי תשלום</option>
                <option value="cash">מזומן</option>
                <option value="direct">דיירקט</option>
                <option value="credit">אשראי</option>
                <option value="transfer">העברה</option>
                <option value="check">שיק</option>
              </select>
            </label>
          )}
        </>
      )}
      <button
        type="submit"
        className="btn btn-primary"
        disabled={
          busy ||
          (goods
            ? !data.title.trim() || !data.counterparty.trim()
            : list
              ? !data.title.trim()
              : !data.counterparty.trim() || !(Number(data.amountText.replace(',', '.')) > 0))
        }
      >
        אישור ושמירת הפעולה
      </button>
      {discard ? (
        <>
          <button disabled={busy} type="button" className="btn btn-secondary" onClick={() => void resolve(true)}>
            מחיקת הטיוטה ללא רישום
          </button>
          <button type="button" className="link-btn" onClick={() => ask(false)}>
            ביטול
          </button>
        </>
      ) : (
        <button type="button" disabled={busy} className="link-btn" onClick={() => ask(true)}>
          מחיקת טיוטה
        </button>
      )}
      {error && <p role="alert">לא ניתן לעדכן את הטיוטה. בדקו את החיבור ואת הפרטים.</p>}
    </form>
  );
}
