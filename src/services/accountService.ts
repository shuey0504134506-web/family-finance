import { awaitPendingWritesDeadline } from './pendingWritesDeadline';
import { beginRecoverySession } from '../domain/recoverySession';
import {
  EmailAuthProvider,
  deleteUser,
  reauthenticateWithCredential,
  updatePassword,
  verifyBeforeUpdateEmail,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  setDoc,
  runTransaction,
  waitForPendingWrites,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, googleOnly, verifyGoogle } from '../firebase/config';
import { getLang } from '../i18n/lang';
import { buildBackup, type BackupFile, type ExportTransaction } from '../domain/export';
import type { RestorePlan } from '../domain/restore';
import type { AccountMode, Category, Transaction, UserSettings } from '../domain/types';
import { prepareRecoveryPasswordChange } from './recoveryStore';
import { forgetDeviceUser } from './deviceUser';
import { isLocalAccount } from './localAccount';

/** שגיאה עם קוד, כדי ש-describeError יציג הודעה בעברית. */
function appError(code: string): Error {
  return Object.assign(new Error(code), { code });
}

function requireOnline(): void {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw appError('app/offline');
}

async function reauthenticate(user: User, password: string): Promise<void> {
  if (!user.email && !isLocalAccount(user)) throw appError('auth/invalid-credential');
  if(googleOnly(user)&&!password)return verifyGoogle(user.uid);
  if (!password) throw appError('auth/missing-password');
  await reauthenticateWithCredential(auth.currentUser ?? user, EmailAuthProvider.credential(user.email ?? '', password));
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
  const persist = currentPassword === newPassword ? undefined
    : await prepareRecoveryPasswordChange(user.uid, currentPassword, newPassword, local).catch(() => null);
  const activeUser = auth.currentUser;
  if (activeUser?.uid !== user.uid) throw appError('auth/invalid-credential');
  await updatePassword(activeUser, newPassword);
  if (auth.currentUser?.uid !== user.uid) return false;
  beginRecoverySession(user.uid, newPassword);
  return persist === undefined || (persist !== null && await persist());
}

/**
 * שינוי מייל: נשלח קישור אימות לכתובת החדשה. הכתובת מתחלפת רק אחרי שהמשתמש לוחץ עליו,
 * ולכן טעות הקלדה אינה נועלת אותו מחוץ לחשבון.
 */
export async function requestEmailChange(user: User, currentPassword: string, newEmail: string): Promise<void> {
  requireOnline();
  await reauthenticate(user, currentPassword);
  auth.languageCode = getLang();
  await verifyBeforeUpdateEmail(auth.currentUser ?? user, newEmail.trim());
}

function isPermissionDenied(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: string }).code === 'permission-denied';
}

// ---------- יצוא וגיבוי ----------

export interface ExportResult {
  backup: BackupFile;
  transactions: ExportTransaction[];
}

