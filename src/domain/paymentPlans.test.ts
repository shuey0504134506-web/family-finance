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

  it('resets only the matching current choice and leaves historical labels available when editing', () => {
    const current = { method: 'other' as const, label: 'Voucher' };
    const expected = { income: ['Voucher'], expense: ['Card X'] };
    expect(planCustomPaymentRemoval('Voucher', methods, 'expense', current))
      .toEqual({ methods: expected, replacement: { method: 'cash' } });
    expect(planCustomPaymentRemoval('Voucher', methods, 'expense', { method: 'credit' }))
      .toEqual({ methods: expected });
    expect(choicesFor('expense', expected.expense, current)).toContainEqual(current);
  });
});
