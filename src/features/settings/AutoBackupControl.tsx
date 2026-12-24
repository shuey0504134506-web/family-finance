import { isLocalAccount } from '../../services/localAccount';
import { useSyncNotice } from '../sync/SyncNotice';
import { beginRecoverySession, hasRecoverySession, unwrapRecovery } from '../../domain/recoverySession';
import { verifyAccountPassword } from '../../services/accountService';
import { listRecovery, saveRecovery } from '../../services/recoveryStore';
import { useEffect, useState } from 'react';
import { Field } from '../../components/Field';
import { createBackupRecipient, MIN_RECOVERY_PASSWORD_LENGTH } from '../../domain/backupEncryption';
import { googleOnly, auth } from '../../firebase/config';
import { getLang } from '../../i18n/lang';
import { saveFile } from '../../native/saveFile';
import { useReadyAuth } from '../auth/AuthContext';
import { readAutoBackup, writeAutoBackup } from './autoBackupStore';
import { createManagedBackup } from './managedBackup';
import { latestManagedBackup } from './managedBackupDb';

export function AutoBackupControl({ blocked }: { blocked: boolean }) {
  const { record } = useSyncNotice();
  const { user } = useReadyAuth();
  const google=googleOnly(user);
  const [state, setState] = useState(() => readAutoBackup(user.uid));
  const [last, setLast] = useState<Awaited<ReturnType<typeof latestManagedBackup>>>(null);
  const [account, setAccount] = useState('');
  const [showAuth, setShowAuth] = useState(false);
  const [revealed, setRevealed] = useState<{ at: number; value: string }[]>([]);
  const [saved, setSaved] = useState(false);
  const [unlocked, setUnlocked] = useState(hasRecoverySession(user.uid));
  useEffect(() => {
    if (!revealed.length) return;
    const hide = () => setRevealed([]);
    const timer = window.setTimeout(hide, 30000);
    document.addEventListener('visibilitychange', hide);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', hide); };
  }, [revealed]);
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    let revision = 0;
    const sync = () => {
      const request = ++revision;
      const next = readAutoBackup(user.uid);
      setState(next);
      void latestManagedBackup(user.uid, false).then(value => {
        if (!current || request !== revision) return;
        setLast(value);
        if (value && next.recipient && value.recipientSalt === next.recipient.privateKey.salt) setError('');
      }).catch(() => {
        if (current && request === revision) setLast(null);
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
    if (busy || blocked) return;
    setError('');
    setBusy(true);
    try {
      await action();
    } catch {
      record('לא הצלחנו להשלים את הגיבוי. יש לבדוק את החיבור ואת המקום הפנוי. גיבוי קודם לא הוחלף.', 'backup');
      setError('לא הצלחנו להשלים את הגיבוי. יש לבדוק את החיבור ואת המקום הפנוי. גיבוי קודם לא הוחלף.');
    } finally {
      setBusy(false);
    }
  };

  const [stored, setStored] = useState(false);
  useEffect(() => {
    let current = true;
    if (!state.enabled && unlocked) void listRecovery(user.uid).then(rows => {
      if (current) setStored(rows.length > 0);
    }).catch(() => { if (current) setStored(false); });
    return () => { current = false; };
  }, [state.enabled, unlocked, user.uid]);
  useEffect(() => {
    if (!busy && last && state.recipient && last.recipientSalt !== state.recipient.privateKey.salt) {
      record('הגיבוי האחרון נפתח בסיסמת השחזור הקודמת. עדיין לא נשמר גיבוי עם הסיסמה החדשה. אפשר לנסות שוב בלחיצה על גיבוי עכשיו.', 'backup');
    }
  }, [busy, last, state.recipient, record]);
  const activate = async (secret: string) => {
    const recipient = await createBackupRecipient(secret);
    if (auth.currentUser?.uid !== user.uid) return;
    if(!google)await saveRecovery(user.uid, recipient.privateKey.salt, secret);
    setSaved(!google);
    writeAutoBackup(user.uid, recipient);
    setPassword('');
    setRepeat('');
    if (!await createManagedBackup(user.uid, recipient, false)) setError('כבר מתבצע גיבוי לחשבון. אפשר לנסות שוב לאחר שיסתיים.');
  };

  return <div className="stack">
    <h4 className="subhead">גיבוי אוטומטי שבועי</h4>
    <p className="muted small">שלושת הגיבויים המוצפנים האחרונים נשמרים באפליקציה במכשיר. לשחזור במכשיר אחר יש להוריד עותק ולשמור את סיסמת השחזור בנפרד.</p>
    {state.needsSetup && <p role="status">להמשך הגיבוי השבועי יש להגדיר פעם אחת סיסמת שחזור חדשה בהגדרות הגיבוי.</p>}
    {google?<p className="muted">בכניסה עם Google יש לשמור את סיסמת השחזור בנפרד. היא אינה נשמרת בחשבון. בלעדיה לא ניתן לפתוח גיבוי מוצפן.</p>:isLocalAccount(user) ? <p className="muted small">בחשבון מקומי הסיסמה נשמרת במכשיר הזה בלבד. במכשיר אחר נדרשת סיסמת השחזור.</p> :
    <p className="muted small">סיסמת השחזור נשמרת מוצפנת בחשבון. אחרי סנכרון וכניסה באותה סיסמת חשבון הקובץ ייפתח אוטומטית. בחשבון אחר או אחרי איפוס סיסמה נדרשת סיסמת השחזור. שמרו אותה בנפרד.</p>}
    {!google && (!unlocked || showAuth) && <>
      <Field label="סיסמת החשבון" type="password" autoComplete="current-password" value={account} onChange={e => setAccount(e.target.value)} />
      <button type="button" className="btn btn-secondary" disabled={busy || blocked || !account} onClick={() => void run(async () => {
        try {
          await verifyAccountPassword(user, account);
          if (auth.currentUser?.uid !== user.uid) return;
          beginRecoverySession(user.uid, account);
          setUnlocked(true);
          if (showAuth) {
            const records = await listRecovery(user.uid);
            const values = await Promise.all(records.map(async ({ id, box }) => {
              try { return { at: box.createdAt, value: await unwrapRecovery(user.uid, id, box) }; }
              catch { return null; }
            }));
            if (auth.currentUser?.uid !== user.uid) return;
            const valid = values.filter(v => v !== null);
            if (!valid.length) setError('לא נמצאה סיסמת שחזור שניתן לפתוח בחשבון זה.');
            setRevealed(valid);
            setShowAuth(false);
          }
        } catch { setError('האימות נכשל. בדקו את סיסמת החשבון ואת החיבור.'); }
        finally { setAccount(''); }
      })}>אימות סיסמת החשבון</button>
    </>}
    {!google && !showAuth && !revealed.length && <button type="button" className="btn btn-secondary" disabled={blocked || busy} onClick={() => setShowAuth(true)}>הצגת סיסמת השחזור</button>}
    {revealed.length > 0 && <>
      {revealed.map(({ at, value }) => <p key={at}>{new Date(at).toLocaleString(getLang())} <bdi dir="auto" translate="no">{value}</bdi></p>)}
      <button type="button" className="btn btn-secondary" onClick={() => setRevealed([])}>הסתרת סיסמת השחזור</button>
    </>}
    {saved && <p role="status">סיסמת השחזור נשמרה מוצפנת.</p>}
    {state.enabled && state.recipient ? <>
      <button type="button" className="btn btn-secondary" disabled={blocked || busy} onClick={() => void run(async () => {
        if (state.recipient && !await createManagedBackup(user.uid, state.recipient, false)) setError('כבר מתבצע גיבוי לחשבון. אפשר לנסות שוב לאחר שיסתיים.');
      })}>גיבוי עכשיו</button>
      <button type="button" className="btn btn-secondary" disabled={blocked || busy} onClick={() => void run(async () => { setSaved(false); writeAutoBackup(user.uid, null); })}>הפסקת גיבוי אוטומטי</button>
    </> : <>
      {stored && unlocked && <button type="button" className="btn btn-primary" disabled={blocked || busy} onClick={() => void run(async () => {
        const [latest] = await listRecovery(user.uid);
        if (!latest) throw Error('Missing recovery record');
        await activate(await unwrapRecovery(user.uid, latest.id, latest.box));
      })}>הפעלת גיבוי עם הסיסמה השמורה</button>}
      <Field label="סיסמת שחזור לגיבוי אוטומטי" type="password" autoComplete="new-password" error={password && password.length < MIN_RECOVERY_PASSWORD_LENGTH ? 'יש לבחור לפחות 12 תווים' : undefined} value={password} onChange={event => setPassword(event.target.value)} />
      <Field label="אימות סיסמת הגיבוי השבועי" type="password" autoComplete="new-password" error={repeat && password !== repeat ? 'הסיסמאות אינן זהות' : undefined} value={repeat} onChange={event => setRepeat(event.target.value)} />
      <button type="button" className="btn btn-secondary" disabled={blocked || busy || (!google && !unlocked) || password.length < MIN_RECOVERY_PASSWORD_LENGTH || password !== repeat} onClick={() => void run(async () => {
        await activate(password);
      })}>שמירת הסיסמה והפעלת גיבוי שבועי</button>
    </>}
    {state.recipient && <button type="button" className="btn btn-primary" disabled={blocked || busy} onClick={() => void run(async () => {
      if (!state.recipient || !await createManagedBackup(user.uid, state.recipient, false)) return setError('כבר מתבצע גיבוי לחשבון. אפשר לנסות שוב לאחר שיסתיים.');
      const latest = await latestManagedBackup(user.uid, true);
      if (!latest?.encrypted || latest.recipientSalt !== state.recipient.privateKey.salt || auth.currentUser?.uid !== user.uid) throw Error('Backup changed');
      await saveFile(`finance-backup-${new Date(latest.at).toISOString().slice(0,10)}.json`, latest.encrypted, 'application/json');
    })}>הורדת גיבוי מוצפן עכשיו</button>}
    <p className="muted small">{last === null ? 'אין גיבוי מוצפן שנשמר במכשיר.' : `${new Date(last.at).toLocaleString(getLang(), { dateStyle: 'short', timeStyle: 'short' })}`}</p>
    {last && state.recipient && last.recipientSalt !== state.recipient.privateKey.salt &&
      <p role="alert">הגיבוי האחרון נפתח בסיסמת השחזור הקודמת. עדיין לא נשמר גיבוי עם הסיסמה החדשה. אפשר לנסות שוב בלחיצה על גיבוי עכשיו.</p>}
    {last !== null && <button type="button" className="btn btn-secondary" disabled={blocked || busy} onClick={() => void run(async () => {
      const latest = await latestManagedBackup(user.uid, true);
      if (!latest?.encrypted || auth.currentUser?.uid !== user.uid) return;
      await saveFile(`finance-auto-backup-${new Date(latest.at).toISOString().slice(0, 10)}.json`, latest.encrypted, 'application/json');
    })}>הורדת הגיבוי האחרון</button>}
    {error && <div className="form-error" role="alert">{error}</div>}
  </div>;
}