/** Full backups require confirmed data. CSV may explicitly use local cached data. */
export async function exportAllData(uid: string, options: { withAttachments?: boolean; requireComplete?: boolean } = {}): Promise<ExportResult> {
  const local = activeBackupAccount(uid);
  if (!local && options.requireComplete) await waitForBackupSync();
  const read = async <T>(name: string, optional = false): Promise<T[]> => {
    const ref = collection(db, 'users', uid, name);
    try {
      const snapshot = await (local || (!options.requireComplete && navigator.onLine === false) ? getDocs(ref) : getDocsFromServer(ref));
      if (!local && options.requireComplete && (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites)) throw appError('app/backup-incomplete');
      return snapshot.docs.map((d) => ({ ...(d.data() as object), id: d.id }) as T);
    } catch (e) {
      if (!options.requireComplete && optional && isPermissionDenied(e)) return [];
      throw e;
    }
  };

  const [businessTx, householdTx, businesses, categories, budgets, tasks, shoppingItems, settingsDocs, debts, standingOrders, attachments] = await Promise.all([
    read<Transaction>('businessTransactions'),
    read<Transaction>('householdTransactions'),
    read<{ id: string; name?: string }>('businesses'),
    read<Category>('categories'),
    read<object>('budgets'),
    read<object>('tasks'),
    read<object>('shoppingItems'),
    read<{id:string}>('settings').then(list=>list.filter(s=>s.id!=='firstRun')),
    read<object>('debts'),
    read<object>('standingOrders', true),
    // תמונות מצורפות כבדות, ולכן נכללות רק כשמבקשים (כולל בגיבוי אוטומטי)
    options.withAttachments ? read<object>('attachments') : Promise.resolve([] as object[]),
  ]);

  const businessNames = new Map(businesses.map((b) => [b.id, (b as { name?: string }).name ?? '']));
  const legacyName = (await readLegacyBusinessName(uid)) ?? '';
  const nameOfBusiness = (t: Transaction) => businessNames.get(t.businessId || 'main') || (t.businessId ? '' : legacyName);

  const transactions: ExportTransaction[] = [
    ...businessTx.map((t) => ({ ...t, scope: 'business' as const, businessName: nameOfBusiness(t) })),
    ...householdTx.map((t) => ({ ...t, scope: 'household' as const })),
  ];

  const backup = buildBackup({
    uid,
    settings: settingsDocs,
    businesses,
    categories,
    budgets,
    debts,
    standingOrders,
    tasks,
    shoppingItems,
    ...(options.withAttachments ? { attachments } : {}),
    businessTransactions: businessTx,
    householdTransactions: householdTx,
  });
  activeBackupAccount(uid);
  return { backup, transactions };
}

/** שם העסק הראשון מהפרופיל, לנתונים ישנים שאין להם רשומת עסק. */
async function readLegacyBusinessName(uid: string): Promise<string | null> {
  try {
    const snapshot = await (navigator.onLine === false ? getDoc(doc(db, 'users', uid)) : getDocFromServer(doc(db, 'users', uid)));
    const name = (snapshot.data() as { businessName?: unknown } | undefined)?.businessName;
    return typeof name === 'string' ? name : null;
  } catch {
    return null;
  }
}

function activeBackupAccount(uid: string): boolean {
  const user = auth.currentUser;
  if (!user || user.uid !== uid) throw appError('auth/user-mismatch');
  return isLocalAccount(user);
}

async function waitForBackupSync(): Promise<void> {
  requireOnline();
  await awaitPendingWritesDeadline(
    () => waitForPendingWrites(db),
    () => appError('app/backup-incomplete'),
  );
}

const BATCH_SIZE = 400;

// ---------- שחזור מקובץ גיבוי ----------

const RESTORE_COLLECTIONS = [
  ['businesses', 'businesses'],
  ['categories', 'categories'],
  ['debts', 'debts'],
  ['standingOrders', 'standingOrders'],
  ['budgets', 'budgets'],
  ['tasks', 'tasks'],
  ['shoppingItems', 'shoppingItems'],
  ['businessTransactions', 'businessTransactions'],
  ['householdTransactions', 'householdTransactions'],
  ['attachments', 'attachments'],
  ['extraSettings', 'settings'],
] as const;

export interface NewDataPlan {
  plan: RestorePlan;
  /** מסמכים מהקובץ שכבר קיימים בחשבון. הם אינם נדרסים. */
  alreadyExisting: number;
}

/**
 * משאיר מהקובץ רק מה שעדיין אינו קיים בחשבון. שחזור לעולם לא דורס ולא מוחק נתונים קיימים,
 * ולכן אפשר להריץ אותו שוב בבטחה. דורש חיבור, כי הבדיקה נעשית מול השרת.
 */
