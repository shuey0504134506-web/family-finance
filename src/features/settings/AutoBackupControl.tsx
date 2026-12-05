import { useEffect, useState } from 'react';
import { AUTO_BACKUP_FILENAME } from '../../domain/autoBackup';
import { getLang } from '../../i18n/lang';
import { Capacitor } from '@capacitor/core';
import { saveBackupFile } from '../../native/backupFile';
import { exportAllData } from '../../services/accountService';
import { useReadyAuth } from '../auth/AuthContext';
import { readAutoBackup, writeAutoBackup } from './autoBackupStore';

/** הגדרת גיבוי אוטומטי שבועי עם שמירת עותקים קודמים. */
export function AutoBackupControl() {
  const { user } = useReadyAuth();
  const [state, setState] = useState(() => readAutoBackup(user.uid));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const native = Capacitor.isNativePlatform();

  useEffect(() => {
    const sync = () => setState(readAutoBackup(user.uid));
    window.addEventListener('ff-auto-backup', sync);
    return () => window.removeEventListener('ff-auto-backup', sync);
  }, [user.uid]);

  const toggle = (enabled: boolean) => {
    setError('');
    // הפעלה: הגיבוי הראשון ירוץ בפתיחה הבאה של האפליקציה (או מיד בלחיצה על "גיבוי עכשיו")
    writeAutoBackup(user.uid, { ...state, enabled });
  };

  const backupNow = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const { backup } = await exportAllData(user.uid);
      const result = await saveBackupFile(AUTO_BACKUP_FILENAME, JSON.stringify(backup, null, 2));
      writeAutoBackup(user.uid, { ...readAutoBackup(user.uid), lastAt: Date.now(), ...result });
    } catch {
      setError('הגיבוי לא הצליח. בדוק חיבור ומקום פנוי ונסה שוב. הגיבוי הקודם לא הוחלף.');
    } finally {
      setBusy(false);
    }
  };

  const last = state.lastAt === null ? null : new Date(state.lastAt);
  const lastText = last ? last.toLocaleString(getLang(), { dateStyle: 'short', timeStyle: 'short' }) : null;

  return (
    <div className="stack">
      <h4 className="subhead">גיבוי אוטומטי שבועי</h4>
      <label className="check-row">
        <input type="checkbox" checked={state.enabled} onChange={(e) => toggle(e.target.checked)} />
        <span>גיבוי אוטומטי פעם בשבוע</span>
      </label>
      <p className="muted small">
        {native
          ? 'כל גיבוי נשמר בקובץ חדש. עותקים קודמים נשמרים; אפשר למחוק אותם ידנית לאחר אימות הגיבוי החדש.'
          : 'הדפדפן מבקש להוריד קובץ גיבוי, אך אינו מאשר שהקובץ נשמר בפועל.'}
      </p>
      <p className="muted small">{lastText ? (state.confirmed === true ? 'הגיבוי האחרון:' : 'ניסיון הגיבוי האחרון:') : 'עדיין לא בוצע גיבוי אוטומטי.'} {lastText}</p>
      {state.location && <p className="muted small" dir="auto">{state.location}</p>}
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void backupNow()}>
        {busy ? 'מגבה…' : 'גיבוי עכשיו'}
      </button>
    </div>
  );
}
