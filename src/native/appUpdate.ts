import { suppressLock } from '../services/lockSuppress';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { installerUrl, isNewerVersion, latestRelease, RELEASES_API, type ReleaseInfo } from '../domain/releases';

/** עדכון מתוך האפליקציה: באנדרואיד (APK) ובתוכנת Windows. בדפדפן רגיל האתר מתעדכן לבד. */
export type UpdateKind = 'android' | 'windows';
export interface UpdateInfo {
  kind: UpdateKind;
  current: string;
  version: string;
  url: string;
  changes: string[];
  changesEn?: string[];
}

declare global {
  interface Window {
    desktopUpdate?: {
      version(): Promise<string>;
      install(url: string): Promise<void>;
    };
  }
}

interface AppUpdaterPlugin {
  download(options: { url: string }): Promise<void>;
  install(): Promise<{ needsPermission: boolean }>;
  canInstall(): Promise<{ granted: boolean }>;
  requestInstallPermission(): Promise<void>;
  addListener(event: 'progress', fn: (e: { percent: number }) => void): Promise<{ remove: () => Promise<void> }>;
}
/** התוסף המקורי באנדרואיד (AppUpdaterPlugin.java). בגרסאות ישנות שאין בהן אותו, הקריאה נכשלת ונופלים להורדה בדפדפן. */
const AppUpdater = registerPlugin<AppUpdaterPlugin>('AppUpdater');

/** started: מסך ההתקנה נפתח. needsPermission: צריך לאשר התקנת עדכונים. ready: ההורדה הסתיימה כשהאפליקציה ברקע, וההתקנה תיפתח כשיחזרו אליה. */
export type ApplyResult = 'started' | 'needsPermission' | 'ready';

export async function installed(): Promise<{ kind: UpdateKind; version: string } | null> {
  try {
    if (typeof window !== 'undefined' && window.desktopUpdate) {
      return { kind: 'windows', version: await window.desktopUpdate.version() };
    }
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
      const { App } = await import('@capacitor/app');
      return { kind: 'android', version: (await App.getInfo()).version };
    }
  } catch {
    // בלי מידע על הגרסה המותקנת לא מציעים עדכון
  }
  return null;
}

/** בודק אם יצאה גרסה חדשה. כל כשל (בלי רשת, מגבלת GitHub) פשוט מחזיר null. */
export async function findUpdate(throwOnError = false): Promise<UpdateInfo | null> {
  const cur = await installed();
  if (!cur) return null;
  try {
    const res = await fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } });
    if (!res.ok) throw new Error('release-check-failed');
    const latest = latestRelease((await res.json()) as ReleaseInfo[], cur.kind);
    if (!latest || !isNewerVersion(latest.version, cur.version)) return null;
    if (latest.url !== installerUrl(cur.kind, latest.version)) throw new Error('unexpected-installer-url');
    return { kind: cur.kind, current: cur.version, ...latest };
  } catch (error) {
    if (throwOnError) throw error;
    return null;
  }
}

/**
 * Windows: התוכנה מורידה את ההתקנה, פותחת אותה ונסגרת.
 * אנדרואיד: האפליקציה מורידה את ה-APK בעצמה (בלי דפדפן) ופותחת את מסך ההתקנה של המערכת.
 * אם זו הפעם הראשונה, נפתח מסך הגדרות לאישור התקנת עדכונים ('needsPermission'), ואחרי האישור לוחצים שוב.
 * באפליקציה ישנה שאין בה את התוסף: נפתח קישור ההורדה בדפדפן.
 */
const PENDING_KEY = 'ff.update.pending';

/** עדכון שהמשתמש התחיל ועצר באמצע בגלל מסך ההרשאה (אנדרואיד לפעמים סוגר את האפליקציה כשמאשרים הרשאה). */
export function updatePending(): boolean {
  try {
    return localStorage.getItem(PENDING_KEY) === '1';
  } catch {
    return false;
  }
}
function setPending(on: boolean): void {
  try {
    if (on) localStorage.setItem(PENDING_KEY, '1');
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    // אחסון חסום: ממשיכים
  }
}

