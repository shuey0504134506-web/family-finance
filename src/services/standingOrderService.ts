import {readMode,queueCheque} from './cheques';
import {cheque} from "../domain/cheque";
import {
  collection,
  doc,
  deleteDoc,
  getDocs,
  query,
  runTransaction,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { onSnapshot } from '../firebase/cacheFirst';
import { db } from '../firebase/config';
import { dueDatesUpTo, firstDueDate, nextDueAfter, transactionFromOrder } from '../domain/standingOrder';
import { monthDateRange, yearMonthOfDate, type IsoDate } from '../domain/dates';
import type { Scope, StandingOrder, Transaction } from '../domain/types';
import { businessSpace } from "../domain/spaces";
import { transactionsCollection } from './transactionService';

const ordersCollection = (uid: string) => collection(db, 'users', uid, 'standingOrders');

/** כל הוראות הקבע של המשתמש (מעטות), לפי שם. */
export function subscribeStandingOrders(
  uid: string,
  onChange: (orders: StandingOrder[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    ordersCollection(uid),
    (snapshot) => {
      const orders = snapshot.docs.map((d) => ({ ...(d.data() as StandingOrder), id: d.id }));
      orders.sort((a, b) => a.name.localeCompare(b.name, 'he'));
      onChange(orders);
    },
    onError,
  );
}

export function saveStandingOrder(uid: string, order: StandingOrder, base?: StandingOrder): Promise<void> {
  const ref = doc(ordersCollection(uid), order.id);
  return runTransaction(db, async tx => {
    const current = (await tx.get(ref)).data() as StandingOrder | undefined;
    if (!base ? !!current : !current || current.updatedAt !== base.updatedAt || current.nextDue !== base.nextDue ||
        current.createdAt !== base.createdAt || yearMonthOfDate(current.nextDue) > yearMonthOfDate(order.nextDue))
      throw Error('stale order');
    tx.set(ref, order);
  });
}

/** מחיקת ההוראה. הפעולות שכבר נוצרו נשארות כפעולות רגילות (הקישור להוראה נשאר ריק). */
export function deleteStandingOrder(uid: string, id: string): Promise<void> {
  return deleteDoc(doc(ordersCollection(uid), id));
}

/** פעולות מאוחרות מחודש מסוים (לא כולל), לחיפוש פעולות דומות להוראה חדשה. */
export async function loadTransactionsAfter(uid: string, scope: Scope, date: IsoDate): Promise<Transaction[]> {
  const { end } = monthDateRange(yearMonthOfDate(date));
  const snapshot = await getDocs(query(transactionsCollection(uid, scope), where('date', '>', end)));
  return snapshot.docs.map((d) => ({ ...(d.data() as Transaction), id: d.id }));
}

/**
 * מקשר פעולות קיימות להוראה, ונותן לכולן את שם הוראת הקבע והקטגוריה שלה.
 * ההוראה נשמרת באותה קבוצה כדי שהחיבור יהיה עקבי גם אם נקטע באמצע.
 */
export function linkTransactionsToOrder(
  uid: string,
  scope: Scope,
  transactions: readonly Transaction[],
  order: StandingOrder,
  now: number,
): Promise<void> {
  return runTransaction(db, async tx => {
    const ref = doc(ordersCollection(uid), order.id);
    const current = (await tx.get(ref)).data() as StandingOrder | undefined;
    if (current && (current.createdAt !== order.createdAt || current.nextDue > order.nextDue ||
        current.updatedAt > order.updatedAt)) throw Error('stale order');
    const rows = await Promise.all(transactions.map(async original => {
      const row = doc(transactionsCollection(uid, scope), original.id);
      const live = (await tx.get(row)).data() as Transaction | undefined;
      if (!live || live.createdAt !== original.createdAt || live.updatedAt !== original.updatedAt ||
          (live.standingOrderId && live.standingOrderId !== order.id)) throw Error('stale suggestion');
      return {row, live};
    }));
    for (const {row, live} of rows) {
      tx.set(row, { ...live, counterparty: order.name, categoryId: order.categoryId,
        categoryName: order.categoryName, standingOrderId: order.id, updatedAt: now });
    }
    tx.set(ref, order);
  });
}

/** נבחרה סדרה קיימת: ההוראה ממשיכה מהחיוב שאחרי האחרונה בסדרה. */
export function orderContinuingAfter(order: StandingOrder, lastDate: IsoDate, today: IsoDate, now: number): StandingOrder {
  return { ...order, nextDue: firstDueDate(order.dayOfMonth, lastDate, today), updatedAt: now };
}

/**
 * יוצר את כל הפעולות שהגיע זמנן ומקדם את תאריך החיוב הבא, בכתיבה אחת.
 * One monthly ID per cycle. Always use the live order after a retry.
 */
export async function runDueOrders(uid: string, orders: readonly StandingOrder[], today: IsoDate, now: number): Promise<number> {
  const due = orders.filter(order => dueDatesUpTo(order, today).length > 0);
  const immediate = due.some(o => o.paymentMethod === 'check') && await readMode(uid) === 'immediate';
  const counts = await Promise.all(due.map(async original => {
    function post(notify: boolean) {
      return runTransaction(db, async batch => {
        const ref = doc(ordersCollection(uid), original.id);
        const order = (await batch.get(ref)).data() as StandingOrder | undefined;
        if (!order || order.createdAt !== original.createdAt || order.paymentMethod !== original.paymentMethod) return 0;
        const dates = dueDatesUpTo(order, today);
        if (!dates.length) return 0;
        const entries = await Promise.all(dates.map(async date => {
          const tx = transactionFromOrder(order, date, now);
          const ledger = transactionsCollection(uid, order.scope);
          const target = doc(ledger, tx.id);
          const legacy = 'so_' + order.id + '_' + date;
          const refs = [target, doc(ledger, legacy)];
          if (tx.paymentMethod === 'check') {
            for (const id of [tx.id, legacy]) refs.push(doc(db, 'users', uid, 'settings', 'cheque_' + id));
          }
          const saved = await Promise.all(refs.map(row => batch.get(row)));
          return saved.some(row => row.exists()) ? null : { target, tx, date };
        }));
        for (const entry of entries) {
          if (!entry) continue;
          const { target, tx, date } = entry;
          if (tx.paymentMethod === 'check') {
            queueCheque(batch, uid, cheque(order.scope, tx, date, immediate));
            continue;
          }
          batch.set(target, tx);
          if (!notify) continue;
          const space = order.scope === 'business' ? businessSpace(order.businessId ?? '').key : 'household';
          const amount = new Intl.NumberFormat('he', { style: 'currency', currency: tx.currency ?? 'ILS' }).format(tx.amountAgorot / 100);
          batch.set(doc(db, 'users', uid, 'notificationEvents', tx.id), {
            title: tx.type === 'income' ? 'נרשמה הכנסה אוטומטית' : 'נרשמה הוצאה אוטומטית',
            body: order.name + ' · ' + amount + ' · ' + date, date: now, to: `/${space}/edit/${tx.id}`,
          });
        }
        const nextDue = nextDueAfter(order.dayOfMonth, dates[dates.length - 1]);
        const active = !order.lastDueMonth || yearMonthOfDate(nextDue) <= order.lastDueMonth;
        batch.set(ref, { ...order, nextDue, active, updatedAt: Math.max(now, order.updatedAt + 1) });
        return entries.filter(Boolean).length;
      });
    }
    try { return await post(true); }
    catch (error) {
      if ((error as { code?: string }).code !== 'permission-denied') throw error;
      return post(false);
    }
  }));
  return counts.reduce((total, count) => total + count, 0);
}

export function subscribeOrderTransactions(
  uid: string,
  scope: Scope,
  orderId: string,
  onChange: (transactions: Transaction[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(transactionsCollection(uid, scope), where('standingOrderId', '==', orderId)),
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({ ...(d.data() as Transaction), id: d.id }));
      list.sort((a, b) => (a.date < b.date ? 1 : -1));
      onChange(list);
    },
    onError,
  );
}

/** הפעולות מתאריך מסוים והלאה, לזיהוי פעולות שחוזרות על עצמן. */
export function subscribeTransactionsSince(
  uid: string,
  scope: Scope,
  startDate: IsoDate,
  onChange: (transactions: Transaction[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(transactionsCollection(uid, scope), where('date', '>=', startDate)),
    (snapshot) => onChange(snapshot.docs.map((d) => ({ ...(d.data() as Transaction), id: d.id }))),
    onError,
  );
}
