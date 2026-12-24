import { useState } from 'react';
import { canVerifyAdminEmail, verifyAdminEmail } from '../../firebase/config';
import { isAdminEmail } from '../../config/admin';

import { useReadyAuth } from '../auth/AuthContext';

export function AdminVerification({ retry }: { retry: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const { user } = useReadyAuth();

  async function verify(send: boolean) {
    if (!canVerifyAdminEmail || !isAdminEmail(user.email)) return;
    setBusy(true);
    setMessage('');
    try {
      const result = await verifyAdminEmail(user.uid, send);
      if (result === 'verified') {
        retry();
      } else if (result === 'sent') {
        setMessage('נשלח מייל אימות. לאחר לחיצה על הקישור במייל, חזור לכאן ולחץ על „בדיקת אימות”.');
      } else {
        setMessage('כתובת המייל עדיין לא אומתה. יש לפתוח את קישור האימות שנשלח למייל.');
      }
    } catch (error) {
      const code = (error as { code?: string }).code;
      setMessage(
        code === 'auth/too-many-requests'
          ? 'בוצעו יותר מדי ניסיונות. אפשר לבדוק אם מייל האימות כבר הגיע, או לנסות שוב מאוחר יותר.'
          : 'לא הצלחנו להשלים את בדיקת האימות. יש לבדוק את החיבור ולנסות שוב.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card error-card">
      <p role="alert">כדי לפתוח את מסך הניהול צריך לאמת את כתובת המייל של חשבון המנהל.</p>
      {!canVerifyAdminEmail ? (
        <p>יש להשלים את אימות המייל במסך הניהול באתר, ואז לצאת ולהתחבר מחדש בתוכנה.</p>
      ) : (
        <>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void verify(true)}>
            שליחת מייל אימות
          </button>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void verify(false)}>
            בדיקת אימות
          </button>
        </>
      )}
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={retry}>
        ניסיון חוזר
      </button>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
