import { doc, writeBatch } from 'firebase/firestore';
import { db, auth } from '../firebase/config';
import { cheque, type ChequeMode } from '../domain/cheque';
import { todayIso } from '../domain/dates';
import type { Category } from '../domain/types';
import type { Space } from '../domain/spaces';
import { buildActionWrite, type Row } from '../domain/aiActionRows';
import { transactionsCollection } from './transactionService';
import { queueCheque } from './cheques';

export async function saveActionRows(
  uid: string,
  space: Space,
  rows: readonly Row[],
  available: readonly Category[],
  dates: Record<string, string>,
  mode: ChequeMode | undefined,
): Promise<Row | undefined> {
  if (auth.currentUser?.uid !== uid) throw Error('Account changed');
  const now = Date.now();
  const batch = writeBatch(db);
  for (const row of rows) {
    const write = buildActionWrite(row, space, available, now, todayIso());
    if (write.collection === 'transactions' && write.value.paymentMethod === 'check') {
      if (!dates[row.id]) return row;
      if (!mode) throw Error();
      queueCheque(batch, uid, cheque(space.scope, write.value, dates[row.id], mode === 'immediate'));
      continue;
    }
    const ref =
      write.collection === 'transactions'
        ? doc(transactionsCollection(uid, space.scope), row.id)
        : doc(db, 'users', uid, write.collection, row.id);
    batch.set(ref, write.value);
  }
  await batch.commit();
}