export async function planNewData(uid: string, plan: RestorePlan): Promise<NewDataPlan> {
  const local = activeBackupAccount(uid);
  if (!local) requireOnline();
  const result: RestorePlan = { ...plan, businesses: [], categories: [], debts: [], standingOrders: [], budgets: [], tasks: [], shoppingItems: [], businessTransactions: [], householdTransactions: [], attachments: [], extraSettings: [] };
  let alreadyExisting = 0;
  for (const [key, name] of RESTORE_COLLECTIONS) {
    activeBackupAccount(uid);
    if (!plan[key].length) continue;
    const snapshot = await (local ? getDocs : getDocsFromServer)(collection(db, 'users', uid, name));
    if (!local && (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites)) throw appError('app/backup-incomplete');
    const existing = new Set(snapshot.docs.map((d) => d.id));
    for (const item of plan[key]) {
      if (existing.has(item.id)) alreadyExisting += 1;
      else result[key].push(item);
    }
  }
  return { plan: result, alreadyExisting };
}

type RestoreItem = RestorePlan['householdTransactions'][number];

/** Restore only absent records, rechecking identity after the read phase. */
function restoreMissingChunk(uid: string, name: string, items: readonly RestoreItem[]): Promise<number> {
  const chunk = items.map(item => ({ ref: doc(db, 'users', uid, name, item.id), item }));
  return runTransaction(db, async transaction => {
    activeBackupAccount(uid);
    const snapshots = await Promise.all(chunk.map(({ ref }) => transaction.get(ref)));
    activeBackupAccount(uid);
    const missing = chunk.filter((_, index) => !snapshots[index].exists());
    for (const { ref, item } of missing) transaction.set(ref, item.data);
    return missing.length;
  });
}

export async function applyRestore(uid: string, plan: RestorePlan, replaceSettings: boolean): Promise<number> {
  if (!activeBackupAccount(uid)) await waitForBackupSync();
  let added = 0;
  for (const [key, name] of RESTORE_COLLECTIONS) {
    const items = plan[key];
    const chunkSize = name === 'attachments' || name === 'settings' ? 5 : 25;
    for (let i = 0; i < items.length; i += chunkSize) {
      added += await restoreMissingChunk(uid, name, items.slice(i, i + chunkSize));
    }
  }
  activeBackupAccount(uid);
  if (replaceSettings && plan.settings) {
    await setDoc(doc(db, 'users', uid, 'settings', 'main'), { ...plan.settings, updatedAt: Date.now() });
  }
  return added;
}

// ---------- מחיקת חשבון ----------

const USER_COLLECTIONS = [
  'businessTransactions',
  'householdTransactions',
  'businesses',
  'categories',
  'debts',
  'standingOrders',
  'attachments',
  'budgets',
  'tasks',
  'shoppingItems',
  'settings',
  'backupSecrets',
  'businessProfile',
  'householdProfile',
] as const;


/** Delete the existing client-managed collections in their current order. */
async function removeCloudAccountCollections(uid: string): Promise<void> {
  for (const name of USER_COLLECTIONS) {
    let snapshot;
    try {
      snapshot = await getDocsFromServer(collection(db, 'users', uid, name));
    } catch (e) {
      // אוסף שכללי השרת עוד לא מכירים (הוראות קבע) אינו חוסם את מחיקת החשבון.
      if (name === 'standingOrders' && isPermissionDenied(e)) continue;
      throw e;
    }
    for (let i = 0; i < snapshot.docs.length; i += BATCH_SIZE) {
      const batch = writeBatch(db);
      snapshot.docs.slice(i, i + BATCH_SIZE).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  }
}

/** Reauthenticate, finish the configured data cleanup, then remove the login. */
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

  const uid = user.uid;
  await removeCloudAccountCollections(uid);
  await deleteDoc(doc(db, 'users', uid));
  if (auth.currentUser?.uid !== uid) throw appError('auth/user-mismatch');
  await deleteUser(auth.currentUser);
  forgetDeviceUser();
}
