import { useState } from 'react';
import { Field } from '../../../src/components/Field';
import { useController, useUi } from './useController';
import { getLang } from '../../../src/i18n/lang';

const fmt = (t: number | null) => (t ? new Date(t).toLocaleString(getLang(), { dateStyle: 'short', timeStyle: 'short' }) : 'עוד לא');

/** מצב הסנכרון במבט אחד: מקומי בלבד, מסונכרן, ממתין לחיבור, או סנכרון בעיצומו. */
export function SyncChip() {
  const ui = useUi();
  const c = useController();
  const [open, setOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState('');
  async function exportRecoveryCopy() {
    setExporting(true); setExportNotice('');
    try {
      const name = await c.exportPendingVault();
      if (!window.desktopStore?.exportVault) throw Error('Export unavailable');
      const saved = await window.desktopStore.exportVault(name, getLang());
      setExportNotice(saved ? 'העותק המוצפן נשמר. שמרו עליו במקום בטוח.' : 'השמירה בוטלה.');
    } catch { setExportNotice('לא הצלחנו לייצא. הנתונים נשארו במחשב.'); }
    finally { setExporting(false); }
  }
  const s = ui.sync;
  let text: string;
  let tone: string;
  if (s.kind === 'local') { text = 'חשבון מנותק · הנתונים במחשב בלבד'; tone = 'local'; }
  else if (ui.needsPasswordSync) { text = 'הסיסמה שונתה במקום אחר'; tone = 'warn'; }
  else if (s.kind === 'offline' || !ui.online) { text = s.pending > 0 ? `אין חיבור · ${s.pending} שינויים ממתינים` : 'אין חיבור · נשמר במחשב'; tone = 'offline'; }
  else if (s.kind === 'syncing') { text = 'מסנכרן…'; tone = 'sync'; }
  else if (s.kind === 'error') { text = s.conflict ? 'נדרש בירור סנכרון · נשמר במחשב' : `${s.failed} שינויים לא סונכרנו`; tone = 'warn'; }
  else { text = !s.lastSync ? 'ממתין לסנכרון' : s.pending > 0 ? `${s.pending} שינויים ממתינים` : 'מסונכרן'; tone = !s.lastSync || s.pending > 0 ? 'warn' : 'ok'; }

  return (
    <div className={`sync-chip sync-${tone}`} role="status" aria-live="polite">
      <button type="button" className="sync-chip-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="sync-dot" aria-hidden="true" /> {text}
      </button>
      {open && (
        <div className="sync-detail">
          {s.kind === 'local' ? <p className="muted small">החשבון הזה מנותק לצמיתות: שום דבר ממנו לא נשלח לשרת, גם כשיש אינטרנט.</p> : (
            <>
              <p className="muted small">סנכרון אחרון: {fmt(s.lastSync)}</p>
              {s.kind === 'error' && s.conflict && <p role="alert">
                {s.conflict === 'legacy' ? 'קיימים שינויים מגרסה קודמת שאין להם היסטוריית סנכרון מלאה.' : 'הנתונים בשרת השתנו מאז העריכה במחשב.'}
                {' '}השינויים נשמרו בכספת המקומית ולא דרסו נתונים בשרת. אפשר להמשיך לערוך במחשב; השינויים החדשים ימתינו לסנכרון. אין למחוק את החשבון או להתקין מחדש לפני בירור.
              </p>}
              {s.pending > 0 && <>
                <button type="button" className="chip-btn" disabled={exporting} onClick={()=>void exportRecoveryCopy()}>
                  שמירת עותק מוצפן של השינויים
                </button>
                <p className="muted small">הקובץ כולל כספת מוצפנת לשחזור עתידי באמצעות סיסמת הכספת. עדיין אין ייבוא או מיזוג אוטומטי. שמרו גם את הכספת הקיימת; אין לשלוח את הקובץ או את הסיסמה לצד לא מוכר.</p>
                {ui.saveFailed && <p role="alert">שמירת הכספת נכשלה. אל תסגרו את התוכנה עד שתוכלו לשמור עותק מוצפן.</p>}
                {exportNotice && <p role="status">{exportNotice}</p>}
              </>}
              <button type="button" className="chip-btn" disabled={!ui.online} onClick={() => void c.syncNow()}>סנכרון עכשיו</button>
            </>
          )}
          {ui.needsPasswordSync && <AdoptPassword />}
        </div>
      )}
    </div>
  );
}

function AdoptPassword() {
  const c = useController();
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  return (
    <form className="sync-adopt" onSubmit={(e) => { e.preventDefault(); void c.adoptCloudPassword(pw).catch(() => setErr('הסיסמה שגויה')); }}>
      <Field label="הסיסמה החדשה של החשבון" type="password" dir="ltr" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} error={err || undefined} />
      <button type="submit" className="chip-btn">עדכון</button>
    </form>
  );
}
