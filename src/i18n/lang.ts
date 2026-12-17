/** שפת הממשק. נשמרת במכשיר בלבד (כמו הגדרות תצוגה), ומוחלת על המסמך. */
export type Lang = 'he' | 'en';

const STORAGE_KEY = 'ff.lang.v1';
const DOCUMENT_LOCALE = {
  he: { dir: 'rtl', title: 'ניהול כספים', manifest: 'manifest.webmanifest' },
  en: { dir: 'ltr', title: 'Family Finance', manifest: 'manifest.en.webmanifest' },
} as const;

function storedLang(): Lang | null {
  const value = localStorage.getItem(STORAGE_KEY);
  return value === 'he' || value === 'en' ? value : null;
}

function readStored(): Lang {
  try {
    const stored = storedLang();
    if (stored) return stored;
  } catch {
    // Safari private browsing and restricted storage must still use device language.
  }
  return typeof window === 'undefined' ? 'he' : deviceLang();
}

let current: Lang = readStored();
const listeners = new Set<() => void>();

export function subscribeLang(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getLang(): Lang {
  return current;
}

export function isEnglish(): boolean {
  return current === 'en';
}

/** מחילה שפה על המסמך: lang, כיוון הטקסט וכותרת. */
export function applyDocumentLang(lang: Lang = current): void {
  if (typeof document === 'undefined') return;
  const locale = DOCUMENT_LOCALE[lang];
  document.documentElement.lang = lang;
  document.documentElement.dir = locale.dir;
  document.title = locale.title;
  const manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (manifest) manifest.href = `${import.meta.env.BASE_URL}${locale.manifest}`;
}

/** מחליפה שפה, שומרת במכשיר ומעדכנת את ממשק המשתמש בלי לטעון את המסמך מחדש. */
export function changeLang(lang: Lang): void {
  if (lang === current) return;
  current = lang;
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // ללא אחסון: השפה תחול עד הרענון הבא בלבד.
  }
  applyDocumentLang(lang);
  listeners.forEach((listener) => listener());
}

/** האם המשתמש בחר שפה (או שהזיהוי האוטומטי כבר הוחל) במכשיר הזה. */
export function hasStoredLang(): boolean {
  try {
    return storedLang() !== null;
  } catch {
    return true;
  }
}

/** שפת המכשיר: עברית רק אם שפת הדפדפן/המכשיר עברית. אחרת אנגלית. */
export function deviceLang(languages: readonly string[] = typeof navigator !== 'undefined' ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : []): Lang {
  const first = (languages[0] ?? '').toLowerCase();
  return first.startsWith('he') || first.startsWith('iw') || first === '' ? 'he' : 'en';
}

/**
 * פעם אחת, במסכי הכניסה והרישום של מכשיר שבו עוד לא נבחרה שפה: אם המכשיר לא בעברית, האפליקציה נפתחת
 * באנגלית (ואפשר לעבור לעברית בלחיצה). ההחלטה נשמרת, כך שלא נחזור על הזיהוי.
 */
export function autoDetectLang(): void {
  if (hasStoredLang()) return;
  const detected = deviceLang();
  changeLang(detected);
  try {
    localStorage.setItem(STORAGE_KEY, detected);
  } catch {
    // ללא אחסון: נבדוק שוב בפעם הבאה
  }
}

/** לבדיקות בלבד. */
export function setLangForTest(lang: Lang): void {
  current = lang;
}
