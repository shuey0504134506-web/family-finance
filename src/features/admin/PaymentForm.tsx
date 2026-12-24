import { useState } from 'react';
import { setPaymentRequest, type AdminUserRow, type PaymentRequest } from '../../services/adminService';

import { inputDate, endOfDay } from './adminDates';

export function PaymentForm({
  row,
  onSaved,
  onCancel,
}: {
  row: AdminUserRow;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const existing = row.payment;
  const [date, setDate] = useState(existing ? inputDate(existing.dueAt) : '');
  const [amountText, setAmountText] = useState(existing?.amountText ?? '');
  const [url, setUrl] = useState(existing?.url ?? '');
  const [message, setMessage] = useState(existing?.message ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (payment: PaymentRequest | null) => {
    setBusy(true);
    setError(null);
    try {
      await setPaymentRequest(row.uid, payment);
      onSaved();
    } catch (e) {
      const msg = (e as { message?: string }).message;
      setError(
        msg && /https/.test(msg)
          ? 'קישור התשלום חייב להתחיל ב-https://'
          : 'השמירה נכשלה. יש לבדוק את הפרטים ולנסות שוב.',
      );
      setBusy(false);
    }
  };

  const save = () => {
    const dueAt = endOfDay(date);
    if (dueAt === null) {
      setError('יש לבחור מועד נעילה.');
      return;
    }
    void run({ dueAt, amountText: amountText.trim(), url: url.trim(), message: message.trim() });
  };

  return (
    <div className="stack" role="group" aria-label="דרישת תשלום">
      <label className="field-label" htmlFor={`pay-date-${row.uid}`}>
        נעילה בסוף היום
      </label>
      <input
        id={`pay-date-${row.uid}`}
        className="input"
        type="date"
        value={date}
        onChange={(e) => setDate(e.target.value)}
      />
      <label className="field-label" htmlFor={`pay-amount-${row.uid}`}>
        סכום (טקסט חופשי, לא חובה)
      </label>
      <input
        id={`pay-amount-${row.uid}`}
        className="input"
        maxLength={60}
        value={amountText}
        onChange={(e) => setAmountText(e.target.value)}
        placeholder="לדוגמה: 50 ₪ לחודש"
      />
      <label className="field-label" htmlFor={`pay-url-${row.uid}`}>
        קישור לתשלום (לא חובה)
      </label>
      <input
        id={`pay-url-${row.uid}`}
        className="input"
        dir="ltr"
        inputMode="url"
        maxLength={500}
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="https://"
      />
      <label className="field-label" htmlFor={`pay-msg-${row.uid}`}>
        הודעה למשתמש (לא חובה)
      </label>
      <textarea
        id={`pay-msg-${row.uid}`}
        className="input"
        rows={3}
        maxLength={1000}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
      />
      <p className="muted small">
        עד מועד הנעילה מוצג למשתמש פס תזכורת בשבוע האחרון. אחריו האפליקציה ננעלת, והנתונים נשמרים.
      </p>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="form-actions">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>
          שמירה
        </button>
        {existing ? (
          <button type="button" className="btn btn-outline" disabled={busy} onClick={() => void run(null)}>
            הסרת דרישת תשלום
          </button>
        ) : null}
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onCancel}>
          ביטול
        </button>
      </div>
    </div>
  );
}
