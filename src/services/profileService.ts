import { PRIVACY_POLICY_VERSION, assertPrivacyAccepted } from '../domain/privacyPolicy';
import { DEFAULT_ANNUAL_MODE, isAnnualMode } from '../domain/annual';
import { DEFAULT_CURRENCY, isCurrencyCode } from '../domain/currency';
import { doc, writeBatch, type Unsubscribe } from 'firebase/firestore';
import { onSnapshot } from '../firebase/cacheFirst';
import { auth, db } from '../firebase/config';
import { isLocalAccount } from './localAccount';
import { ensureApprovalRequest } from './approvalService';
import { buildBusinessCategories, buildDefaultCategories } from '../data/defaultCategories';
import { DEFAULT_BUSINESS_ID } from '../domain/spaces';
import {
  DEFAULT_SETTINGS,
  type AccountMode,
  type UserProfile,
  type UserSettings,
} from '../domain/types';

export interface NewAccountInput {
  firstName: string;
  lastName: string;
  email: string;
  /** טלפון ליצירת קשר (חובה בהרשמה, חשבונות ישנים בלי). */
  phone?: string;
  businessName: string;
  accountMode: AccountMode;
  privacyAccepted: boolean;
  /** עסקים נוספים (מעבר לראשון), בשמות שהוזנו. */
  extraBusinessNames?: string[];
  /** שם משק הבית. ריק = "משק הבית של <שם> <משפחה>". */
  householdName?: string;
}

/**
 * יוצר את כל רשומות החשבון בכתיבה אחת אטומית (הכול או כלום):
 * פרופיל משתמש, הגדרות, פרופיל עסק, פרופיל משק בית וקטגוריות ברירת מחדל.
 * בטוחה להרצה חוזרת: המזהים קבועים, ולכן אין כפילויות.
 */
export async function createUserRecords(uid: string, input: NewAccountInput): Promise<void> {
  // בקשת האישור חייבת להיכתב לפני שאר הרשומות: כללי Firestore בודקים אותה בכל כתיבה
  assertPrivacyAccepted(input);
  await ensureApprovalRequest(uid);
  await writeUserRecords(uid, input, PRIVACY_POLICY_VERSION);
}

export function createLocalUserRecords(uid: string, input: NewAccountInput): Promise<void> {
  const user = auth.currentUser;
  if (!user || user.uid !== uid || !isLocalAccount(user)) return Promise.reject(new Error('auth/operation-not-supported'));
  return writeUserRecords(uid, input);
}

async function writeUserRecords(uid: string, input: NewAccountInput, policyVersion?: number): Promise<void> {
  const now = Date.now();
  const batch = writeBatch(db);
  const userRef = doc(db, 'users', uid);

  batch.set(userRef, {
    firstName: input.firstName.trim(),
    lastName: input.lastName.trim(),
    email: input.email.trim(),
    ...(input.phone?.trim() ? { phone: input.phone.trim() } : {}),
    businessName: input.businessName.trim(),
    accountMode: input.accountMode,
    ...(policyVersion === undefined ? {} : { privacyPolicyVersion: policyVersion }),
    createdAt: now,
    updatedAt: now,
  });
  // annualMode (ברירת מחדל: קלנדרי) לא נכתב למסמך: חסר = קלנדרי. כך יצירת חשבון לא נכשלת
  // אם כללי האבטחה בשרת עוד לא כוללים את השדה, וכל הכתיבה האטומית נדחית.
  const defaultSettings: Partial<UserSettings> = { ...DEFAULT_SETTINGS };
  delete defaultSettings.annualMode;
  batch.set(doc(db, 'users', uid, 'settings', 'firstRun'), {completed:false});
  batch.set(doc(db, 'users', uid, 'settings', 'main'), { ...defaultSettings, updatedAt: now });
  batch.set(doc(db, 'users', uid, 'businessProfile', 'main'), {
    name: input.businessName.trim(),
    createdAt: now,
    updatedAt: now,
  });
  batch.set(doc(db, 'users', uid, 'householdProfile', 'main'), {
    name: input.householdName?.trim() || `משק הבית של ${input.firstName.trim()} ${input.lastName.trim()}`,
    createdAt: now,
    updatedAt: now,
  });
  for (const category of buildDefaultCategories(now)) {
    batch.set(doc(db, 'users', uid, 'categories', category.id), category);
  }

  // העסק הראשון נשמר גם כרשומת עסק (מזהה main), ועסקים נוספים מקבלים מזהה קבוע לפי מיקומם,
  // כך שניסיון חוזר של הרשמה שנקטעה אינו יוצר עסקים כפולים.
  const businessNames = [input.businessName, ...(input.extraBusinessNames ?? [])]
    .map((name) => name.trim())
    .filter((name, index) => index === 0 || name.length > 0);
  businessNames.forEach((name, index) => {
    if (index === 0 && !name) return;
    const id = index === 0 ? DEFAULT_BUSINESS_ID : `b${index + 1}`;
    batch.set(doc(db, 'users', uid, 'businesses', id), {
      id,
      name,
      sortOrder: index,
      createdAt: now,
      updatedAt: now,
    });
    if (index > 0) {
      for (const category of buildBusinessCategories(now, id)) {
        batch.set(doc(db, 'users', uid, 'categories', category.id), category);
      }
    }
  });

  await batch.commit();
}

export type ProfileSnapshot =
  | { kind: 'found'; profile: UserProfile }
  /** המסמך לא קיים בשרת (אימות מול השרת, לא מול המטמון) */
  | { kind: 'missing' }
  /** לא ידוע: אין נתונים במטמון ואין חיבור לשרת. אסור להניח שהחשבון חסר. */
  | { kind: 'unknown' };

/**
 * מאזין לפרופיל המשתמש. מבדיל בין "אין מסמך" לבין "אין חיבור ואין מטמון",
 * כדי שמשתמש קיים בלי אינטרנט לא יקבל בטעות מסך "השלמת הגדרת חשבון".
 */
export function subscribeUserProfile(
  uid: string,
  onChange: (snapshot: ProfileSnapshot) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'users', uid),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.exists()) {
        onChange({ kind: 'found', profile: snapshot.data() as UserProfile });
      } else if (snapshot.metadata.fromCache) {
        onChange({ kind: 'unknown' });
      } else {
        onChange({ kind: 'missing' });
      }
    },
    onError,
  );
}

function normalizeSettings(settings: UserSettings): UserSettings {
  return {
    ...settings,
    currency: isCurrencyCode(settings.currency) ? settings.currency : DEFAULT_CURRENCY,
    annualMode: isAnnualMode(settings.annualMode) ? settings.annualMode : DEFAULT_ANNUAL_MODE,
  };
}

/** הגדרות המשתמש. אם עדיין אין מסמך, מחזיר את ברירות המחדל. */
export function subscribeSettings(
  uid: string,
  onChange: (settings: UserSettings) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'users', uid, 'settings', 'main'),
    (snapshot) => {
      onChange(
        snapshot.exists()
          ? normalizeSettings({ ...DEFAULT_SETTINGS, ...(snapshot.data() as Partial<UserSettings>) })
          : DEFAULT_SETTINGS,
      );
    },
    onError,
  );
}
