import { expect, it } from 'vitest';
import { prepareActionRow } from './aiActionRows';

it('fills missing action fields while preserving an explicit income and its evidence', () => {
  const source = { kind: 'transaction', type: 'income', amountText: '10.50', evidence: 'demo' } as const;
  expect(prepareActionRow(source, 'local', 42)).toEqual({
    ...source,
    id: 'local',
    createdAt: 42,
    currency: '',
    date: '',
    payment: '',
    categoryId: '',
    counterparty: '',
    title: '',
    note: '',
    remind: 'none',
    remindDate: '',
    direction: '',
    dueDate: '',
    debtCategory: '',
    titheStatus: 'liable',
    isTithePayment: false,
  });
});

it('keeps row identity and tithe flags local even with additional response fields', () => {
  const source = {
    kind: 'shopping',
    id: 'remote',
    createdAt: 7,
    isTithePayment: true,
    titheStatus: 'exempt',
  } as const;
  expect(prepareActionRow(source, 'new', 8)).toMatchObject({
    id: 'new',
    createdAt: 8,
    type: 'expense',
    isTithePayment: false,
    titheStatus: 'liable',
  });
});
