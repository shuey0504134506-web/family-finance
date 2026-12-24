import { currencyOf, LEGACY_CURRENCY, type CurrencyCode } from './currency';
import { GOODS_AGOROT, GOODS_CATEGORY, isGoodsDebt, paidAgorot, validateDebt, type Debt } from './debt';
import { validSchedule, type Instalment } from './repayment';
import type { PaymentChoice } from './payment';
import { parseShekelsToAgorot } from './money';
import { DEFAULT_BUSINESS_ID } from './spaces';

export interface DebtEntry {
  id: string;
  initial: Debt | null;
  scope: Debt['scope'];
  spaceBusinessId?: string;
  goods: boolean;
  direction: Debt['direction'];
  name: string;
  amountText: string;
  currency: CurrencyCode;
  chosenCategory: string;
  schedule?: Instalment[];
  choice: PaymentChoice;
  paymentAvailable: boolean;
  date: string;
  dueDate: string;
  note: string;
}

export function prepareDebtEntry(
  input: DebtEntry,
  now: number,
): { errors: ReturnType<typeof validateDebt>; debt?: Debt } {
  const {
    id,
    initial,
    scope,
    spaceBusinessId,
    goods,
    direction,
    name,
    amountText,
    currency,
    chosenCategory,
    schedule,
    choice,
    date,
    dueDate,
    note,
  } = input;
  const amount = goods ? GOODS_AGOROT : parseShekelsToAgorot(amountText);
  const found = validateDebt({
    name,
    amountAgorot: amount,
    category: goods ? GOODS_CATEGORY : chosenCategory,
    date,
    dueDate,
    note,
    paymentLabel: choice.label,
    goods,
  });
  if (!goods && !input.paymentAvailable) found.payment = 'יש לבחור או להוסיף אמצעי תשלום.';
  if (
    schedule &&
    (goods ||
      direction !== 'owe' ||
      !validSchedule(schedule, amount) ||
      (initial && currencyOf(initial) !== currency))
  )
    found.amount = 'לוח הסילוקין מחייב חוב כספי שאני חייב באותו סכום ומטבע.';
  if (schedule && goods) found.note = 'יש להסיר תחילה את לוח הסילוקין.';
  if (!goods && amount !== null && initial && amount < paidAgorot(initial)) found.amount = 'הסכום נמוך ממה ששולם.';

  if (Object.keys(found).length > 0 || amount === null) return { errors: found };
  const base = {
    id,
    scope,
    ...(spaceBusinessId && scope === 'business' && spaceBusinessId !== DEFAULT_BUSINESS_ID
      ? { businessId: spaceBusinessId }
      : {}),
    direction,
    name: name.trim(),
    amountAgorot: amount,
    date,
    ...(dueDate ? { dueDate } : {}),
    note: note.trim(),
    createdAt: initial?.createdAt ?? now,
    updatedAt: now,
  };
  if (goods)
    return {
      errors: found,
      debt: {
        ...base,
        category: GOODS_CATEGORY,
        paymentMethod: 'cash',
        payments: initial && isGoodsDebt(initial) ? initial.payments : [],
      },
    };
  // Keep default values absent for legacy documents and rules.
  return {
    errors: found,
    debt: {
      ...base,
      ...(currency !== LEGACY_CURRENCY ? { currency } : {}),
      ...(schedule ? { schedule } : {}),
      category: chosenCategory,
      paymentMethod: choice.method,
      ...(choice.method === 'other' && choice.label ? { paymentLabel: choice.label } : {}),
      payments: initial?.payments ?? [],
    },
  };
}
