import type { BankReviewRow } from '../../domain/bankReview';
import type { Category, Transaction } from '../../domain/types';
import type { Space } from '../../domain/spaces';

/** Implemented only by the encrypted, non-syncing desktop/offline renderer. */
export interface BankPilotStore {
  read(): BankReviewRow[];
  assertImportSafe(): void;
  change(fn: (rows: BankReviewRow[]) => BankReviewRow[]): void;
  subscribe(listener: () => void): () => void;
  approve(rows: readonly BankReviewRow[], spaces: readonly Space[], categories: readonly Category[]): Promise<void>;
  flush(): Promise<void>;
}
export interface BankPilotFile {
  choose(language: 'he'|'en'): Promise<string|null>;
  read(token: string): Promise<string>;
  revoke(token: string): Promise<void>;
}
export function ledgerIds(row: BankReviewRow): string {
  if(row.source.provider!=='caspion'||!/^\p{ASCII_Hex_Digit}{64}$/u.test(row.source.movementId)) throw new Error('invalid-provider-id');
  return 'bank-'+row.source.movementId;
}
export function possibleDuplicate(candidate: Transaction, existing: readonly Transaction[]): boolean {
  const day=Date.parse(candidate.date);
  // Conservative: amount and nearby date are enough to block; a changed merchant or
  // payment label in the manual entry must not defeat the duplicate check.
  return existing.some(t=>t.id===candidate.id || (t.type===candidate.type &&
    (t.currency??'ILS')===(candidate.currency??'ILS') && t.amountAgorot===candidate.amountAgorot &&
    Math.abs(Date.parse(t.date)-day)<=4*86400000));
}
