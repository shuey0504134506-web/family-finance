import { collection, doc, getDocs, getDocsFromServer, setDoc, runTransaction } from 'firebase/firestore';
import { db } from '../firebase/config';
import type { RestorePlan } from '../domain/restore';
import { activeBackupAccount, requireOnline, appError, waitForBackupSync } from './accountChecks';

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
  ['categoryMerges', 'categoryMerges'],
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
  const result: RestorePlan = {
    ...plan,
    businesses: [],
    categories: [],
    debts: [],
    standingOrders: [],
    categoryMerges: [],
    budgets: [],
    tasks: [],
    shoppingItems: [],
    businessTransactions: [],
    householdTransactions: [],
    attachments: [],
    extraSettings: [],
  };
  let alreadyExisting = 0;
  for (const [key, name] of RESTORE_COLLECTIONS) {
    activeBackupAccount(uid);
    if (!plan[key].length) continue;
    const snapshot = await (local ? getDocs : getDocsFromServer)(collection(db, 'users', uid, name));
    if (!local && (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites))
      throw appError('app/backup-incomplete');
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
  const chunk = items.map((item) => ({ ref: doc(db, 'users', uid, name, item.id), item }));
  return runTransaction(db, async (transaction) => {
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
