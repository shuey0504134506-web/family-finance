import { describe, expect, it } from 'vitest';
import { parseCaspionExport } from './caspionImport';
import { ingestBankMovements } from './bankReview';
const accountNumber='123456789';
const fixture=(patch:Record<string,unknown>={})=>{
  const row={date:'2026-12-13T00:00:00.000Z',processedDate:'2026-12-14T00:00:00.000Z',chargedAmount:-250.25,chargedCurrency:'ILS',originalAmount:-80,originalCurrency:'USD',description:'Sample shop',memo:'private memo',accountNumber,identifier:'reference-1',type:'normal',status:'completed',...patch};
  return {...row,hash:`${row.date}_${row.chargedAmount}_${row.description}_${row.memo}_max_${row.accountNumber}`};
};
describe('Caspion JSON contract',()=>{
  it('reads charged amount and currency, never raw account, memo, reference or hash',async()=>{
    const result=await parseCaspionExport(JSON.stringify([fixture()]),'local-user');
    expect(result.movements[0]).toMatchObject({signedAgorot:-25025,currency:'ILS',kind:'purchase',connectionId:'max',paymentMethod:'credit'});
    expect(JSON.stringify(result)).not.toContain(accountNumber);
    expect(JSON.stringify(result)).not.toContain('private memo');
    expect(JSON.stringify(result)).not.toContain('reference-1');
  });
  it('isolates identical export identities between accounts',async()=>{
    const a=await parseCaspionExport(JSON.stringify([fixture()]),'a'), b=await parseCaspionExport(JSON.stringify([fixture()]),'b');
    expect(a.movements[0].movementId).not.toBe(b.movements[0].movementId);
    expect(a.movements[0].accountId).not.toBe(b.movements[0].accountId);
  });
  it('deduplicates repeated files and holds corrections with same provider reference',async()=>{
    const a=await parseCaspionExport(JSON.stringify([fixture()]),'a');
    const b=await parseCaspionExport(JSON.stringify([fixture({chargedAmount:-260})]),'a');
    const initial=ingestBankMovements([],a.movements,1);
    expect(ingestBankMovements(initial,a.movements,2)).toEqual(initial);
    const changed=ingestBankMovements(initial,b.movements,3);
    expect(changed).toHaveLength(2);
    expect(changed.every(r=>r.sourceChanged&&!r.selected)).toBe(true);
  });
  it('holds installments, preliminary movements, refunds, and withdrawals',async()=>{
    const f=[fixture({type:'installments',identifier:1}),fixture({status:'pending',description:'Pending',identifier:2}),fixture({chargedAmount:20,identifier:3}),fixture({description:'משיכת מזומן',identifier:4})];
    const parsed=await parseCaspionExport(JSON.stringify(f),'a');
    expect(ingestBankMovements([],parsed.movements,1).every(r=>!r.selected)).toBe(true);
  });
  it('rejects unknown charged currency rather than confusing it with original currency',async()=>{
    await expect(parseCaspionExport(JSON.stringify([fixture({chargedCurrency:undefined})]),'a')).rejects.toThrow();
    await expect(parseCaspionExport(JSON.stringify([fixture({chargedCurrency:'JPY'})]),'a')).rejects.toThrow();
    await expect(parseCaspionExport('{"x":','a')).rejects.toThrow();
  });
  it('identifies bank transfer and card settlement separately',async()=>{
    const f=(description:string)=>{const row=fixture({description,originalAmount:-250.25,originalCurrency:'ILS',chargedCurrency:undefined});return {...row,hash:row.hash.replace('_max_','_leumi_')};};
    const parsed=await parseCaspionExport(JSON.stringify([f('העברה'),f('חיוב אשראי')]),'a');
    expect(parsed.movements.map(m=>m.kind)).toEqual(['transfer','cardSettlement']);
  });
});

it('uses the Israeli calendar date rather than the UTC day for Caspion timestamps',async()=>{
  const result=await parseCaspionExport(JSON.stringify([fixture({date:'2026-12-12T22:00:00.000Z'})]),'a');
  expect(result.movements[0].date).toBe('2026-12-13');
});
