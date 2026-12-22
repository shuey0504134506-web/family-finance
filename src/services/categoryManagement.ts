import { planCategoryEdit } from '../domain/categoryChangePlan';
import { categoryStore } from './categoryStore';
import { newCategory } from '../domain/newCategory';
import { inSpace, type Space } from '../domain/spaces';
import { debtCategories, type Debt } from '../domain/debt';
import { budgetDocId } from '../domain/budget';
import { catalog, editDebts, validCatalog, validChange, type Change } from '../domain/categoryManagement';
import type { Budget, Category, StandingOrder, Transaction } from '../domain/types';
import { newId } from './ids';

// Discover references without a month filter, then re-read before writing. A failed
// commit leaves the categories, history, standing orders and limits unchanged.
export async function applyCategoryChange(uid: string, local: boolean, space: Space, change: Change) {
  const store = await categoryStore(uid, local);
  const { sdk, db, ref, list, check } = store;
  const { kind, items, name } = change;
  const record = { id: newId(), kind, items: items.map(({ id, name }) => ({ id, name })), name, space: space.key };
  const ids = items.map((i) => i.id);
  const relevant = async (table: string) => [
    ...new Set((await Promise.all(ids.map((id) => list(table, id)))).flat()),
  ];
  if (kind === 'debt') return changeDebtCategories(store, space, change, record);
  if (!items.length) return createManagedCategory(store, space, change);
  const table = space.scope === 'business' ? 'businessTransactions' : 'householdTransactions';
  const [cats, history, orders, budgets] = await Promise.all([
    list('categories'),
    relevant(table),
    relevant('standingOrders'),
    items.length === 2 && kind === 'expense' ? relevant('budgets') : [],
  ]);
  return sdk.runTransaction(db, async (tx) => {
    check();
    const read = async <T>(collection: string, keys: string[]) =>
      Promise.all(
        keys.map(async (id) => {
          const row = ref(collection, id);
          const data = (await tx.get(row)).data() as T & { id: string };
          if (!data || data.id !== id) throw Error('stale');
          return data;
        }),
      );
    const [categories, transactions, standing, limits] = await Promise.all([
      read<Category>('categories', cats),
      read<Transaction>(table, history),
      read<StandingOrder>('standingOrders', orders),
      read<Budget>('budgets', budgets),
    ]);
    const updatedAt = Date.now();
    const plan = planCategoryEdit(space, change, { categories, transactions, standing, limits }, updatedAt);
    const {
      keep,
      remove,
      combined,
      limits: mine,
      transactions: affectedTransactions,
      orders: affectedOrders,
    } = plan;
    const existingLimits = new Set(mine.map((b) => b.id));
    for (const b of combined) {
      if (!existingLimits.has(b.id) && (await tx.get(ref('budgets', b.id))).exists()) throw Error('stale');
    }
    check();
    if (remove) {
      const origin = ({ id, categoryId, createdAt }: Transaction | StandingOrder) => ({
        id,
        categoryId,
        createdAt,
      });
      tx.set(ref('categoryMerges', record.id), {
        ...record,
        at: updatedAt,
        keep,
        categories: plan.categories,
        limits: mine,
        combined,
        transactions: affectedTransactions.map(origin),
        orders: affectedOrders.map(origin),
      });
    }
    for (const t of affectedTransactions) {
      tx.set(ref(table, t.id), { ...t, categoryId: keep, categoryName: name, updatedAt });
    }
    for (const o of affectedOrders) {
      tx.set(ref('standingOrders', o.id), { ...o, categoryId: keep, categoryName: name, updatedAt });
    }
    for (const b of combined) tx.set(ref('budgets', b.id), b);
    for (const b of mine)
      if (b.categoryId === remove) tx.delete(ref('budgets', budgetDocId(b.categoryId, b.period)));
    tx.set(ref('categories', keep), plan.category);
    if (remove) tx.delete(ref('categories', remove));
  });
}

type Store = Awaited<ReturnType<typeof categoryStore>>;
async function createManagedCategory(store: Store, space: Space, change: Change) {
  const { sdk, db, ref, list, check } = store;
  const { kind, name } = change;
  if (kind === 'debt') throw Error('invalid category');
  const cats = await list('categories');
  const id = newId();
  return sdk.runTransaction(db, async (tx) => {
    check();
    const target = ref('categories', id);
    if ((await tx.get(target)).exists()) throw Error('collision');
    const existing = await Promise.all(
      cats.map(async (key) => (await tx.get(ref('categories', key))).data() as Category),
    );
    const options = existing.filter((c) => c && inSpace(c, space) && c.type === kind);
    if (!validChange(change, options)) throw Error('stale');
    const now = Date.now();
    const category = newCategory(
      {
        id,
        name,
        type: kind,
        scope: space.scope,
        businessId: space.businessId,
        sortOrder: options.reduce((last, c) => Math.max(last, c.sortOrder), -1) + 1,
      },
      now,
    );
    check();
    tx.set(target, category);
  });
}
async function changeDebtCategories(
  store: Store,
  space: Space,
  change: Change,
  record: Change & { id: string; space: string },
) {
  const { sdk, db, ref, list, check } = store;
  const { items, name } = change;
  const ids = items.map((i) => i.id);
  const keys = await list('debts');
  return sdk.runTransaction(db, async (tx) => {
    check();
    const settings = ref('settings', 'debtCategories');
    const entries = (await tx.get(settings)).data()?.hidden ?? [];
    if (!validCatalog(entries)) throw Error();
    const current = catalog(entries, space.key);
    const debts = await Promise.all(
      keys.map(async (id) => {
        const row = ref('debts', id);
        return { row, data: (await tx.get(row)).data() as Debt };
      }),
    );
    const mine = debts.filter((d) => d.data && inSpace(d.data, space));
    const names = debtCategories(
      [...mine.map((d) => d.data), ...current.added.map((category) => ({ category }))],
      current.hidden,
    );
    if (
      !validChange(
        change,
        names.map((n) => ({ id: n, name: n })),
      )
    )
      throw Error('stale');
    check();
    const updatedAt = Date.now();
    const nextCatalog = editDebts(entries, space.key, change);
    if (items.length === 2)
      tx.set(ref('categoryMerges', record.id), {
        ...record,
        at: updatedAt,
        before: current,
        after: catalog(nextCatalog, space.key),
        debts: mine
          .filter((d) => ids.includes(d.data.category))
          .map(({ data }) => ({ id: data.id, category: data.category, createdAt: data.createdAt })),
      });
    for (const { row, data } of mine)
      if (ids.includes(data.category)) tx.set(row, { ...data, category: name, updatedAt });
    tx.set(settings, { hidden: nextCatalog, updatedAt });
  });
}
export { mergeHistory, splitMerge, type Merge } from './categoryMergeHistory';
