import { describe, expect, it } from 'vitest';
import { approveBankSelection, canApproveBankRow, editBankRow, ingestBankMovements, type BankMovement } from './bankReview';

const source: BankMovement = { provider: 'demo', connectionId: 'one', accountId: 'a', movementId: '1', date: '2026-12-13', description: 'Test shop', signedAgorot: -25000, currency: 'ILS', paymentMethod: 'direct', kind: 'purchase', status: 'booked' };
const initial = () => ingestBankMovements([], [source], 1);
describe('bank review inbox', () => {
  it('deduplicates repeated pulls but not identical IDs in different provider accounts', () => {
    expect(ingestBankMovements(initial(), [source, {...source, accountId: 'b'}], 2)).toHaveLength(2);
  });
  it('preserves source, edits, selections and terminal decisions on retry', () => {
    const edited = editBankRow(initial()[0], {counterparty: 'Edited', amountText: '12.30'}, 'household');
    const dismissed = {...edited, decision: 'dismissed' as const, selected: false};
    expect(ingestBankMovements([dismissed], [source], 2)).toEqual([dismissed]);
    expect(edited.source.description).toBe('Test shop');
    expect(edited.source.signedAgorot).toBe(-25000);
  });
  it('holds pending, settlement, transfer, withdrawal and changed source records', () => {
    for (const kind of ['withdrawal', 'transfer', 'cardSettlement', 'unknown'] as const) {
      const row = ingestBankMovements([], [{...source, kind}], 1)[0];
      expect(row.selected).toBe(false);
      expect(canApproveBankRow(row, [], true)).toBe(false);
    }
    expect(ingestBankMovements([], [{...source, status: 'pending'}], 1)[0].selected).toBe(false);
    const changed = ingestBankMovements(initial(), [{...source, signedAgorot: -26000}], 2)[0];
    expect(changed.sourceChanged).toBe(true);
    expect(changed.source.signedAgorot).toBe(-25000);
    expect(changed.selected).toBe(false);
  });
  it('rejects malformed source data without dropping existing rows', () => {
    expect(ingestBankMovements(initial(), [{...source, movementId:'', signedAgorot: NaN}], 2)).toEqual(initial());
  });
  it('requires explicit valid selection and does not approve other rows', () => {
    const rows = ingestBankMovements(initial(), [{...source, movementId:'2'}], 2);
    expect(approveBankSelection(rows, r => r.id === rows[0].id)).toBeNull();
    const selected = [rows[0], {...rows[1],selected:false}];
    expect(approveBankSelection(selected, () => true)?.map(r=>r.decision)).toEqual(['approved','waiting']);
  });
  it('clears stale category on a different scope or transaction type', () => {
    const row = {...initial()[0],spaceKey:'household',draft:{...initial()[0].draft,categoryId:'food'}};
    expect(editBankRow(row, {}, 'business').draft.categoryId).toBe('');
    expect(editBankRow(row, {type:'income'}).draft.categoryId).toBe('');
  });
});
