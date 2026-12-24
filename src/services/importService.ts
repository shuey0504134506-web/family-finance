import {readMode,queueCheque} from './cheques';
import {cheque} from "../domain/cheque";
import { getDocs, query, where, runTransaction } from 'firebase/firestore';
import { doc } from 'firebase/firestore';
import { db } from '../firebase/config';
import { looksLikeHtml, parseCsv, parseHtmlTables, type Sheet } from '../domain/import/text';
import type { ExistingTx } from '../domain/import/match';
import { businessIdOf, type Space } from '../domain/spaces';
import type { Transaction } from '../domain/types';
import { transactionsCollection } from './transactionService';

export const MAX_IMPORT_BYTES = 15 * 1024 * 1024;

export type ImportReadError = 'too-large' | 'pdf' | 'encrypted' | 'unreadable' | 'empty';

export class ImportReadFailure extends Error {
  constructor(readonly code: ImportReadError) {
    super(code);
  }
}

export const IMPORT_ERROR_TEXT: Record<ImportReadError, string> = {
  'too-large': 'הקובץ גדול מדי (עד 15MB).',
  pdf: 'קובצי PDF לא נתמכים. בבנק או באתר חברת האשראי יש לבחור ייצוא ל-Excel או ל-CSV.',
  encrypted: 'הקובץ מוגן בסיסמה. יש לפתוח אותו באקסל, לשמור עותק בלי סיסמה ולנסות שוב.',
  unreadable: 'לא הצלחנו לקרוא את הקובץ. אפשר לפתוח אותו באקסל ולשמור כ-xlsx או כ-CSV.',
  empty: 'לא נמצאו בקובץ תנועות.',
};

function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // ייצוא ישן מהבנק בקידוד עברית של וינדוס
    return new TextDecoder('windows-1255').decode(bytes);
  }
}

/** קורא קובץ שהמשתמש בחר (xlsx, xls, csv, או "אקסל" שהוא בעצם HTML) לגיליונות גולמיים. */
export async function readImportFile(file: File): Promise<Sheet[]> {
  if (file.size > MAX_IMPORT_BYTES) throw new ImportReadFailure('too-large');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length === 0) throw new ImportReadFailure('empty');

  const head = String.fromCharCode(...bytes.slice(0, 5));
  if (head.startsWith('%PDF')) throw new ImportReadFailure('pdf');

  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const isOle = bytes[0] === 0xd0 && bytes[1] === 0xcf;
  let sheets: Sheet[];
  if (isZip || isOle) {
    try {
      const XLSX = await import('@e965/xlsx');
      const workbook = XLSX.read(bytes, { type: 'array', cellDates: false });
      sheets = workbook.SheetNames.map((name) => ({
        name,
        rows: XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name]!, { header: 1, raw: true, defval: null, blankrows: false }) as Sheet['rows'],
      }));
    } catch (error) {
      if (/password|encrypt/i.test(String((error as Error)?.message))) throw new ImportReadFailure('encrypted');
      throw new ImportReadFailure('unreadable');
    }
  } else {
    const text = decodeText(bytes);
    sheets = looksLikeHtml(text) ? parseHtmlTables(text) : [{ name: file.name, rows: parseCsv(text) }];
  }
  sheets = sheets.filter((s) => s.rows.length > 0);
  if (sheets.length === 0) throw new ImportReadFailure('empty');
  return sheets;
}

export type ExistingForImport = (ExistingTx & { categoryId: string })[];

/** הפעולות הקיימות בטווח תאריכים במרחב, להשוואת כפילויות ולמידת קטגוריות. עובד גם מהמטמון בלי רשת. */
export async function loadExistingForImport(uid: string, space: Space, from: string, to: string): Promise<ExistingForImport> {
  const snapshot = await getDocs(query(transactionsCollection(uid, space.scope), where('date', '>=', from), where('date', '<=', to)));
  const out: ExistingForImport = [];
  for (const d of snapshot.docs) {
    const t = d.data() as Transaction;
    if (space.scope === 'business' && businessIdOf(t) !== space.businessId) continue;
    out.push({
      id: d.id,
      type: t.type,
      amountAgorot: t.amountAgorot,
      date: t.date,
      counterparty: t.counterparty,
      note: t.note,
      paymentMethod: t.paymentMethod,
      currency: t.currency,
      categoryId: t.categoryId,
    });
  }
  return out;
}

const BATCH_SIZE = 200;
const IMPORT_ACK_WAIT_MS = 4_000;
type ImportOutcome = 'synced' | 'queued';

function queueImportBatches(uid: string, space: Space, transactions: readonly Transaction[], dates: Record<string,string>, immediate: boolean): Promise<void> {
  const commits: Promise<void>[] = [];
  for (let i = 0; i < transactions.length; i += BATCH_SIZE) {
    const rows = transactions.slice(i, i + BATCH_SIZE);
    commits.push(runTransaction(db, async tx => {
      const candidates = await Promise.all(rows.map(async t => {
        const ref = doc(transactionsCollection(uid, space.scope), t.id);
        if ((await tx.get(ref)).exists()) return null;
        if (t.paymentMethod === 'check' && (await tx.get(doc(db, 'users', uid, 'settings', 'cheque_' + t.id))).exists()) return null;
        return { ref, t };
      }));
      for (const candidate of candidates) {
        if (!candidate) continue;
        const { ref, t } = candidate;
        if (t.paymentMethod === 'check') queueCheque(tx, uid, cheque(space.scope, t, dates[t.id] ?? t.date, immediate));
        else tx.set(ref, t);
      }
    }));
  }
  return Promise.all(commits).then(() => undefined);
}

async function waitForImportAck(settled: Promise<void>): Promise<ImportOutcome> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      settled.then(() => 'synced' as const),
      new Promise<'queued'>(resolve => { timer = setTimeout(() => resolve('queued'), IMPORT_ACK_WAIT_MS); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Queue writes under stable IDs and preserve their eventual result after the UI stops waiting. */
export async function commitImport(
  uid: string,
  space: Space,
  transactions: readonly Transaction[],
  dates: Record<string,string> = {},
): Promise<{ outcome: ImportOutcome; settled: Promise<void> }> {
  const immediate = transactions.some(t => t.paymentMethod === 'check') && await readMode(uid) === 'immediate';
  const settled = queueImportBatches(uid, space, transactions, dates, immediate);
  const outcome = await waitForImportAck(settled);
  return { outcome, settled };
}
