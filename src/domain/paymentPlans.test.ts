import { describe, expect, it } from 'vitest';
import { choicesFor, planCustomPaymentAdd, planCustomPaymentRemoval } from './payment';

const methods = { income: ['Voucher'], expense: ['Voucher', 'Card X'] };

describe('transaction custom payment plans', () => {
  it('trims the new label, preserves the other direction, and auto-selects the new option', () => {
    expect(planCustomPaymentAdd('  Shop gift ', methods, 'expense')).toEqual({
      kind: 'add',
      methods: { income: ['Voucher'], expense: ['Voucher', 'Card X', 'Shop gift'] },
      selection: { method: 'other', label: 'Shop gift' },
    });
    expect(methods.expense).toEqual(['Voucher', 'Card X']);
  });

  it('does not propose writes for blank, duplicate or built-in names', () => {
    for (const label of [' ', 'caRD x ', ' מזומן ']) {
      expect(planCustomPaymentAdd(label, methods, 'expense').kind).toBe('invalid');
    }
  });

  it('removes the custom entry without replacing the saved payment method', () => {
    const current = { method: 'other' as const, label: 'Voucher' };
    const expected = { income: ['Voucher'], expense: ['Card X'] };
    expect(planCustomPaymentRemoval('Voucher', methods, 'expense')).toEqual(expected);
    expect(methods.expense).toContain('Voucher');
    expect(choicesFor('expense', expected.expense)).not.toContainEqual(current);
    expect(choicesFor('expense', expected.expense, current)).toContainEqual(current);
  });
});
