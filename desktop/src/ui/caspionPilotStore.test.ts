import { describe,expect,it } from 'vitest';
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
  it('blocks manually recorded duplicate in either scope without writing or changing decisions',async()=>{
    const db=new LocalDb(), store=makeCaspionPilotStore(uid,db,()=>true,async()=>{});
    store.change(ready);db.set(`users/${uid}/businessTransactions/manual`,{type:'expense',amountAgorot:25000,date:movement.date});
    await expect(store.approve(store.read(),[HOUSEHOLD_SPACE],[category])).rejects.toThrow('possible-duplicate');
    expect(db.get(path)).toBeNull();expect(store.read()[0].decision).toBe('waiting');
  });
  it('cannot operate on a synced or switched account',()=>{
    expect(()=>makeCaspionPilotStore(uid,new LocalDb(undefined,true),()=>true,async()=>{}).read()).toThrow();
    expect(()=>makeCaspionPilotStore(uid,new LocalDb(),()=>false,async()=>{}).change(ready)).toThrow();
  });
});
