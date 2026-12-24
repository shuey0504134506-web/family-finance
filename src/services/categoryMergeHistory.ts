import { categoryStore } from './categoryStore';
import { businessIdOf, inSpace, type Space } from '../domain/spaces';
import type { Debt } from '../domain/debt';
import { replaceCatalog, catalog, validCatalog, type Change } from '../domain/categoryManagement';
import type { Budget, Category, StandingOrder, Transaction } from '../domain/types';

type Origin = Pick<Transaction, 'id' | 'categoryId' | 'createdAt'>;
export type Merge = Change & { id: string; space: string; at: number } & (
    | {
        kind: 'debt';
        before: ReturnType<typeof catalog>;
        after: ReturnType<typeof catalog>;
        debts: Pick<Debt, 'id' | 'category' | 'createdAt'>[];
      }
    | {
        kind: 'expense' | 'income';
        keep: string;
        categories: Category[];
        limits: Budget[];
        combined: Budget[];
        transactions: Origin[];
        orders: Origin[];
      }
  );

export async function mergeHistory(uid: string, local: boolean, space: Space) {
  const { read } = await categoryStore(uid, local);
  const rows = await read('categoryMerges');
  return rows.docs
    .map((d) => d.data() as Merge)
    .filter((d) => d.space === space.key)
    .sort((a, b) => b.at - a.at);
}

// Only restore category fields on surviving records. Preserve edits, deletions and new entries.
export async function splitMerge(uid: string, local: boolean, space: Space, id: string) {
  const { sdk, db, ref, check, read } = await categoryStore(uid, local);
  const keys = (await read('categories')).docs.map((d) => d.id);
  await sdk.runTransaction(db, async (tx) => {
    check();
    const log = ref('categoryMerges', id);
    const m = (await tx.get(log)).data() as Merge;
    if (!m || m.space !== space.key || m.id !== id) throw Error('stale');
    const updatedAt = Date.now();
    const writes: (() => void)[] = [];
    if (m.kind === 'debt') {
      const settings = ref('settings', 'debtCategories');
      const entries = (await tx.get(settings)).data()?.hidden;
      if (!validCatalog(entries) || m.before.space !== space.key) throw Error();
      const current = catalog(entries, space.key);
      if (JSON.stringify([current.hidden, current.added]) !== JSON.stringify([m.after.hidden, m.after.added]))
        throw Error('changed');
      await Promise.all(
        m.debts.map(async (origin) => {
          const row = ref('debts', origin.id);
          const d = (await tx.get(row)).data() as Debt;
          if (d && inSpace(d, space) && d.category === m.name && d.createdAt === origin.createdAt)
            writes.push(() => tx.set(row, { ...d, category: origin.category, updatedAt }));
        }),
      );
      tx.set(settings, { hidden: replaceCatalog(entries, m.before), updatedAt });
    } else {
      const cats = await Promise.all(
        [...new Set([...keys, ...m.categories.map((c) => c.id)])].map(
          async (key) => (await tx.get(ref('categories', key))).data() as Category,
        ),
      );
      const target = cats.find((c) => c?.id === m.keep);
      if (!target || target.name !== m.name || !inSpace(target, space) || target.type !== m.kind)
        throw Error('changed');
      for (const c of m.categories) {
        if (
          !inSpace(c, space) ||
          c.type !== m.kind ||
          cats.some(
            (x) =>
              x &&
              x.id !== m.keep &&
              (x.id === c.id ||
                (x.type === m.kind &&
                  inSpace(x, space) &&
                  x.name.trim().toLowerCase() === c.name.trim().toLowerCase())),
          )
        )
          throw Error('conflict');
        writes.push(() => tx.set(ref('categories', c.id), { ...c, updatedAt }));
      }
      const table = space.scope === 'business' ? 'businessTransactions' : 'householdTransactions';
      async function restore(collection: string, o: Origin) {
        const row = ref(collection, o.id);
        const t = (await tx.get(row)).data() as Transaction | StandingOrder;
        if (!t || t.type !== m.kind || t.createdAt !== o.createdAt || t.categoryId !== target!.id) return;
        if ('scope' in t ? !inSpace(t, space) : space.scope === 'business' && businessIdOf(t) !== space.businessId)
          return;
        const c = m.categories.find((c) => c.id === o.categoryId);
        if (c) writes.push(() => tx.set(row, { ...t, categoryId: c.id, categoryName: c.name, updatedAt }));
      }
      await Promise.all([
        ...m.transactions.map((o) => restore(table, o)),
        ...m.orders.map((o) => restore('standingOrders', o)),
      ]);
      for (const key of new Set([...m.combined, ...m.limits].map((b) => b.id))) {
        const row = ref('budgets', key);
        const live = (await tx.get(row)).data() as Budget | undefined;
        const expected = m.combined.find((b) => b.id === key);
        if (
          live?.amountAgorot !== expected?.amountAgorot ||
          live?.currency !== expected?.currency ||
          live?.categoryId !== expected?.categoryId ||
          (live && !inSpace(live, space))
        )
          throw Error('budget changed');
        const b = m.limits.find((b) => b.id === key);
        if (b && !inSpace(b, space)) throw Error();
        writes.push(() => (b ? tx.set(row, { ...b, updatedAt }) : tx.delete(row)));
      }
    }
    check();
    writes.forEach((write) => write());
    tx.delete(log);
  });
}
