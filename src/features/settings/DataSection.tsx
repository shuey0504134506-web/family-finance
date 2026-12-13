import { isSharedDevice } from '../../services/devicePrivacy';
import { Field } from '../../components/Field';
import { auth } from '../../firebase/config';
import { decryptBackup, encryptBackup, isEncryptedBackup, MAX_ENCRYPTED_BACKUP_BYTES, MIN_RECOVERY_PASSWORD_LENGTH } from '../../domain/backupEncryption';
import { readRecovery } from '../../services/recoveryStore';
import { withBackupLock } from './managedBackup';
import { saveFile } from '../../native/saveFile';
import { suppressLock } from '../../services/lockSuppress';
import { useRef, useState } from 'react';
import { transactionsToCsv } from '../../domain/export';
import { MAX_BACKUP_BYTES, parseBackup, type RestorePlan } from '../../domain/restore';
import { applyRestore, exportAllData, planNewData } from '../../services/accountService';
import { describeError } from '../../services/authErrors';
import { useReadyAuth } from '../auth/AuthContext';
import { AutoBackupControl } from './AutoBackupControl';

const countOf = (plan: RestorePlan) =>
  plan.businesses.length + plan.categories.length + plan.debts.length + plan.standingOrders.length + plan.budgets.length + plan.tasks.length + plan.shoppingItems.length +
  plan.businessTransactions.length + plan.householdTransactions.length + plan.attachments.length + plan.extraSettings.length;

