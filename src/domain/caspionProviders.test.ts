import {describe,expect,it} from 'vitest';
import {caspionProviders,providerLabel} from './caspionProviders';
import {parseCaspionExport} from './caspionImport';
import {bankRowBlocked,ingestBankMovements} from './bankReview';

function row(id:string,description='דיירקט לדוגמה'){
  const date='2026-12-14',accountNumber='sample';
  return {date,accountNumber,chargedAmount:-42.75,chargedCurrency:'ILS',description,
    hash:[date,-42.75,description,'',id,accountNumber].join('_'),status:'completed',type:'normal'};
}
describe('Caspion provider registry',()=>{
  it('keeps unrelated providers separate even with identical amounts and account aliases',async()=>{
    const result=await parseCaspionExport(JSON.stringify(caspionProviders.map(([id])=>row(id))),'local-demo');
    expect(result.skipped).toBe(0);
    const movements=result.movements;
    for(const key of ['connectionId','movementId','accountId'] as const){
      expect(new Set(movements.map(m=>m[key])).size).toBe(caspionProviders.length);
    }
    for(const [id,kind,he,en] of caspionProviders){
      expect(providerLabel(id,'he')).toBe(he);
      expect(providerLabel(id,'en')).toBe(en);
      expect(movements.find(m=>m.connectionId===id)?.paymentMethod).toBe(kind==='card'?'credit':'direct');
    }
  });
  it('ignores unrecognised providers rather than defaulting to a bank or card',async()=>{
    const r=await parseCaspionExport(JSON.stringify([row('max'),row('unknown'),row('__proto__')]),'local-demo');
    expect(r.skipped).toBe(2);
    expect(r.movements).toHaveLength(1);
    expect(providerLabel('unknown','he')).toBeUndefined();
  });
  it('does not count the MAX statement debit from Leumi as another purchase',async()=>{
    const input=[row('leumi','מקס איט פיננסים'),row('max','חנות'),row('leumi','משיכת מזומן')];
    const {movements}=await parseCaspionExport(JSON.stringify(input),'local-demo');
    const rows=ingestBankMovements([],movements,0);
    expect(rows.map(bankRowBlocked)).toEqual([true,false,true]);
    expect(rows.filter(r=>r.selected).map(r=>r.source.connectionId)).toEqual(['max']);
    expect(ingestBankMovements(rows,movements,1)).toEqual(rows);
  });
});
