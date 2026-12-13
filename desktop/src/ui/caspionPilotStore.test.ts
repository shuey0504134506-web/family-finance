import { describe,expect,it } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import pathModule from 'node:path';
import { readCaspionFile } from '../../electron/caspionFile';
import { parseCaspionExport } from '../../../src/domain/caspionImport';
import { CaspionConsent } from '../../../src/domain/caspionConsent';
import { LocalDb } from '../db/localDb';
import { makeCaspionPilotStore } from './caspionPilotStore';
import { ingestBankMovements, type BankMovement } from '../../../src/domain/bankReview';
import { HOUSEHOLD_SPACE } from '../../../src/domain/spaces';
import type { Category } from '../../../src/domain/types';
const uid='local-test';
const movement:BankMovement={provider:'caspion',connectionId:'max',accountId:'a',movementId:'a'.repeat(64),date:'2026-12-13',description:'test',signedAgorot:-25000,currency:'ILS',paymentMethod:'credit',kind:'purchase',status:'booked'};
const category={id:'food',name:'Food',scope:'household',type:'expense',active:true} as Category;
const ready=()=>ingestBankMovements([], [movement],1).map(row=>({...row,spaceKey:'household',draft:{...row.draft,categoryId:'food'}}));
const path=`users/${uid}/householdTransactions/bank-${movement.movementId}`;
describe('local-only Caspion approval',()=>{
  it('saves ledger and review decision together; retry cannot create duplicate',async()=>{
    const db=new LocalDb(), store=makeCaspionPilotStore(uid,db,()=>true,async()=>{});
    store.change(ready);
    expect(db.get(path)).toBeNull();
    await store.approve(store.read(),[HOUSEHOLD_SPACE],[category]);
    expect(db.get(path)?.data.amountAgorot).toBe(25000);
    expect(store.read()[0].decision).toBe('approved');
    await expect(store.approve(ready(),[HOUSEHOLD_SPACE],[category])).rejects.toThrow();
    expect(db.list({collection:`users/${uid}/householdTransactions`,wheres:[],orders:[]})).toHaveLength(1);
  });
  it('reads a synthetic export through the native reader, reviews, approves and reopens without duplicating', async()=>{
    const dir=await fs.mkdtemp(pathModule.join(os.tmpdir(),'bank-pilot-'));
    try{
      const file=pathModule.join(dir,'caspion.json');
      const raw={accountNumber:'123456789',date:'2026-12-13',chargedAmount:-250,chargedCurrency:'ILS',
        description:'Synthetic shop',status:'completed',type:'normal',hash:'2026-12-13_-250_Synthetic shop_private_max_123456789'};
      await fs.writeFile(file,JSON.stringify([raw]));
      const gate=new CaspionConsent(), revision=gate.begin(true);
      const parsed=await parseCaspionExport(await readCaspionFile(file),uid);
      expect(gate.permits(revision)).toBe(true);
      const db=new LocalDb(),store=makeCaspionPilotStore(uid,db,()=>true,async()=>{});
      store.change(rows=>ingestBankMovements(rows,parsed.movements,Date.now()).map(row=>({...row,spaceKey:'household',draft:{...row.draft,categoryId:'food'}})));
      expect(db.list({collection:`users/${uid}/householdTransactions`,wheres:[],orders:[]})).toHaveLength(0);
      await store.approve(store.read(),[HOUSEHOLD_SPACE],[category]);
      gate.revoke();
      const reopened=makeCaspionPilotStore(uid,db,()=>true,async()=>{});
      reopened.assertImportSafe();
      reopened.change(rows=>ingestBankMovements(rows,parsed.movements,Date.now()));
      expect(reopened.read()).toHaveLength(1);
      expect(reopened.read()[0].decision).toBe('approved');
      expect(db.list({collection:`users/${uid}/householdTransactions`,wheres:[],orders:[]})).toHaveLength(1);
      expect(new CaspionConsent().permits(revision)).toBe(false);
    }finally{await fs.rm(dir,{recursive:true,force:true});}
  });
  it('blocks manually recorded duplicate in either scope without writing or changing decisions',async()=>{
    const db=new LocalDb(), store=makeCaspionPilotStore(uid,db,()=>true,async()=>{});
    store.change(ready);db.set(`users/${uid}/businessTransactions/manual`,{type:'expense',amountAgorot:25000,date:movement.date});
    await expect(store.approve(store.read(),[HOUSEHOLD_SPACE],[category])).rejects.toThrow('possible-duplicate');
    expect(db.get(path)).toBeNull();expect(store.read()[0].decision).toBe('waiting');
  });
  it('blocks importing and approving after portable restore without matching decisions',async()=>{
    const db=new LocalDb(), store=makeCaspionPilotStore(uid,db,()=>true,async()=>{});
    store.change(ready);
    db.set(`users/${uid}/businessTransactions/bank-${'f'.repeat(64)}`,{type:'expense',amountAgorot:1});
    expect(()=>store.assertImportSafe()).toThrow('bank-restore-reconciliation');
    await expect(store.approve(store.read(),[HOUSEHOLD_SPACE],[category])).rejects.toThrow('bank-restore-reconciliation');
    expect(db.get(path)).toBeNull();
  });
  it('cannot operate on a synced or switched account',()=>{
    expect(()=>makeCaspionPilotStore(uid,new LocalDb(undefined,true),()=>true,async()=>{}).read()).toThrow();
    expect(()=>makeCaspionPilotStore(uid,new LocalDb(),()=>false,async()=>{}).change(ready)).toThrow();
  });
});
