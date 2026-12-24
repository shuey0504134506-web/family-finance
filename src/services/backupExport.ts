import { collection, doc, getDoc, getDocFromServer, getDocs, getDocsFromServer } from 'firebase/firestore';
import { app, db } from '../firebase/config';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { BACKUP_COLLECTIONS, BACKUP_DIGEST_VERSION, digestBackupRows } from '../../functions/backup-digest.mjs';
import { buildBackup, type BackupFile, type ExportTransaction } from '../domain/export';
import type { Category, Transaction } from '../domain/types';
import { activeBackupAccount, waitForBackupSync, appError } from './accountChecks';

function isPermissionDenied(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: string }).code === 'permission-denied';
}

// ---------- יצוא וגיבוי ----------

export interface ExportResult {
  backup: BackupFile;
  transactions: ExportTransaction[];
}

/** Full backups require confirmed data. CSV may explicitly use local cached data. */
export async function exportAllData(
  uid: string,
  options: { withAttachments?: boolean; requireComplete?: boolean } = {},
): Promise<ExportResult> {
  const local = activeBackupAccount(uid);
  if (!local && options.requireComplete) await waitForBackupSync();
  const read = async <T>(name: string, optional = false): Promise<T[]> => {
    const ref = collection(db, 'users', uid, name);
    try {
      const snapshot = await (local || (!options.requireComplete && navigator.onLine === false)
        ? getDocs(ref)
        : getDocsFromServer(ref));
      if (!local && options.requireComplete && (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites))
        throw appError('app/backup-incomplete');
      return snapshot.docs.map((d) => ({ ...(d.data() as object), id: d.id }) as T);
    } catch (e) {
      if (!options.requireComplete && optional && isPermissionDenied(e)) return [];
      throw e;
    }
  };

  const collect = () => Promise.all([
    read<Transaction>('businessTransactions'),
    read<Transaction>('householdTransactions'),
    read<{ id: string; name?: string }>('businesses'),
    read<Category>('categories'),
    read<object>('budgets'),
    read<object>('tasks'),
    read<object>('shoppingItems'),
    read<{ id: string }>('settings').then((list) => list.filter((s) => s.id !== 'firstRun')),
    read<object>('debts'),
    read<object>('standingOrders', true),
    options.requireComplete ? read<object>('categoryMerges') : Promise.resolve([] as object[]),
    options.withAttachments ? read<object>('attachments') : Promise.resolve([] as object[]),
  ]);

  let snapshot = await collect();
  if (options.requireComplete) {
    // Each verification pass starts after all reads in the previous pass finished.
    for (let attempt = 0; ; attempt++) {
      activeBackupAccount(uid);
      if (!local) {
        // Backend-first rollout: an older server must fail closed, not claim
        // that two potentially mixed reads constitute a consistent snapshot.
        const signature = httpsCallable<{uid:string;withAttachments:boolean},{version:number;hashes:string[]}>(
          getFunctions(app, 'europe-west1'), 'backupSnapshotSignature', {timeout:180_000},
        );
        const {data} = await signature({uid,withAttachments:options.withAttachments === true});
        activeBackupAccount(uid);
        const hashes = await Promise.all(snapshot.map(digestBackupRows));
        if (data.version !== BACKUP_DIGEST_VERSION || data.hashes?.length !== BACKUP_COLLECTIONS.length)
          throw appError('app/backup-incomplete');
        if (hashes.every((hash,i)=>hash === data.hashes[i])) break;
        if (attempt >= 1) throw appError('app/backup-incomplete');
        snapshot = await collect();
        continue;
      }
      const next = await collect();
      const stable = next.every((rows, i) => rows.length === snapshot[i].length &&
        rows.every((row, j) => JSON.stringify(row) === JSON.stringify(snapshot[i][j])));
      snapshot = next;
      if (stable) break;
      if (attempt >= 1) throw appError('app/backup-incomplete');
    }
  }
  const [
    businessTx,
    householdTx,
    businesses,
    categories,
    budgets,
    tasks,
    shoppingItems,
    settingsDocs,
    debts,
    standingOrders,
    categoryMerges,
    attachments,
  ] = snapshot;

  const businessNames = new Map(businesses.map((b) => [b.id, (b as { name?: string }).name ?? '']));
  const legacyName = (await readLegacyBusinessName(uid)) ?? '';
  const nameOfBusiness = (t: Transaction) =>
    businessNames.get(t.businessId || 'main') || (t.businessId ? '' : legacyName);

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
    categoryMerges,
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
    const snapshot = await (navigator.onLine === false
      ? getDoc(doc(db, 'users', uid))
      : getDocFromServer(doc(db, 'users', uid)));
    const name = (snapshot.data() as { businessName?: unknown } | undefined)?.businessName;
    return typeof name === 'string' ? name : null;
  } catch {
    return null;
  }
}
