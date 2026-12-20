import { businessIdOf, inSpace, type Space } from '../domain/spaces';
import { transactionCategoryNameError } from '../domain/transactionCategories';
import type { Category, StandingOrder, Transaction } from '../domain/types';
import { auth } from '../firebase/config';
import { moveStore } from './moveStore';

export async function renameTransactionCategory(
  uid: string,
  local: boolean,
  space: Space,
  selected: Category,
  input: string,
): Promise<void> {
  const name = input.trim();
  if (transactionCategoryNameError(name, selected, [], space) || !inSpace(selected, space)) {
    throw Error('Invalid category change');
  }
  const checkAccount = () => {
    if (auth.currentUser?.uid !== uid) throw Error('Account changed');
  };
  checkAccount();
  const { sdk, db } = await moveStore(local);
  checkAccount();
  const table = space.scope === 'household' ? 'householdTransactions' : 'businessTransactions';
  const ref = (collection: string, id: string) => sdk.doc(db, 'users', uid, collection, id);
  const discover = async (collection: string, field: 'type' | 'categoryId', value: string) => {
    const source = sdk.collection(db, 'users', uid, collection);
    const snapshot = await sdk.getDocsFromServer(sdk.query(source, sdk.where(field, '==', value)));
    if (!local && snapshot.metadata.hasPendingWrites) throw Error('Sync pending');
    return snapshot.docs.map((doc) => doc.id);
  };
  const [knownCategories, knownHistory, knownOrders] = await Promise.all([
    discover('categories', 'type', selected.type),
    discover(table, 'categoryId', selected.id),
    discover('standingOrders', 'categoryId', selected.id),
  ]);
  checkAccount();

  // Read current values before staging changes, and never partially rename records.
  await sdk.runTransaction(db, async (tx) => {
    checkAccount();
    const read = async <T extends { id: string }>(collection: string, ids: readonly string[]) =>
      Promise.all(ids.map(async (id) => {
        const record = (await tx.get(ref(collection, id))).data() as T | undefined;
        if (!record || record.id !== id) throw Error('Category records changed');
        return record;
      }));
    const [categories, history, orders] = await Promise.all([
      read<Category>('categories', [...new Set([selected.id, ...knownCategories])]),
      read<Transaction>(table, knownHistory),
      read<StandingOrder>('standingOrders', knownOrders),
    ]);
    const target = categories.find((category) => category.id === selected.id);
    if (!target || target.name !== selected.name || target.type !== selected.type || !inSpace(target, space) ||
      transactionCategoryNameError(name, target, categories, space)) {
      throw Error('Category changed');
    }
    checkAccount();
    const updatedAt = Date.now();
    for (const entry of history) {
      if (entry.type !== target.type || entry.categoryId !== target.id) continue;
      if (space.scope === 'business' && businessIdOf(entry) !== space.businessId) continue;
      tx.set(ref(table, entry.id), { ...entry, categoryName: name, updatedAt });
    }
    for (const order of orders) {
      if (inSpace(order, space) && order.type === target.type && order.categoryId === target.id) {
        tx.set(ref('standingOrders', order.id), { ...order, categoryName: name, updatedAt });
      }
    }
    tx.set(ref('categories', target.id), { ...target, name, updatedAt });
  });
  checkAccount();
}