const READY_KEY = 'ff.update.ready';

/** הגרסה ש-APK שלה כבר הורד למכשיר וממתין להתקנה (או null). */
export function readyVersion(): string | null {
  try {
    return localStorage.getItem(READY_KEY);
  } catch {
    return null;
  }
}
export function setReadyVersion(version: string | null): void {
  try {
    if (version) localStorage.setItem(READY_KEY, version);
    else localStorage.removeItem(READY_KEY);
  } catch {
    // אחסון חסום: ממשיכים
  }
}

/** האם מותר לאפליקציה להתקין עדכונים. בגרסה ישנה בלי התוסף נניח שכן (ההתקנה עצמה תבקש). */
export async function canInstallUpdates(): Promise<boolean> {
  try {
    return (await AppUpdater.canInstall()).granted;
  } catch {
    return true;
  }
}

/**
 * Windows: התוכנה מורידה את ההתקנה, פותחת אותה ונסגרת.
 * אנדרואיד: קודם מוודאים הרשאת התקנה (בפעם הראשונה נפתח מסך אישור של המערכת, ואחרי האישור ההורדה וההתקנה
 * ממשיכות לבד, גם אם המערכת סגרה את האפליקציה בזמן האישור). רק אז מורידים את ה-APK ופותחים את מסך ההתקנה.
 * באפליקציה ישנה שאין בה את התוסף: נפתח קישור ההורדה בדפדפן.
 */
export async function applyUpdate(info: UpdateInfo, onProgress?: (percent: number) => void): Promise<ApplyResult> {
  if (info.url !== installerUrl(info.kind, info.version)) throw new Error('unexpected-installer-url');
  // מסך ההתקנה והגדרות המערכת מוציאים את האפליקציה לרקע: זה לא סיבה לנעול
  suppressLock(10 * 60_000);
  if (info.kind === 'windows') {
    if (!window.desktopUpdate) throw new Error('updater-unavailable');
    await window.desktopUpdate.install(info.url);
    return 'started';
  }
  if (!(await canInstallUpdates())) {
    setPending(true);
    await AppUpdater.requestInstallPermission().catch(() => undefined);
    return 'needsPermission';
  }
  setPending(false);
  let handle: { remove: () => Promise<void> } | null = null;
  try {
    if (onProgress) handle = await AppUpdater.addListener('progress', (e) => onProgress(e.percent));
    await AppUpdater.download({ url: info.url });
  } catch (error) {
    const message = String((error as { message?: string } | null)?.message ?? error);
    if (/not implemented|not available|UNIMPLEMENTED/i.test(message)) {
      window.location.href = info.url;
      return 'started';
    }
    throw error;
  } finally {
    await handle?.remove().catch(() => undefined);
  }
  setReadyVersion(info.version);
  // אנדרואיד לא מרשה לאפליקציה שברקע לפתוח את מסך ההתקנה (הוא פשוט לא מופיע, וההורדה "אובדת").
  // לכן אם המשתמש עזב בזמן ההורדה, לא מנסים לפתוח אותו עכשיו: ההורדה נשמרת, וההתקנה תוצע כשיחזור לאפליקציה.
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return 'ready';
  const result = await AppUpdater.install();
  return result.needsPermission ? 'needsPermission' : 'started';
}

/**
 * התקנת APK שכבר הורד (בלי להוריד שוב). אם הקובץ נעלם (המערכת ניקתה אותו), מורידים מחדש.
 * חייב לרוץ כשהאפליקציה בחזית.
 */
export async function installDownloaded(info: UpdateInfo, onProgress?: (percent: number) => void): Promise<ApplyResult> {
  suppressLock(10 * 60_000);
  if (!(await canInstallUpdates())) {
    setPending(true);
    await AppUpdater.requestInstallPermission().catch(() => undefined);
    return 'needsPermission';
  }
  setPending(false);
  try {
    const result = await AppUpdater.install();
    return result.needsPermission ? 'needsPermission' : 'started';
  } catch {
    setReadyVersion(null);
    return applyUpdate(info, onProgress);
  }
}
