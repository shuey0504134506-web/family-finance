import { expect, it } from 'vitest';
import { prepareDebtEntry, type DebtEntry } from './debtEntry';
import { GOODS_CATEGORY } from './debt';

const input: DebtEntry = {
  id: 'sample',
  initial: null,
  scope: 'business',
  spaceBusinessId: 'main',
  goods: false,
  direction: 'owe',
  name: '  Test ',
  amountText: '12.34',
  currency: 'ILS',
  chosenCategory: 'Food',
  choice: { method: 'cash' },
  paymentAvailable: true,
  date: '2026-12-22',
  dueDate: '',
  note: ' Details ',
};
const schedule = [{ date: '2027-01-01', principal: 1234, interest: 21 }];
it('retains the original first-business and default currency document shape', () => {
  expect(prepareDebtEntry(input, 7)).toStrictEqual({
    errors: {},
    debt: {
      id: 'sample',
      scope: 'business',
      direction: 'owe',
      name: 'Test',
      amountAgorot: 1234,
      category: 'Food',
      paymentMethod: 'cash',
      date: input.date,
      note: 'Details',
      payments: [],
      createdAt: 7,
      updatedAt: 7,
    },
  });
});
it('requires an available payment on new monetary debts but preserves historical payments', () => {
  expect(prepareDebtEntry({ ...input, paymentAvailable: false }, 3)).toEqual({
    errors: { payment: 'יש לבחור או להוסיף אמצעי תשלום.' },
  });
  const initial = prepareDebtEntry(
    { ...input, spaceBusinessId: 'second', currency: 'USD', choice: { method: 'other', label: 'Old' } },
    1,
  ).debt!;
  initial.payments.push({ id: 'p', date: input.date, amountAgorot: 100 });
  const edit = {
    ...input,
    spaceBusinessId: 'second',
    currency: 'USD' as const,
    initial,
    choice: { method: 'other' as const, label: 'Old' },
  };
  expect(prepareDebtEntry(edit, 2).debt).toStrictEqual({ ...initial, updatedAt: 2 });
  expect(prepareDebtEntry({ ...edit, amountText: '0.99' }, 3).errors.amount).toBe('הסכום נמוך ממה ששולם.');
});
it('rejects a mismatched schedule and keeps returned goods independent of payment options', () => {
  const initial = prepareDebtEntry({ ...input, schedule }, 1).debt!;
  expect(initial.schedule).toEqual(schedule);
  for (const change of [{ currency: 'USD' }, { direction: 'owed' }, { amountText: '12.35' }] as const)
    expect(prepareDebtEntry({ ...input, initial, schedule, ...change }, 2).errors.amount).toBeTruthy();
  const goods = { ...input, goods: true, paymentAvailable: false };
  expect(prepareDebtEntry({ ...goods, schedule }, 3).errors.note).toBeTruthy();
  const returned = prepareDebtEntry(goods, 4).debt!;
  returned.payments.push({ id: 'p', date: input.date, amountAgorot: 1 });
  expect(prepareDebtEntry({ ...goods, initial: returned }, 5).debt).toMatchObject({
    category: GOODS_CATEGORY,
    amountAgorot: 1,
    payments: returned.payments,
  });
});
