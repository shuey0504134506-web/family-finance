import { beginRecoverySession } from '../domain/recoverySession';
import {
  EmailAuthProvider,
  deleteUser,
  reauthenticateWithCredential,
  updatePassword,
  verifyBeforeUpdateEmail,
  type User,
} from 'firebase/auth';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import { deleteCloudAccount, auth, db, googleOnly, verifyGoogle } from '../firebase/config';
import { getLang } from '../i18n/lang';
import type { AccountMode, UserSettings } from '../domain/types';
import { prepareRecoveryPasswordChange } from './recoveryStore';
import { forgetDeviceUser } from './deviceUser';
import { isLocalAccount } from './localAccount';
import { appError, requireOnline } from './accountChecks';
export { type ExportResult, exportAllData } from './backupExport';
export { type NewDataPlan, planNewData, applyRestore } from './backupRestore';

async function reauthenticate(user: User, password: string): Promise<void> {
  if (!user.email && !isLocalAccount(user)) throw appError('auth/invalid-credential');
  if (googleOnly(user) && !password) return verifyGoogle(user.uid);
  if (!password) throw appError('auth/missing-password');
  await reauthenticateWithCredential(
    auth.currentUser ?? user,
    EmailAuthProvider.credential(user.email ?? '', password),
  );
}

/** אימות סיסמת החשבון מול השרת (לפתיחת נעילת האפליקציה). */
export async function verifyAccountPassword(user: User, password: string): Promise<void> {
  if (!isLocalAccount(user)) requireOnline();
  await reauthenticate(user, password);
}

// ---------- הגדרות ופרופיל ----------

export function saveSettings(uid: string, settings: Omit<UserSettings, 'updatedAt'>): Promise<void> {
  // ברירת המחדל (קלנדרי) לא נכתבת למסמך: חסר = קלנדרי. כך שמירת הגדרות רגילות לא תלויה בכך שהכללים החדשים כבר פורסמו.
  const { annualMode, currencyChangedAt, ...rest } = settings;
  return setDoc(doc(db, 'users', uid, 'settings', 'main'), {
    ...rest,
    ...(currencyChangedAt === undefined ? {} : { currencyChangedAt }),
    ...(annualMode === 'calendar' ? {} : { annualMode }),
    updatedAt: Date.now(),
  });
}

export interface ProfileChanges {
  firstName: string;
  lastName: string;
  businessName: string;
  accountMode: AccountMode;
  /** טלפון. ריק או חסר = לא משנים. */
  phone?: string;
}

export function saveProfile(uid: string, changes: ProfileChanges): Promise<void> {
  return updateDoc(doc(db, 'users', uid), {
    firstName: changes.firstName.trim(),
    lastName: changes.lastName.trim(),
    businessName: changes.businessName.trim(),
    accountMode: changes.accountMode,
    ...(changes.phone?.trim() ? { phone: changes.phone.trim() } : {}),
    updatedAt: Date.now(),
  });
}

/** מסנכרן את כתובת המייל בפרופיל לכתובת ב-Authentication (אחרי שינוי מייל מאומת). */
export function syncProfileEmail(uid: string, email: string): Promise<void> {
  return updateDoc(doc(db, 'users', uid), { email, updatedAt: Date.now() });
}

// ---------- אבטחה ----------

export async function changePassword(user: User, currentPassword: string, newPassword: string): Promise<boolean> {
  const local = isLocalAccount(user);
  if (!local) requireOnline();
  if (auth.currentUser?.uid !== user.uid) throw appError('auth/invalid-credential');
  await reauthenticate(user, currentPassword);
  // Older recovery records may be inaccessible to this client. Account
  // security changes remain available, with a backup warning in the form.
  const persist =
    currentPassword === newPassword
      ? undefined
      : await prepareRecoveryPasswordChange(user.uid, currentPassword, newPassword, local).catch(() => null);
  const activeUser = auth.currentUser;
  if (activeUser?.uid !== user.uid) throw appError('auth/invalid-credential');
  await updatePassword(activeUser, newPassword);
  if (auth.currentUser?.uid !== user.uid) return false;
  beginRecoverySession(user.uid, newPassword);
  return persist === undefined || (persist !== null && (await persist()));
}

/**
 * שינוי מייל: נשלח קישור אימות לכתובת החדשה. הכתובת מתחלפת רק אחרי שהמשתמש לוחץ עליו,
 * ולכן טעות הקלדה אינה נועלת אותו מחוץ לחשבון.
 */
export async function requestEmailChange(user: User, currentPassword: string, newEmail: string): Promise<void> {
  requireOnline();
  if (auth.currentUser?.uid !== user.uid) throw appError('auth/user-mismatch');
  await reauthenticate(user, currentPassword);
  if (auth.currentUser?.uid !== user.uid) throw appError('auth/user-mismatch');
  auth.languageCode = getLang();
  await verifyBeforeUpdateEmail(auth.currentUser, newEmail.trim());
}

// ---------- מחיקת חשבון ----------

export async function deleteAccountAndData(user: User, password: string): Promise<void> {
  if (isLocalAccount(user)) {
    await reauthenticate(user, password);
    // The local facade removes the encrypted account, including every collection.
    await deleteUser(user);
    forgetDeviceUser();
    return;
  }
  requireOnline();
  await reauthenticate(user, password);

  if (auth.currentUser?.uid !== user.uid) throw appError('auth/user-mismatch');
  await deleteCloudAccount(user);
  forgetDeviceUser();
}
