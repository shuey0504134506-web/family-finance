import { isCurrencyCode, type CurrencyCode } from './currency';
import { isValidIsoDate } from './dates';
import { MAX_TRANSACTION_AGOROT, parseShekelsToAgorot } from './money';
import { validBankMovement, type BankMovement, type BankMovementKind } from './bankReview';

export const MAX_CASPION_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 10_000;
const CARDS = ['amex','isracard','visaCal','max','behatsdaa','beyahadBishvilha'];
const BANKS = ['hapoalim','beinleumi','union','otsarHahayal','discount','mercantile','mizrahi','leumi','massad','yahav','oneZero','pagi'];
// Strip control characters intentionally from untrusted exporter text.
// eslint-disable-next-line no-control-regex
const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f]/g, '').trim();
const digest = async (parts: unknown[]) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(parts)))), b=>b.toString(16).padStart(2,'0')).join('');
const record = (value: unknown): value is Record<string, unknown> => typeof value==='object' && value!==null && !Array.isArray(value);
function bookingDate(value:string):string|null {
  if(/^\d{4}-\d{2}-\d{2}$/.test(value))return isValidIsoDate(value)?value:null;
  if(!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)||!isValidIsoDate(value.slice(0,10)))return null;
  const date=new Date(value);
  if(!Number.isFinite(date.getTime()))return null;
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
  return ['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-');
}
const integerAmount = (value: unknown) => typeof value==='number' && Number.isFinite(value) ? parseShekelsToAgorot(String(value)) : null;

export interface CaspionImportResult { movements: BankMovement[]; skipped: number; }

/** Caspion's JSON exporter writes an array of EnrichedTransaction items.
 * Upstream calls its concatenated transaction string "hash"; it is NOT a cryptographic hash.
 * Never persist the raw hash, accountNumber, memo, identifier, or rawTransaction.
 */
export async function parseCaspionExport(text: string, ownerUid: string): Promise<CaspionImportResult> {
  if (!ownerUid || new TextEncoder().encode(text).length > MAX_CASPION_BYTES) throw new Error('invalid-export');
  const payload: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (!Array.isArray(payload) || payload.length>MAX_ROWS) throw new Error('invalid-export');
  const movements: BankMovement[] = [];
  let skipped=0;
  // Parallel digest limits: do not allocate thousands of pending crypto jobs at once.
  for (let start=0;start<payload.length;start+=100) {
    const batch=await Promise.all(payload.slice(start,start+100).map(async (raw): Promise<BankMovement|null> => {
      if (!record(raw) || typeof raw.hash!=='string' || raw.hash.length>4096 ||
        typeof raw.accountNumber!=='string' || !raw.accountNumber.trim() || raw.accountNumber.length>200 ||
        typeof raw.description!=='string' || raw.description.length>1000 ||
        typeof raw.date!=='string' || !/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(raw.date) ||
        !isValidIsoDate(raw.date.slice(0,10)) ||
        !['completed','pending'].includes(String(raw.status)) || !['normal','installments'].includes(String(raw.type))) return null;
      const date=bookingDate(raw.date);if(!date)return null;
      const account=clean(raw.accountNumber);
      const hash=clean(raw.hash);
      const company=[...CARDS,...BANKS].find(id=>hash.endsWith('_'+id+'_'+account));
      if (!company || !account) return null;
      const amount=integerAmount(raw.chargedAmount);
      if (!amount || Math.abs(amount)>MAX_TRANSACTION_AGOROT) return null;
      // The original currency is not necessarily the charged currency. The latter is authoritative.
      // Legacy bank scrapers return identical original and charged amounts in the account currency.
      let currency: CurrencyCode;
      if (isCurrencyCode(raw.chargedCurrency)) currency=raw.chargedCurrency;
      else if (raw.chargedCurrency==null && isCurrencyCode(raw.originalCurrency)
        && integerAmount(raw.originalAmount)===amount && BANKS.includes(company)) currency=raw.originalCurrency;
      else return null;
      const card=CARDS.includes(company);
      const description=clean(raw.description).replace(/\d(?:[ -]?\d){5,}/g,'••••').slice(0,120);
      if (!description) return null;
      let kind: BankMovementKind='unknown';
      if (/כספומט|משיכת מזומן|משיכת כספים|ATM/i.test(description)) kind='withdrawal';
      else if (!card && /ישראכרט|כאל|ויזה|מסטרקארד|אמריקן אקספרס|\bmax\b|חיוב אשראי|לאומי קארד/i.test(description)) kind='cardSettlement';
      else if (!card && /העברה|העב'|העב״|הפקדת מזומן|הפקדה/i.test(description)) kind='transfer';
      else if (raw.type==='installments') kind='installment';
      else if (card && amount<0 && raw.type==='normal') kind='purchase';
      else if (!card && amount>0 && /משכורת|שכר עבודה/.test(description)) kind='income';
      else if (!card && amount<0 && /דיירקט|חיוב מיידי|\bdebit\b/i.test(description)) kind='purchase';
      const accountId=await digest(['caspion-account',ownerUid,company,account]);
      const movementId=await digest(['caspion-movement',ownerUid,hash]);
      const sourceReference=(typeof raw.identifier==='string'||typeof raw.identifier==='number') && String(raw.identifier).trim() && String(raw.identifier).length<=200
        ? await digest(['caspion-reference',ownerUid,company,account,String(raw.identifier)]) : undefined;
      const movement:BankMovement={provider:'caspion',connectionId:company,accountId,movementId, date,description,signedAgorot:amount,currency,
        paymentMethod:card?'credit':kind==='purchase'?'direct':kind==='withdrawal'?'cash':'transfer',kind,status:raw.status==='completed'?'booked':'pending',
        ...(sourceReference ? {sourceReference} : {})};
      return validBankMovement(movement)?movement:null;
    }));
    for(const movement of batch) { if(movement) movements.push(movement); else skipped++; }
  }
  // Conflicting duplicate source IDs within one snapshot fail closed instead of guessing.
  const unique=new Map<string,BankMovement>();
  for(const m of movements){
    const previous=unique.get(m.movementId);
    if(previous && JSON.stringify(previous)!==JSON.stringify(m)) throw new Error('conflicting-export');
    unique.set(m.movementId,m);
  }
  if (payload.length && !unique.size) throw new Error('no-supported-rows');
  return {movements:[...unique.values()],skipped};
}
