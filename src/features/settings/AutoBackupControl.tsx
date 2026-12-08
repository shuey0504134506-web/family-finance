import { useEffect, useState } from 'react';
import { Field } from '../../components/Field';
import { createBackupRecipient, MIN_RECOVERY_PASSWORD_LENGTH } from '../../domain/backupEncryption';
import { auth } from '../../firebase/config';
import { getLang } from '../../i18n/lang';
import { saveFile } from '../../native/saveFile';
import { useReadyAuth } from '../auth/AuthContext';
import { readAutoBackup, writeAutoBackup } from './autoBackupStore';
import { createManagedBackup, latestManagedBackup } from './managedBackup';

export function AutoBackupControl() {
  const { user } = useReadyAuth();
  const [state, setState] = useState(() => readAutoBackup(user.uid));
  const [last, setLast] = useState<number | null>(null);
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    const sync = () => {
      setState(readAutoBackup(user.uid));
      void latestManagedBackup(user.uid, false).then(value => {
        if (current) setLast(value?.at ?? null);
      }).catch(() => {
        if (current) setLast(null);
      });
    };
    sync();
    window.addEventListener('ff-auto-backup', sync);
    window.addEventListener('storage', sync);
    return () => {
      current = false;
      window.removeEventListener('ff-auto-backup', sync);
      window.removeEventListener('storage', sync);
    };
  }, [user.uid]);

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      await action();
    } catch {
      setError('לא הצלחנו להשלים את הגיבוי. יש לבדוק את החיבור ואת המקום הפנוי. גיבוי קודם לא הוחלף.');
    } finally {
      setBusy(false);
    }
  };

  return <div className="stack">
    <h4 className="subhead">גיבוי אוטומטי שבועי</h4>
    <p className="muted small">שלושת הגיבויים המוצפנים האחרונים נשמרים באפליקציה במכשיר. לשחזור במכשיר אחר יש להוריד עותק ולשמור את סיסמת השחזור בנפרד.</p>
    {state.enabled && state.recipient ? <>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void run(async () => {
        if (state.recipient && !await createManagedBackup(user.uid, state.recipient, false)) setError('כבר מתבצע גיבוי לחשבון. אפשר לנסות שוב לאחר שיסתיים.');
      })}>גיבוי עכשיו</button>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void run(async () => writeAutoBackup(user.uid, null))}>הפסקת גיבוי אוטומטי</button>
    </> : <>
      <Field label="סיסמת שחזור לגיבוי אוטומטי" type="password" autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} />
      <Field label="אימות סיסמת שחזור" type="password" autoComplete="new-password" value={repeat} onChange={event => setRepeat(event.target.value)} />
      <button type="button" className="btn btn-secondary" disabled={busy || password.length < MIN_RECOVERY_PASSWORD_LENGTH || password !== repeat} onClick={() => void run(async () => {
        const recipient = await createBackupRecipient(password);
        if (auth.currentUser?.uid !== user.uid) return;
        writeAutoBackup(user.uid, recipient);
        setPassword('');
        setRepeat('');
        await createManagedBackup(user.uid, recipient, false);
      })}>הפעלת גיבוי אוטומטי מוצפן</button>
    </>}
    <p className="muted small">{last === null ? 'אין גיבוי מוצפן שנשמר במכשיר.' : `${new Date(last).toLocaleString(getLang(), { dateStyle: 'short', timeStyle: 'short' })}`}</p>
    {last !== null && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void run(async () => {
      const latest = await latestManagedBackup(user.uid, true);
      if (!latest?.encrypted || auth.currentUser?.uid !== user.uid) return;
      await saveFile(`finance-auto-backup-${new Date(latest.at).toISOString().slice(0, 10)}.json`, latest.encrypted, 'application/json');
    })}>הורדת הגיבוי האחרון</button>}
    {error && <div className="form-error" role="alert">{error}</div>}
  </div>;
}
