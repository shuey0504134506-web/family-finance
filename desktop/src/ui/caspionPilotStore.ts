import { activeDb } from '../shims/registry';
import type { LocalDb } from '../db/localDb';
import type { BankPilotStore } from '../../../src/features/banking/BankPilotStore';
import { ledgerIds, possibleDuplicate } from '../../../src/features/banking/BankPilotStore';
import { canApproveBankRow, approveBankSelection, validBankMovement, bankMovementId, type BankReviewRow } from '../../../src/domain/bankReview';
import { buildTransaction } from '../../../src/domain/transactionInput';
import { inSpace } from '../../../src/domain/spaces';
import type { Transaction } from '../../../src/domain/types';

export function makeCaspionPilotStore(uid: string, db: LocalDb, current:()=>boolean, flush:()=>Promise<void>): BankPilotStore {
  const path='users/'+uid+'/bankReview/caspion';
  function assertActive(){
    if(db.syncing || !current() || !uid.startsWith('local-')) throw new Error('account-mismatch');
  }
  function read():BankReviewRow[]{
    assertActive();
    const raw:unknown=db.get(path)?.data.rows??[];
    if(!Array.isArray(raw)||raw.some(r=>!r||r.source?.provider!=='caspion'||!validBankMovement(r.source)||r.id!==bankMovementId(r.source))) throw new Error('invalid-queue');
    return raw as BankReviewRow[];
  }
  function setRows(rows: BankReviewRow[]){
    if(rows.length>20_000) throw new Error('queue-full');
    db.set(path,{rows});
  }
  function assertImportSafe(){
    const known = new Set(read().filter(r=>r.decision==='approved').map(ledgerIds));
    for(const scope of ['household','business']){
      const restored=db.list({collection:`users/${uid}/${scope}Transactions`,wheres:[],orders:[]});
      if(restored.some(entry=>/^bank-[a-f0-9]{64}$/i.test(entry.id)&&!known.has(entry.id))) throw new Error('bank-restore-reconciliation');
    }
  }
  return {
    read, assertImportSafe, subscribe: listener=>db.subscribe(listener),
    change(fn){setRows(fn(read()));},
    flush:async()=>{assertActive();await flush();assertActive();},
    async approve(expected,spaces,categories){
      assertImportSafe();
      const saved=read();
      const selected=saved.filter(r=>r.decision==='waiting'&&r.selected);
      if(JSON.stringify(selected)!==JSON.stringify(expected)) throw new Error('changed-selection');
      const valid=(r:BankReviewRow)=>{const s=spaces.find(s=>s.key===r.spaceKey);return !!s&&canApproveBankRow(r,categories.filter(c=>inSpace(c,s)),true);};
      const next=approveBankSelection(saved,valid);
      if(!next) throw new Error('invalid-selection');
      const existing=(['household','business'] as const).flatMap(scope=>db.list({collection:`users/${uid}/${scope}Transactions`,wheres:[],orders:[]}).map(e=>({...e.data,id:e.id} as unknown as Transaction)));
      const writes=selected.map(r=>{
        const space=spaces.find(s=>s.key===r.spaceKey)!;
        const category=categories.find(c=>c.id===r.draft.categoryId&&c.active&&inSpace(c,space)&&c.type===r.draft.type)!;
        const tx=buildTransaction(r.draft,{id:ledgerIds(r),categoryName:category.name,now:Date.now(),businessId:space.businessId});
        // Also check original values: edits cannot accidentally bypass a manual duplicate.
        const sourceTx={...tx,amountAgorot:Math.abs(r.source.signedAgorot),date:r.source.date,currency:r.source.currency,type:r.source.signedAgorot>0?'income' as const:'expense' as const};
        if(possibleDuplicate(tx,existing)||possibleDuplicate(sourceTx,existing)) throw new Error('possible-duplicate');
        return {path:`users/${uid}/${space.scope}Transactions/${tx.id}`,tx};
      });
      for(let i=0;i<writes.length;i++) if(possibleDuplicate(writes[i].tx,writes.slice(0,i).map(w=>w.tx))) throw new Error('possible-duplicate');
      assertActive();
      // No awaits inside the claim + ledger write; the existing LocalDb batch rolls back
      // if any write fails, and the encrypted vault persists one complete DB snapshot.
      db.batch([...writes.map(w=>()=>db.set(w.path,{...w.tx})),()=>setRows(next)]);
      await flush();
      assertActive();
    },
  };
}

export function activeCaspionStore(uid:string, current:()=>boolean, flush:()=>Promise<void>) {
  const db=activeDb();
  return makeCaspionPilotStore(uid,db,()=>activeDb()===db&&current(),flush);
}
