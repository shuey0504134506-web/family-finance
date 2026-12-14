import { useEffect, useRef, useState } from 'react';
import { saveDeferredUpdate } from './deferredUpdate';
import { NotificationDialog } from '../features/notifications/NotificationDialog';
import { snoozed } from '../features/notifications/snooze';
import { findUpdate, readyVersion, updatePending, type UpdateInfo } from './appUpdate';
import { ReleaseChanges, UpdateAction, useUpdateRunner } from './updateControls';
import { useLang } from '../i18n/useLang';

const SKIP_KEY = 'ff.update.skipped.v2';
/** "אחר כך" משתיק את ההצעה לכמה שעות בלבד (ולא לתמיד), ואז היא חוזרת גם בלי לסגור את האפליקציה. */
const SKIP_MS = 6 * 60 * 60 * 1000;
const CHECK_EVERY_MS = 30 * 60 * 1000;
const MIN_GAP_MS = 5 * 60 * 1000;

function skipped(version: string): boolean {
  try {
    const raw = JSON.parse(localStorage.getItem(SKIP_KEY) ?? 'null') as { version?: string; until?: number } | null;
    return raw?.version === version && typeof raw.until === 'number' && raw.until > Date.now();
  } catch {
    return false;
  }
}
function skipVersion(version: string): void {
  try {
    localStorage.setItem(SKIP_KEY, JSON.stringify({ version, until: Date.now() + SKIP_MS }));
  } catch {
    // אחסון חסום: החלון יוצג שוב בפתיחה הבאה
  }
}

/** חלון קופץ שמציע לעדכן כשיצאה גרסה חדשה של האפליקציה (אנדרואיד) או התוכנה (Windows). */
export function UpdatePrompt() {
  useLang();
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const runner = useUpdateRunner(info);
  const { state } = runner;
  const lastCheck = useRef(0);
  const busy = useRef(false);
  busy.current = state === 'busy';

  useEffect(() => {
    let alive = true;
    const check = (force = false) => {
      // לא בודקים שוב ושוב, ולא מחליפים את החלון כשההורדה רצה
      if (busy.current || (!force && Date.now() - lastCheck.current < MIN_GAP_MS)) return;
      lastCheck.current = Date.now();
      void findUpdate().then((u) => {
        if (!alive || busy.current) return;
        if (!u || snoozed('device', 'update-' + u.version)) return;
        // הורדה שהסתיימה ומחכה להתקנה מוצגת תמיד, גם אם המשתמש דחה את ההצעה קודם
        setInfo((cur) => (cur ? cur : readyVersion() === u.version || (u.kind === 'android' && updatePending()) || !skipped(u.version) ? u : null));
      });
    };
    // מעט אחרי הפתיחה, כדי לא להתחרות בטעינת המסך
    const first = window.setTimeout(() => check(true), 1500);
    // וגם בכל חזרה לאפליקציה וכל חצי שעה, לא רק בפתיחה מחדש
    const onVisible = () => {
      if (document.visibilityState === 'visible') check(readyVersion() !== null || updatePending());
    };
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(() => check(), CHECK_EVERY_MS);
    return () => {
      alive = false;
      window.clearTimeout(first);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  useEffect(() => {
    if (info) saveDeferredUpdate(info);
  }, [info]);

  if (!info) return null;
  const windows = info.kind === 'windows';
  const downloaded = !windows && readyVersion() === info.version;

  const later = () => {
    // בזמן הורדה לא סוגרים את החלון בטעות (לחיצה על הרקע או Back)
    if (state === 'busy') return;
    skipVersion(info.version);
    setInfo(null);
  };

  return (
    <NotificationDialog title="גרסה חדשה זמינה" uid="device" ids={['update-' + info.version]}
      busy={state === 'busy'} onClose={later} onLater={() => setInfo(null)}>
      <div className="stack">
        <p>{windows ? 'יצאה גרסה חדשה של התוכנה.' : 'יצאה גרסה חדשה של האפליקציה.'}</p>
        <p className="muted small" dir="ltr">
          {info.current} → {info.version}
        </p>
        <ReleaseChanges changes={info.changes} changesEn={info.changesEn} />
        <p className="muted small">
          {windows
            ? 'התוכנה תוריד את העדכון, תיסגר ותפתח את ההתקנה. הנתונים שלך נשמרים.'
            : downloaded
              ? 'העדכון כבר הורד למכשיר. לחיצה על "התקנה עכשיו" פותחת את מסך ההתקנה, והנתונים שלך נשמרים.'
              : 'האפליקציה תוריד את העדכון ותפתח את מסך ההתקנה. מאשרים "התקנה", והנתונים שלך נשמרים.'}
        </p>
        <UpdateAction info={info} runner={runner} />
      </div>
    </NotificationDialog>
  );
}
