import {
  collection,
  writeBatch,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { onSnapshot } from '../firebase/cacheFirst';
import { db } from '../firebase/config';
import { deleteAttachments } from './attachmentService';
import { createSharedSnapshot } from './sharedSnapshot';
import { monthDateRange, yearMonthOfDate, type YearMonth } from '../domain/dates';
import type { Scope, Transaction, TransactionRecord } from '../domain/types';

type TransactionSnapshotMode = 'month' | 'upTo';

// Keep the upstream listener warm on brief navigation between screens.
const transactionSnapshots = createSharedSnapshot<TransactionRecord[]>(60_000);
const snapshotKey = (uid: string, scope: Scope, mode: TransactionSnapshotMode, yearMonth: YearMonth) =>
  JSON.stringify([uid, scope, mode, yearMonth]);

/** null means no snapshot received; [] is a valid empty snapshot. */
export function peekTransactionSnapshot(uid: string, scope: Scope, mode: TransactionSnapshotMode, yearMonth: YearMonth): TransactionRecord[] | null {
  return transactionSnapshots.peek(snapshotKey(uid, scope, mode, yearMonth));
}

function subscribeSnapshot(
  uid: string,
  scope: Scope,
  mode: TransactionSnapshotMode,
  yearMonth: YearMonth,
  onChange: (records: TransactionRecord[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  const start = (change: typeof onChange, fail: typeof onError) => {
    const { start, end } = monthDateRange(yearMonth);
    const source = transactionsCollection(uid, scope);
    const q = mode === 'month'
      ? query(source, where('date', '>=', start), where('date', '<=', end), orderBy('date', 'desc'))
      : query(source, where('date', '<=', end), orderBy('date', 'desc'));

    // Metadata transitions matter: pending writes can become server-confirmed without data changing.
    return onSnapshot(q, { includeMetadataChanges: true }, (snapshot) => {
      const records = snapshot.docs.map((document) => ({
        ...(document.data() as Transaction),
        id: document.id,
        pendingSync: document.metadata.hasPendingWrites,
        serverConfirmed: !document.metadata.fromCache && !document.metadata.hasPendingWrites,
      }));
      // Match the prior consumer contract: only the single-month feed breaks same-date ties.
      if (mode === 'month') records.sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : 0));
      change(records);
    }, fail);
  };

  return transactionSnapshots.subscribe(snapshotKey(uid, scope, mode, yearMonth), start, onChange, onError);
}

/** שם האוסף לפי תחום. עסק ומשק בית נשמרים באוספים נפרדים לגמרי. */
export function transactionsCollectionName(scope: Scope): string {
  return scope === 'business' ? 'businessTransactions' : 'householdTransactions';
}

export function transactionsCollection(uid: string, scope: Scope) {
  return collection(db, 'users', uid, transactionsCollectionName(scope));
}

/**
 * מאזין בזמן אמת לפעולות של חודש אחד, מהחדשה לישנה.
 *
 * השאילתה היא טווח על שדה אחד (date), ולכן לא נדרש אינדקס מורכב, והיא טוענת
 * רק את החודש המבוקש ולא את כל ההיסטוריה.
 *
 * includeMetadataChanges נדרש כדי לקבל גם את המעבר "ממתין לסנכרון" -> "סונכרן".
 */
export function subscribeMonthTransactions(
  uid: string,
  scope: Scope,
  yearMonth: YearMonth,
  onChange: (records: TransactionRecord[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return subscribeSnapshot(uid, scope, 'month', yearMonth, onChange, onError);
}

/**
 * שומר פעולה (חדשה או קיימת) תחת מזהה קבוע. כתיבה חוזרת לאותו מזהה אינה יוצרת כפילות.
 *
 * ההבטחה מתממשת רק כשהשרת מאשר. בלי אינטרנט הפעולה נשמרת במכשיר ומסונכרנת מאוחר יותר,
 * ולכן הקוד הקורא אינו ממתין לתוצאה כדי להמשיך, אלא מדווח על כישלון אם הוא מגיע.
 */
export function saveTransaction(uid: string, scope: Scope, transaction: Transaction): Promise<void> {
  return setDoc(doc(transactionsCollection(uid, scope), transaction.id), transaction);
}

export function deleteTransaction(uid: string, scope: Scope, id: string, check=false): Promise<void> {
  // התמונות המצורפות נמחקות יחד עם הפעולה. כישלון בהן לא מונע את מחיקת הפעולה.
  deleteAttachments(uid, id).catch(() => undefined);
  const batch=writeBatch(db);
  batch.delete(doc(transactionsCollection(uid, scope),id));
  if(check)batch.delete(doc(db,'users',uid,'settings','cheque_'+id));
  return batch.commit();
}

/** פעולה בודדת לעריכה. עובד גם בלי חיבור, מתוך המטמון המקומי. */
export async function getTransaction(
  uid: string,
  scope: Scope,
  id: string,
): Promise<Transaction | null> {
  const snapshot = await getDoc(doc(transactionsCollection(uid, scope), id));
  return snapshot.exists() ? { ...(snapshot.data() as Transaction), id: snapshot.id } : null;
}

/**
 * כל הפעולות מתחילת הנתונים ועד סוף חודש מסוים. נדרש לחישובים מצטברים (מעשרות).
 * שאילתת טווח על שדה אחד, ולכן לא נדרש אינדקס.
 */
export function subscribeTransactionsUpTo(
  uid: string,
  scope: Scope,
  yearMonth: YearMonth,
  onChange: (records: TransactionRecord[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return subscribeSnapshot(uid, scope, 'upTo', yearMonth, onChange, onError);
}

/** החודש של הפעולה המוקדמת ביותר בתחום, או null אם אין פעולות. נדרש לחישוב "12 חודשים מתחילת התיעוד". */
export async function getFirstTransactionMonth(uid: string, scope: Scope): Promise<YearMonth | null> {
  const snapshot = await getDocs(query(transactionsCollection(uid, scope), orderBy('date', 'asc'), limit(1)));
  const first = snapshot.docs[0]?.data() as Transaction | undefined;
  return first ? yearMonthOfDate(first.date) : null;
}
