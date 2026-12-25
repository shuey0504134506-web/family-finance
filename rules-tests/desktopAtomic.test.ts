import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, runTransaction, serverTimestamp, setDoc, type Firestore } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { applyAtomicGroup } from '../desktop/src/sync/atomicCommit';
import { createGroup, groupDigest, type OutboxGroup } from '../desktop/src/db/outbox';
import type { DocData } from '../desktop/src/db/localDb';
import { buildDefaultCategories, buildBusinessCategories } from '../src/data/defaultCategories';
import { DEFAULT_SETTINGS } from '../src/domain/types';

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await initializeTestEnvironment({projectId:'demo-family-finance',firestore:{rules:readFileSync(resolve(process.cwd(),'firestore.rules'),'utf8')}});
});
afterAll(async()=>{await env.cleanup()});
beforeEach(async()=>{
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx=>{
    for(const uid of ['alice','bob'])await setDoc(doc(ctx.firestore(),'approvals/'+uid),{status:'approved',createdAt:1});
  });
});
const alice=()=>env.authenticatedContext('alice').firestore();
const bob=()=>env.authenticatedContext('bob').firestore();

async function commit(compat: ReturnType<typeof alice>, uid:string, group:OutboxGroup){
  // Rules-unit-testing exposes the compat wrapper; modular SDK functions
  // unwrap its delegate at runtime, as the other rule tests do.
  const fs=compat as unknown as Firestore;
  const digest=await groupDigest(group);
  await runTransaction(fs,tx=>applyAtomicGroup({
    async read(path){const snapshot=await tx.get(doc(fs,path));return snapshot.exists()?snapshot.data() as DocData:null},
    write:(path,value)=>{tx.set(doc(fs,path),value)},
    remove:path=>{tx.delete(doc(fs,path))},
    receipt:(path,digest)=>{tx.set(doc(fs,path),{digest,createdAt:serverTimestamp()})},
  },uid,group,digest,()=>undefined));
}

function row(id:string, amountAgorot=10000):DocData{
 return {id,type:'expense',amountAgorot,date:'2026-12-24',yearMonth:'2026-12',year:2026,month:12,counterparty:'shop',
 categoryId:'food',categoryName:'food',paymentMethod:'cash',note:'',titheStatus:'liable',isTithePayment:false,createdAt:1,updatedAt:1};
}
const a='users/alice/householdTransactions/a', b='users/alice/householdTransactions/b';

it('real emulator: remote prerequisite conflict never partially writes a two-document group',async()=>{
 const one=alice(),two=alice(),base=row('a');
 await setDoc(doc(one,a),base);
 const group=createGroup([{path:a,known:true,value:base},{path:b,known:true,value:null}],[{path:a,value:null},{path:b,value:row('b')}]);
 await setDoc(doc(two,a),{...base,amountAgorot:23000,updatedAt:2});
 await expect(commit(one,'alice',group)).rejects.toThrow('Remote prerequisite');
 expect((await getDoc(doc(one,a))).data()?.amountAgorot).toBe(23000);
 expect((await getDoc(doc(one,b))).exists()).toBe(false);
 expect((await getDoc(doc(one,`users/alice/desktopSyncReceipts/${group.id}`))).exists()).toBe(false);
});

it('real emulator: group receipt deduplicates retry even after later mobile edit and rejects altered payload',async()=>{
 const one=alice(),two=alice(),base=row('a');
 await setDoc(doc(one,a),base);
 const group=createGroup([{path:a,known:true,value:base},{path:b,known:true,value:null}],
   [{path:a,value:null},{path:b,value:row('b')}]);
 await commit(one,'alice',group);
 expect((await getDoc(doc(one,a))).exists()).toBe(false);
 expect((await getDoc(doc(one,b))).data()?.amountAgorot).toBe(10000);
 await setDoc(doc(two,b),{...row('b',30000),updatedAt:2});
 await commit(one,'alice',group);
 expect((await getDoc(doc(one,b))).data()?.amountAgorot).toBe(30000);
 await expect(commit(one,'alice',{...group,writes:[{path:a,value:null},{path:b,value:row('b',40000)}]})).rejects.toThrow('receipt mismatch');
});

it('receipt rules allow owner get and one valid create only; no foreign access, list, update, delete or arbitrary fields',async()=>{
 const fs=alice(), path=`users/alice/desktopSyncReceipts/${crypto.randomUUID()}`,digest='d'.repeat(64);
 await assertSucceeds(getDoc(doc(fs,path)));
 await assertSucceeds(setDoc(doc(fs,path),{digest,createdAt:serverTimestamp()}));
 await assertFails(getDoc(doc(bob(),path)));
 await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(),path)));
 await assertFails(getDocs(collection(fs,'users/alice/desktopSyncReceipts')));
 await assertFails(setDoc(doc(fs,path),{digest:'a'.repeat(64),createdAt:serverTimestamp()}));
 await assertFails(deleteDoc(doc(fs,path)));
 await assertFails(setDoc(doc(fs,`users/alice/desktopSyncReceipts/${crypto.randomUUID()}`),{digest,createdAt:serverTimestamp(),ledger:123}));
});

