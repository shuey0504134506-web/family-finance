import { beginRecoverySession, clearRecoverySession } from '../domain/recoverySession';
import { clearPrivateSession, isSharedDevice } from './devicePrivacy';
import { waitForPendingWrites } from 'firebase/firestore';
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { auth, db } from '../firebase/config';
import { getLang } from '../i18n/lang';
import { assertRequiredProfile } from '../features/auth/validation';
import { assertPrivacyAccepted } from '../domain/privacyPolicy';
import { createUserRecords, type NewAccountInput } from './profileService';

/**
 * הסיסמאות מנוהלות כולן על ידי Firebase Authentication.
 * האפליקציה לא שומרת סיסמאות בשום מקום, ולא ב-Firestore. לצורך נעילת האפליקציה נשמר במכשיר בלבד
 * גיבוב מלוח (PBKDF2) של הסיסמה, ולא הסיסמה עצמה (ראו appLockStorage).
 */

export async function registerAccount(input: NewAccountInput, password: string): Promise<string> {
  assertPrivacyAccepted(input);
  assertRequiredProfile(input);
  const credential = await createUserWithEmailAndPassword(auth, input.email.trim(), password);
  const uid = credential.user.uid;
  try {
    await updateProfile(credential.user, {
      displayName: `${input.firstName.trim()} ${input.lastName.trim()}`,
    });
  } catch {
    // שם התצוגה אינו קריטי. הנתונים האמיתיים נשמרים ב-Firestore.
  }
  await createUserRecords(uid, input);
  beginRecoverySession(uid, password);
  return uid;
}

export async function loginWithEmail(email: string, password: string): Promise<string> {
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  beginRecoverySession(credential.user.uid, password);
  return credential.user.uid;
}

async function awaitSharedDevicePendingWrites(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      waitForPendingWrites(db),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(Object.assign(new Error('Pending writes'), { code: 'app/backup-incomplete' }));
        }, 8_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function logout(): Promise<void> {
  if (isSharedDevice()) await awaitSharedDevicePendingWrites();
  clearRecoverySession();
  await signOut(auth);
  clearPrivateSession();
}

export async function requestPasswordReset(email: string): Promise<void> {
  auth.languageCode = getLang();
  await sendPasswordResetEmail(auth, email.trim());
}
