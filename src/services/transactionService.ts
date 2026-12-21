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
import { monthDateRange, yearMonthOfDate, type YearMonth } from '../domain/dates';
import type { Scope, Transaction, TransactionRecord } from '../domain/types';

interface SharedEntry {
  listeners: Set<{ onChange: (records: TransactionRecord[]) => void; onError: (error: Error) => void }>;
  last: TransactionRecord[] | null;
  stop: Unsubscribe;
  timer: ReturnType<typeof setTimeout> | null;
}

const sharedSubscriptions = new Map<string, SharedEntry>();

/** Reuse an already-listening, account-scoped snapshot on the first render.
 * null means no snapshot received; [] is a valid empty snapshot. */
export function peekTransactionSnapshot(uid: string, scope: Scope, mode: 'month' | 'upTo', yearMonth: YearMonth): TransactionRecord[] | null {
  return sharedSubscriptions.get(`${uid}|${scope}|${mode}|${yearMonth}`)?.last ?? null;
}

/** כמה זמן ההאזנה נשארת פתוחה אחרי שהמסך האחרון שהשתמש בה נסגר (מעבר בין מסכים לא קורא שוב מהמטמון). */
const SHARE_GRACE_MS = 60_000;

/**
 * האזנה משותפת: מסכים שונים (בית, סיכומים, חיפוש) שמבקשים את אותם נתונים מקבלים את אותה האזנה,
 * ומסך שנפתח שוב אחרי רגע מקבל את הנתונים האחרונים מיד, בלי לקרוא ולפענח שוב את כל ההיסטוריה.
 * הנתונים עצמם זהים לגמרי לאלה של האזנה נפרדת.
 */
function shareSubscription(
  key: string,
  start: (onChange: (records: TransactionRecord[]) => void, onError: (error: Error) => void) => Unsubscribe,
  onChange: (records: TransactionRecord[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  const listener = { onChange, onError };
  let entry = sharedSubscriptions.get(key);
  if (entry) {
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = null;
    entry.listeners.add(listener);
    if (entry.last) onChange(entry.last);
  } else {
    const created: SharedEntry = { listeners: new Set([listener]), last: null, stop: () => undefined, timer: null };
    entry = created;
    sharedSubscriptions.set(key, created);
    created.stop = start(
      (records) => {
        created.last = records;
        for (const l of [...created.listeners]) l.onChange(records);
      },
      (error) => {
        // שגיאה סוגרת את ההאזנה המשותפת, וההאזנה הבאה תיפתח מחדש
        if (sharedSubscriptions.get(key) === created) sharedSubscriptions.delete(key);
        created.stop();
        for (const l of [...created.listeners]) l.onError(error);
      },
    );
  }
  const current = entry;
  return () => {
    current.listeners.delete(listener);
    if (current.listeners.size > 0 || current.timer) return;
    current.timer = setTimeout(() => {
      if (current.listeners.size === 0) {
        if (sharedSubscriptions.get(key) === current) sharedSubscriptions.delete(key);
        current.stop();
      }
    }, SHARE_GRACE_MS);
  };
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
  return shareSubscription(
    `${uid}|${scope}|month|${yearMonth}`,
    (change, fail) => startMonthSubscription(uid, scope, yearMonth, change, fail),
    onChange,
    onError,
  );
}

function startMonthSubscription(
  uid: string,
  scope: Scope,
  yearMonth: YearMonth,
  onChange: (records: TransactionRecord[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  const { start, end } = monthDateRange(yearMonth);
  const q = query(
    transactionsCollection(uid, scope),
    where('date', '>=', start),
    where('date', '<=', end),
    orderBy('date', 'desc'),
  );

  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) => {
      const records = snapshot.docs.map((document) => ({
        ...(document.data() as Transaction),
        id: document.id,
        pendingSync: document.metadata.hasPendingWrites,
        serverConfirmed: !document.metadata.fromCache && !document.metadata.hasPendingWrites,
      }));
      // באותו תאריך: החדשה שנוספה אחרונה מופיעה ראשונה.
      records.sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : 0));
      onChange(records);
    },
    onError,
  );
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
  return shareSubscription(
    `${uid}|${scope}|upTo|${yearMonth}`,
    (change, fail) => startUpToSubscription(uid, scope, yearMonth, change, fail),
    onChange,
    onError,
  );
}

function startUpToSubscription(
  uid: string,
  scope: Scope,
  yearMonth: YearMonth,
  onChange: (records: TransactionRecord[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  const { end } = monthDateRange(yearMonth);
  const q = query(transactionsCollection(uid, scope), where('date', '<=', end), orderBy('date', 'desc'));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) =>
      onChange(
        snapshot.docs.map((document) => ({
          ...(document.data() as Transaction),
          id: document.id,
          pendingSync: document.metadata.hasPendingWrites,
          serverConfirmed: !document.metadata.fromCache && !document.metadata.hasPendingWrites,
        })),
      ),
    onError,
  );
}

/** החודש של הפעולה המוקדמת ביותר בתחום, או null אם אין פעולות. נדרש לחישוב "12 חודשים מתחילת התיעוד". */
export async function getFirstTransactionMonth(uid: string, scope: Scope): Promise<YearMonth | null> {
  const snapshot = await getDocs(query(transactionsCollection(uid, scope), orderBy('date', 'asc'), limit(1)));
  const first = snapshot.docs[0]?.data() as Transaction | undefined;
  return first ? yearMonthOfDate(first.date) : null;
}