it('pending registration remains atomic, creates receipt and replays it without reading protected child',async()=>{
 await env.withSecurityRulesDisabled(async ctx=>{
   await setDoc(doc(ctx.firestore(),'config/approval'),{required:true,updatedAt:1});
   await setDoc(doc(ctx.firestore(),'approvals/alice'),{status:'pending',createdAt:1});
 });
 const fs=alice(), profile='users/alice', setting='users/alice/settings/firstRun';
 const user={privacyPolicyVersion:1,firstName:'Test',lastName:'User',email:'test@example.com',businessName:'',accountMode:'household',createdAt:1,updatedAt:1};
 const group=createGroup([{path:profile,known:true,value:null},{path:setting,known:true,value:null}],
   [{path:profile,value:user},{path:setting,value:{completed:false}}]);
 await assertFails(getDoc(doc(fs,setting)));
 await commit(fs,'alice',group);
 await commit(fs,'alice',group);
 await env.withSecurityRulesDisabled(async ctx=>{
  expect((await getDoc(doc(ctx.firestore(),profile))).exists()).toBe(true);
  expect((await getDoc(doc(ctx.firestore(),setting))).data()).toEqual({completed:false});
 });
});

it('pending registration with an orphan setup record fails as a group instead of overwriting it',async()=>{
 const profile='users/alice', setting='users/alice/settings/firstRun';
 await env.withSecurityRulesDisabled(async ctx=>{
   await setDoc(doc(ctx.firestore(),'config/approval'),{required:true,updatedAt:1});
   await setDoc(doc(ctx.firestore(),'approvals/alice'),{status:'pending',createdAt:1});
   await setDoc(doc(ctx.firestore(),setting),{completed:true});
 });
 const user={privacyPolicyVersion:1,firstName:'Test',lastName:'User',email:'test@example.com',businessName:'',accountMode:'household',createdAt:1,updatedAt:1};
 const group=createGroup([{path:profile,known:true,value:null},{path:setting,known:true,value:null}],
   [{path:profile,value:user},{path:setting,value:{completed:false}}]);
 await expect(commit(alice(),'alice',group)).rejects.toThrow();
 await env.withSecurityRulesDisabled(async ctx=>{
  expect((await getDoc(doc(ctx.firestore(),profile))).exists()).toBe(false);
  expect((await getDoc(doc(ctx.firestore(),setting))).data()).toEqual({completed:true});
 });
});

it('deletionPending blocks receipt creation and reads despite a stale approved status',async()=>{
 const fs=alice(),path=`users/alice/desktopSyncReceipts/${crypto.randomUUID()}`,digest='d'.repeat(64);
 await assertSucceeds(setDoc(doc(fs,path),{digest,createdAt:serverTimestamp()}));
 await env.withSecurityRulesDisabled(async ctx=>{
  await setDoc(doc(ctx.firestore(),'approvals/alice'),{status:'approved',createdAt:1,deletionPending:true});
 });
 await assertFails(getDoc(doc(fs,path)));
 await assertFails(setDoc(doc(fs,`users/alice/desktopSyncReceipts/${crypto.randomUUID()}`),{digest,createdAt:serverTimestamp()}));
});

it('real pending two-business initial registration keeps all default categories in one atomic group',async()=>{
 await env.withSecurityRulesDisabled(async ctx=>{
   await setDoc(doc(ctx.firestore(),'config/approval'),{required:true,updatedAt:1});
   await setDoc(doc(ctx.firestore(),'approvals/alice'),{status:'pending',createdAt:1});
 });
 const prefix='users/alice';
 const settings=Object.fromEntries(Object.entries(DEFAULT_SETTINGS).filter(([key])=>key!=='annualMode'));
 const rows:{path:string;value:DocData}[]=[
  {path:prefix,value:{privacyPolicyVersion:1,firstName:'Test',lastName:'User',email:'test@example.com',businessName:'Example',accountMode:'both',createdAt:1,updatedAt:1}},
  {path:prefix+'/settings/firstRun',value:{completed:false}},
  {path:prefix+'/settings/main',value:{...settings,updatedAt:1}},
  {path:prefix+'/businessProfile/main',value:{name:'Example',createdAt:1,updatedAt:1}},
  {path:prefix+'/householdProfile/main',value:{name:'Home',createdAt:1,updatedAt:1}},
  {path:prefix+'/businesses/main',value:{id:'main',name:'Example',sortOrder:0,createdAt:1,updatedAt:1}},
  {path:prefix+'/businesses/b2',value:{id:'b2',name:'Second',sortOrder:1,createdAt:1,updatedAt:1}},
  ...[...buildDefaultCategories(1),...buildBusinessCategories(1,'b2')].map(category=>({path:prefix+'/categories/'+category.id,value:{...category}})),
 ];
 const group=createGroup(rows.map(({path})=>({path,known:true,value:null})),rows);
 await commit(alice(),'alice',group);
 await commit(alice(),'alice',group);
 await env.withSecurityRulesDisabled(async ctx=>{
  const categories=await getDocs(collection(ctx.firestore(),prefix+'/categories'));
  expect(categories.size).toBe(rows.filter(row=>row.path.includes('/categories/')).length);
  expect((await getDocs(collection(ctx.firestore(),prefix+'/businesses'))).size).toBe(2);
 });
});

it('support message creation is create-only; missing read denied but existing own receipt readable',async()=>{
 const fs=alice(),path='messages/synthetic-desktop-message',body={uid:'alice',text:'synthetic',createdAt:1};
 await assertFails(getDoc(doc(fs,path)));
 await assertSucceeds(setDoc(doc(fs,path),body));
 expect((await getDoc(doc(fs,path))).data()).toEqual(body);
 await assertFails(setDoc(doc(fs,path),{...body,text:'different'}));
 await assertFails(getDoc(doc(bob(),path)));
});
