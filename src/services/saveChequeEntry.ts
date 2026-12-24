import {doc, writeBatch} from 'firebase/firestore';
import {db} from '../firebase/config';
import {cheque, type ChequeMode} from '../domain/cheque';
import type {Scope, Transaction} from '../domain/types';
import {queueCheque} from './cheques';
import {saveTransaction} from './transactionService';

type Entry = {
  uid: string;
  scope: Scope;
  transaction: Transaction;
  trackedDate?: string;
  due?: string;
  mode?: ChequeMode;
  editing: boolean;
};

/** Convert a ledger row to or from a tracked cheque in one offline-capable batch. */
export function saveChequeEntry({uid, scope, transaction, trackedDate, due, mode, editing}: Entry) {
  if (!trackedDate && !due) return saveTransaction(uid, scope, transaction);
  const batch = writeBatch(db);
  const table = scope === 'business' ? 'businessTransactions' : 'householdTransactions';
  const row = doc(db, 'users', uid, table, transaction.id);
  if (trackedDate && transaction.paymentMethod !== 'check') {
    batch.delete(doc(db, 'users', uid, 'settings', 'cheque_' + transaction.id));
    batch.set(row, transaction);
  } else {
    const date = trackedDate ?? due;
    if (!date) throw Error('Missing cheque date');
    queueCheque(batch, uid, cheque(scope, transaction, date, !!trackedDate || mode === 'immediate'));
  }
  if (editing && !trackedDate && mode !== 'immediate') batch.delete(row);
  return batch.commit();
}
