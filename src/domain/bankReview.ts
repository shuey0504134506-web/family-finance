import { isCurrencyCode, type CurrencyCode } from './currency';
import { isValidIsoDate } from './dates';
import { MAX_TRANSACTION_AGOROT } from './money';
import { validateDraft, type TransactionDraft } from './transactionInput';
import type { Category, PaymentMethod, TransactionType } from './types';

export type BankSource = 'demo' | 'caspion' | 'openFinance';
export type BankMovementKind = 'purchase' | 'income' | 'withdrawal' | 'cardSettlement' | 'transfer' | 'installment' | 'unknown';

/** Normalized read-only provider data. No credentials or full bank/card numbers. */
export interface BankMovement {
  provider: BankSource;
  connectionId: string;
  accountId: string;
  movementId: string;
  date: string;
  description: string;
  signedAgorot: number;
  currency: CurrencyCode;
  paymentMethod: PaymentMethod;
  kind: BankMovementKind;
  status: 'pending' | 'booked';
  /** Pseudonymous reference for changed exports; never the raw bank reference. */
  sourceReference?: string;
}

export interface BankReviewRow {
  id: string;
  source: BankMovement;
  draft: TransactionDraft;
  spaceKey: string;
  selected: boolean;
  decision: 'waiting' | 'approved' | 'dismissed';
  receivedAt: number;
  sourceChanged: boolean;
  manualClassification?: boolean;
}

export const bankMovementId = (source: BankMovement) =>
  JSON.stringify([source.provider, source.connectionId, source.accountId, source.movementId]);

export function validBankMovement(source: BankMovement): boolean {
  return ['demo', 'caspion', 'openFinance'].includes(source.provider)
    && [source.connectionId, source.accountId, source.movementId].every(s => typeof s === 'string' && s.trim().length > 0 && s.length <= 200)
    && isValidIsoDate(source.date)
    && typeof source.description === 'string' && source.description.length <= 120
    && Number.isSafeInteger(source.signedAgorot) && source.signedAgorot !== 0 && Math.abs(source.signedAgorot) <= MAX_TRANSACTION_AGOROT
    && isCurrencyCode(source.currency)
    && ['cash', 'credit', 'direct', 'check', 'transfer', 'other'].includes(source.paymentMethod)
    && ['purchase', 'income', 'withdrawal', 'cardSettlement', 'transfer', 'installment', 'unknown'].includes(source.kind)
    && ['pending', 'booked'].includes(source.status);
}

export function requiresReconciliation(source: BankMovement): boolean {
  return source.status !== 'booked'
    || !((source.kind === 'purchase' && source.signedAgorot < 0) || (source.kind === 'income' && source.signedAgorot > 0));
}

/** A repeat sync never resets manual edits or resurrects dismissed/approved records.
 * Changed provider records require explicit reconciliation (no automated ledger writes).
 */
export function ingestBankMovements(rows: readonly BankReviewRow[], incoming: readonly BankMovement[], now: number): BankReviewRow[] {
  const byId = new Map(rows.map(row => [row.id, row]));
  for (const source of incoming) {
    if (!validBankMovement(source)) continue;
    const id = bankMovementId(source);
    const existing = byId.get(id);
    if (existing) {
      const changed = (Object.keys(source) as (keyof BankMovement)[]).some(key => source[key] !== existing.source[key]);
      if (changed && !existing.sourceChanged) byId.set(id, { ...existing, sourceChanged: true, selected: false });
      continue;
    }
    const type: TransactionType = source.signedAgorot > 0 ? 'income' : 'expense';
    const amount = Math.abs(source.signedAgorot);
    byId.set(id, {
      id, source: { ...source }, receivedAt: now, decision: 'waiting', sourceChanged: false,
      spaceKey: '', selected: !requiresReconciliation(source),
      draft: {
        type, amountText: (amount / 100).toFixed(2), currency: source.currency, date: source.date,
        counterparty: source.description, note: '', categoryId: '', paymentMethod: source.paymentMethod,
        paymentLabel: '', titheStatus: 'liable', isTithePayment: false,
      },
    });
  }
  // Caspion's hash changes when amount/date/description changes. An equal provider
  // reference with another hash is ambiguous: block both until reconciled.
  const refs = new Map<string, BankReviewRow[]>();
  for (const row of byId.values()) {
    if (!row.source.sourceReference) continue;
    const key = JSON.stringify([row.source.provider,row.source.connectionId,row.source.accountId,row.source.sourceReference]);
    const list=refs.get(key)??[]; list.push(row); refs.set(key,list);
  }
  for (const list of refs.values()) if (list.length>1) for (const row of list)
    byId.set(row.id,{...row,sourceChanged:true,selected:false});
  return [...byId.values()];
}

export function editBankRow(row: BankReviewRow, patch: Partial<TransactionDraft>, spaceKey = row.spaceKey): BankReviewRow {
  if (row.decision !== 'waiting') return row;
  const spaceOrTypeChanged = spaceKey !== row.spaceKey || (patch.type !== undefined && patch.type !== row.draft.type);
  return { ...row, spaceKey, ...(row.manualClassification ? {manualClassification:false,selected:false} : {}), draft: { ...row.draft, ...patch, ...(spaceOrTypeChanged ? { categoryId: '' } : {}) } };
}

export function bankRowBlocked(row:BankReviewRow):boolean {
  return row.sourceChanged || (requiresReconciliation(row.source)
    && !(row.manualClassification===true&&row.source.kind==='unknown'&&row.source.status==='booked'));
}
export function canApproveBankRow(row: BankReviewRow, categories: readonly Category[], validSpace: boolean): boolean {
  return row.decision === 'waiting' && validSpace && !bankRowBlocked(row)
    && Object.keys(validateDraft(row.draft, categories.filter(c => c.active && c.type === row.draft.type).map(c => c.id))).length === 0;
}

/** All selected rows must be valid before a decision is committed; no implicit partial approval. */
export function approveBankSelection(rows: readonly BankReviewRow[], valid: (row: BankReviewRow) => boolean): BankReviewRow[] | null {
  const selected = rows.filter(r => r.decision === 'waiting' && r.selected);
  if (!selected.length || !selected.every(valid)) return null;
  const ids = new Set(selected.map(row => row.id));
  return rows.map(row => ids.has(row.id) ? { ...row, decision: 'approved', selected: false } : row);
}
