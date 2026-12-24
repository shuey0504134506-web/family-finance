import { isCurrencyCode } from './currency';
import { parseChoiceKey } from './payment';
import { buildTransaction, validateDraft, type TransactionDraft } from './transactionInput';
import type { Space } from './spaces';
import type { Category, TransactionType } from './types';
import { buildTask, buildShoppingItem, validateTaskDraft, validateItemName, type RemindMode } from './tasks';
import { validateDebt, GOODS_CATEGORY, GOODS_AGOROT, type Debt } from './debt';
import { parseShekelsToAgorot } from './money';
import { orderFromTransaction } from './standingOrder';

export type Proposal = {
  kind: 'transaction' | 'standing' | 'task' | 'shopping' | 'debt';
  type: TransactionType;
  amountText: string;
  date: string;
  currency: string;
  counterparty: string;
  note: string;
  categoryId: string;
  payment: string;
  title: string;
  remind: RemindMode;
  remindDate: string;
  direction: 'owe' | 'owed' | '';
  dueDate: string;
  debtCategory: string;
  evidence?: string;
};
export type Row = Proposal & {
  id: string;
  createdAt: number;
  titheStatus: TransactionDraft['titheStatus'];
  isTithePayment: boolean;
};

export function draftOf(row: Row): TransactionDraft {
  const payment = parseChoiceKey(row.payment);
  return {
    type: row.type,
    amountText: row.amountText,
    date: row.date,
    counterparty: row.counterparty,
    categoryId: row.categoryId,
    paymentMethod: payment.method,
    paymentLabel: payment.label ?? '',
    note: row.note,
    titheStatus: row.titheStatus,
    isTithePayment: row.isTithePayment,
    currency: row.currency as TransactionDraft['currency'],
  };
}

export function validActionRow(
  row: Row,
  available: readonly Category[],
  payments: readonly { type: TransactionType; key: string }[],
): boolean {
  if (row.kind === 'task') {
    return (
      Object.keys(validateTaskDraft({ title: row.title, remind: row.remind, remindDate: row.remindDate }))
        .length === 0
    );
  }
  if (row.kind === 'shopping') return !validateItemName(row.title);
  const validPayment = (type: TransactionType) => payments.some((p) => p.type === type && p.key === row.payment);
  if (row.kind === 'debt') {
    const goods = row.debtCategory === GOODS_CATEGORY;
    if (row.direction !== 'owe' && row.direction !== 'owed') return false;
    if (!goods && (!isCurrencyCode(row.currency) || !validPayment('expense'))) return false;
    return (
      Object.keys(
        validateDebt({
          name: row.counterparty,
          amountAgorot: goods ? GOODS_AGOROT : parseShekelsToAgorot(row.amountText),
          category: row.debtCategory,
          date: row.date,
          dueDate: row.dueDate,
          note: row.note,
          ...(goods ? { goods: true } : {}),
        }),
      ).length === 0
    );
  }
  if (row.kind !== 'transaction' && row.kind !== 'standing') return false;
  return (
    isCurrencyCode(row.currency) &&
    validPayment(row.type) &&
    Object.keys(
      validateDraft(
        draftOf(row),
        available.filter((c) => c.type === row.type).map((c) => c.id),
      ),
    ).length === 0
  );
}

export function buildActionWrite(
  row: Row,
  space: Space,
  available: readonly Category[],
  now: number,
  today: string,
) {
  const context = { id: row.id, scope: space.scope, businessId: space.businessId, now, createdAt: row.createdAt };
  if (row.kind === 'task') {
    return {
      collection: 'tasks' as const,
      value: buildTask({ title: row.title, remind: row.remind, remindDate: row.remindDate }, context),
    };
  }
  if (row.kind === 'shopping') {
    return { collection: 'shoppingItems' as const, value: buildShoppingItem(row.title, context) };
  }
  if (row.kind === 'debt') {
    const goods = row.debtCategory === GOODS_CATEGORY;
    const payment = goods ? { method: 'cash' as const } : parseChoiceKey(row.payment);
    const debt: Debt = {
      id: row.id,
      scope: space.scope,
      ...(space.businessId ? { businessId: space.businessId } : {}),
      direction: row.direction as Debt['direction'],
      name: row.counterparty.trim(),
      amountAgorot: goods ? GOODS_AGOROT : parseShekelsToAgorot(row.amountText)!,
      ...(goods ? {} : { currency: row.currency as Debt['currency'] }),
      category: row.debtCategory.trim(),
      paymentMethod: payment.method,
      ...(payment.label ? { paymentLabel: payment.label } : {}),
      date: row.date,
      ...(row.dueDate ? { dueDate: row.dueDate } : {}),
      note: row.note.trim(),
      payments: [],
      createdAt: row.createdAt,
      updatedAt: now,
    };
    return { collection: 'debts' as const, value: debt };
  }
  const tx = buildTransaction(draftOf(row), {
    ...context,
    categoryName: available.find((c) => c.id === row.categoryId)!.name,
  });
  if (row.kind === 'standing') {
    const order = orderFromTransaction(tx, space.scope, { id: row.id, now, today });
    order.nextDue = row.date;
    order.createdAt = row.createdAt;
    return { collection: 'standingOrders' as const, value: order };
  }
  return { collection: 'transactions' as const, value: tx };
}

export type ActionSuggestion = Partial<Proposal> & Pick<Proposal, 'kind'>;

export function prepareActionRow(row: ActionSuggestion, id: string, createdAt: number): Row {
  return {
    type: 'expense',
    amountText: '',
    date: '',
    currency: '',
    counterparty: '',
    note: '',
    categoryId: '',
    payment: '',
    title: '',
    remind: 'none',
    remindDate: '',
    direction: '',
    dueDate: '',
    debtCategory: '',
    ...row,
    id,
    createdAt,
    titheStatus: 'liable',
    isTithePayment: false,
  };
}