/** יצוא, גיבוי ושחזור. הקבצים נשמרים במכשיר בלבד ואינם נשלחים לשום מקום. */
export function DataSection() {
  const { user } = useReadyAuth();
  const [busy, setBusy] = useState<'json' | 'csv' | null>(null);
  const [backupPassword, setBackupPassword] = useState('');
  const [repeatPassword, setRepeatPassword] = useState('');
  const [lockedFile, setLockedFile] = useState<string | null>(null);
  const [restorePassword, setRestorePassword] = useState('');
  const [preparing, setPreparing] = useState(false);
  const [withImages, setWithImages] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const run = async (kind: 'json' | 'csv') => {
    if (busy || (kind === 'json' && (backupPassword.length < MIN_RECOVERY_PASSWORD_LENGTH || backupPassword !== repeatPassword))) return;
    setBusy(kind);
    setError('');
    setMessage('');
    try {
      const makeFile = async () => {
        const { backup, transactions } = await exportAllData(user.uid, { withAttachments: kind === 'json' && withImages, requireComplete: kind === 'json' });
        const stamp = new Date().toISOString().slice(0, 10);
        const text = kind === 'json' ? await encryptBackup(JSON.stringify(backup), backupPassword) : `\uFEFF${transactionsToCsv(transactions)}`;
        if (auth.currentUser?.uid !== user.uid) throw new Error('Account changed');
        const outcome = kind === 'json'
          ? await saveFile(`finance-backup-${stamp}.json`, text, 'application/json')
          : await saveFile(`finance-transactions-${stamp}.csv`, text, 'text/csv;charset=utf-8');
        return { outcome, transactions };
      };
      const result = kind === 'json' ? await withBackupLock(user.uid, makeFile) : await makeFile();
      if (!result) return setError('כבר מתבצע גיבוי לחשבון. אפשר לנסות שוב לאחר שיסתיים.');
      const { outcome, transactions } = result;
      if (kind === 'json') {
        setBackupPassword('');
        setRepeatPassword('');
      }
      if (outcome === 'cancelled') setMessage('');
      else if (outcome === 'shared') setMessage(`הקובץ מוכן (${transactions.length} פעולות). בחלון שנפתח אפשר לבחור "שמירה בקבצים", Drive, מייל או וואטסאפ.`);
      else if (outcome === 'saved-downloads') setMessage(`הקובץ נשמר בתיקיית ההורדות בטלפון, בתיקייה "ניהול כספים" (${transactions.length} פעולות).`);
      else if (outcome === 'saved-documents') setMessage(`הקובץ נשמר בתיקיית המסמכים (Documents) של המכשיר (${transactions.length} פעולות).`);
      else setMessage(`הקובץ הורד למכשיר (${transactions.length} פעולות).`);
    } catch (caught) {
      const code = (caught as { code?: string } | null)?.code;
      setError(code ? describeError(caught) : 'לא הצלחנו להכין או לשמור את הקובץ. יש לבדוק את החיבור ואת המקום הפנוי ולנסות שוב.');
    } finally {
      setBusy(null);
    }
  };

  const fileInput = useRef<HTMLInputElement>(null);
  const [restore, setRestore] = useState<{ plan: RestorePlan; existing: number; fileHadSettings: boolean } | null>(null);
  const [replaceSettings, setReplaceSettings] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const previewRestore = async (text: string) => {
    const parsed = parseBackup(text);
    if (!parsed.ok) return setError(parsed.error);
    const { plan, alreadyExisting } = await planNewData(user.uid, parsed.plan);
    if (auth.currentUser?.uid !== user.uid) return;
    setReplaceSettings(false);
    setRestore({ plan: { ...plan, invalid: parsed.plan.invalid }, existing: alreadyExisting, fileHadSettings: parsed.plan.settings !== null });
  };

  const previewRef = useRef<HTMLDivElement>(null);

  const onPickFile = async (file: File | undefined) => {
    if (!file || busy || preparing || restoring) return;
    setError('');
    setMessage('');
    setRestore(null);
    setLockedFile(null);
    setRestorePassword('');
    if (file.size > MAX_ENCRYPTED_BACKUP_BYTES) return setError('הקובץ גדול מדי.');
    setPreparing(true);
    try {
      const text = await file.text();
      if (isEncryptedBackup(text)) {
        let json: string | undefined;
        try {
          const box = JSON.parse(text);
          if (box.mode === 'recipient' && !isSharedDevice()) {
            json = await decryptBackup(text, await readRecovery(user.uid, box.privateKey.salt));
          }
        } catch { /* Different account, old file or unavailable session: request recovery password. */ }
        if (auth.currentUser?.uid !== user.uid) return;
        if (json) {
          await previewRestore(json);
          requestAnimationFrame(() => previewRef.current?.scrollIntoView({ block: 'start' }));
        } else setLockedFile(text);
      }
      else if (file.size > MAX_BACKUP_BYTES) setError('הקובץ גדול מדי.');
      else await previewRestore(text);
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      setPreparing(false);
    }
  };

  const unlockBackup = async () => {
    if (!lockedFile || !restorePassword || preparing) return;
    setPreparing(true);
    setError('');
    try {
      let json: string;
      try {
        json = await decryptBackup(lockedFile, restorePassword);
      } catch {
        return setError('לא ניתן לפתוח את הגיבוי. סיסמת השחזור שגויה או שהקובץ פגום.');
      }
      setLockedFile(null);
      setRestorePassword('');
      await previewRestore(json);
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      setPreparing(false);
    }
  };

  const onRestore = async () => {
    if (!restore || restoring) return;
    setRestoring(true);
    setError('');
    try {
      const added = await applyRestore(user.uid, restore.plan, replaceSettings);
      setMessage(`השחזור הושלם: ${added} פריטים נוספו.`);
      setRestore(null);
    } catch (caught) {
      setError(`${describeError(caught)} אפשר להריץ את השחזור שוב: מה שכבר נוסף לא יוכפל.`);
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="stack">
        {!isSharedDevice() && <AutoBackupControl blocked={busy !== null || preparing || restoring} key={user.uid} />}
        <details>
          <summary>הורדת קובץ גיבוי עם סיסמה</summary>
          <div className="stack">
            <label className="check-row">
              <input type="checkbox" checked={withImages} onChange={(e) => setWithImages(e.target.checked)} />
              <span>לכלול בגיבוי גם את תמונות הקבלות והתלושים (הקובץ יהיה גדול יותר)</span>
            </label>
            <Field label="סיסמת שחזור לגיבוי" type="password" autoComplete="new-password" error={backupPassword && backupPassword.length < MIN_RECOVERY_PASSWORD_LENGTH ? 'יש לבחור לפחות 12 תווים' : undefined} value={backupPassword} onChange={e => setBackupPassword(e.target.value)} />
            <Field label="אימות סיסמת שחזור" type="password" autoComplete="new-password" error={repeatPassword && backupPassword !== repeatPassword ? 'הסיסמאות אינן זהות' : undefined} value={repeatPassword} onChange={e => setRepeatPassword(e.target.value)} />
            <p className="muted small">יש לבחור סיסמת שחזור של 12 תווים לפחות ולשמור אותה בנפרד. בלעדיה הגיבוי המוצפן לא ייפתח.</p>
            <button type="button" className="btn btn-secondary" disabled={busy !== null || backupPassword.length < MIN_RECOVERY_PASSWORD_LENGTH || backupPassword !== repeatPassword} onClick={() => void run('json')}>
              {busy === 'json' ? 'מכין…' : 'הורדת גיבוי מוצפן (JSON)'}
            </button>
          </div>
        </details>
        <button type="button" className="btn btn-secondary" disabled={busy !== null} onClick={() => void run('csv')}>
          {busy === 'csv' ? 'מכין…' : 'הורדת הפעולות לאקסל (CSV)'}
        </button>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        {message && (
          <div className="form-success" role="status">
            {message}
          </div>
        )}
        <p className="muted small">הקבצים נשמרים במכשיר בלבד. כדאי לשמור גיבוי במקום בטוח מדי פעם.</p>

        <hr className="divider" />
        <h4 className="subhead">שחזור מקובץ גיבוי</h4>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            void onPickFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <button type="button" className="btn btn-secondary" disabled={busy !== null || restoring || preparing} onClick={() => {
            suppressLock();
            fileInput.current?.click();
          }}>
          בחירת קובץ גיבוי (JSON)
        </button>
        <p className="muted small">השחזור רק מוסיף מה שחסר. פעולות וקטגוריות שכבר קיימות לא נדרסות ולא נמחקות.</p>

        {lockedFile && <div className="stack">
          <Field label="סיסמת שחזור לפתיחת הגיבוי" type="password" value={restorePassword} onChange={e => setRestorePassword(e.target.value)} />
          <button type="button" className="btn btn-secondary" disabled={preparing || !restorePassword} onClick={() => void unlockBackup()}>פתיחת גיבוי מוצפן</button>
        </div>}

        {restore && (
          <div ref={previewRef} className="card notice-card" role="status">
            <p>
              <strong>נמצאו בקובץ {countOf(restore.plan)} פריטים חדשים לשחזור:</strong>
            </p>
            <ul className="plain-list">
              <li>{restore.plan.businessTransactions.length} פעולות עסק</li>
              <li>{restore.plan.householdTransactions.length} פעולות משק בית</li>
              <li>{restore.plan.categories.length} קטגוריות</li>
              <li>{restore.plan.budgets.length} תקציבים</li>
              <li>{restore.plan.tasks.length} משימות</li>
              <li>{restore.plan.shoppingItems.length} פריטי קניות</li>
              <li>{restore.plan.debts.length} חובות</li>
              <li>{restore.plan.standingOrders.length} הוראות קבע</li>
              {restore.plan.attachments.length > 0 && <li>{restore.plan.attachments.length} פעולות עם תמונות מצורפות</li>}
              {restore.plan.extraSettings.length > 0 && <li>{restore.plan.extraSettings.length} הגדרות נוספות (אמצעי תשלום, לוגו ועוד)</li>}
            </ul>
            {restore.existing > 0 && <p className="muted small">{restore.existing} פריטים כבר קיימים בחשבון ולא ישונו.</p>}
            {restore.plan.invalid > 0 && <p className="muted small">{restore.plan.invalid} פריטים בקובץ אינם תקינים ויידלגו.</p>}
            {restore.fileHadSettings && (
              <label className="check-row">
                <input type="checkbox" checked={replaceSettings} onChange={(e) => setReplaceSettings(e.target.checked)} />
                <span>להחליף גם את הגדרות המעשרות והחישוב בהגדרות מהקובץ</span>
              </label>
            )}
            <div className="stack">
              <button type="button" className="btn btn-primary" disabled={restoring || (countOf(restore.plan) === 0 && !replaceSettings)} onClick={() => void onRestore()}>
                {restoring ? 'משחזר…' : 'שחזור'}
              </button>
              <button type="button" className="btn btn-secondary" disabled={restoring} onClick={() => setRestore(null)}>
                ביטול
              </button>
            </div>
          </div>
        )}
    </div>
  );
}
