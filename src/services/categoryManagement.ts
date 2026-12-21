import {auth} from '../firebase/config';
import {DEFAULT_BUSINESS_ID,businessIdOf,inSpace,type Space} from '../domain/spaces';
import {debtCategories,type Debt} from '../domain/debt';
import {budgetDocId} from '../domain/budget';
import {replaceCatalog,catalog,editDebts,mergedBudgets,validCatalog,validChange,type Change} from '../domain/categoryManagement';
import type {Budget,Category,StandingOrder,Transaction} from '../domain/types';
import {newId} from './ids';
import {moveStore} from './moveStore';

// Discover references without a month filter, then re-read before writing. A failed
// commit leaves the categories, history, standing orders and limits unchanged.
export async function applyCategoryChange(uid:string,local:boolean,space:Space,change:Change){
  const {sdk,db}=await moveStore(local);
  const {kind,items,name}=change;
  const check=()=>{if(auth.currentUser?.uid!==uid)throw Error('account changed');};
  check();
  const ref=(table:string,id:string)=>sdk.doc(db,'users',uid,table,id);
  const list=async(table:string,categoryId?:string)=>{
    const all=sdk.collection(db,'users',uid,table);
    const snap=await sdk.getDocsFromServer(categoryId?sdk.query(all,sdk.where('categoryId','==',categoryId)):all);
    if(!local&&snap.metadata.hasPendingWrites)throw Error('pending');
    return snap.docs.map(d=>d.id);
  };
  const record={id:newId(),kind,items:items.map(({id,name})=>({id,name})),name,space:space.key};
  const ids=items.map(i=>i.id);
  const relevant=async(table:string)=>[...new Set((await Promise.all(ids.map(id=>list(table,id)))).flat())];
  if(kind==='debt'){
    const keys=await list('debts');
    return sdk.runTransaction(db,async tx=>{
      check();
      const settings=ref('settings','debtCategories');
      const entries=(await tx.get(settings)).data()?.hidden??[];
      if(!validCatalog(entries))throw Error();
      const current=catalog(entries,space.key);
      const debts=await Promise.all(keys.map(async id=>{
        const row=ref('debts',id);
        return {row,data:(await tx.get(row)).data() as Debt};
      }));
      const mine=debts.filter(d=>d.data&&inSpace(d.data,space));
      const names=debtCategories([...mine.map(d=>d.data),...current.added.map(category=>({category}))],current.hidden);
      if(!validChange(change,names.map(n=>({id:n,name:n}))))throw Error('stale');
      check();
      const updatedAt=Date.now();
      if(items.length===2)tx.set(ref('categoryMerges',record.id),{...record,at:updatedAt,before:current,
        after:catalog(editDebts(entries,space.key,change),space.key),
        debts:mine.filter(d=>ids.includes(d.data.category)).map(({data})=>({id:data.id,category:data.category,createdAt:data.createdAt}))});
      for(const {row,data} of mine)if(ids.includes(data.category))tx.set(row,{...data,category:name,updatedAt});
      tx.set(settings,{hidden:editDebts(entries,space.key,change),updatedAt});
    });
  }
  const table=space.scope==='business'?'businessTransactions':'householdTransactions';
  const [cats,history,orders,budgets]=await Promise.all([list('categories'),relevant(table),relevant('standingOrders'),
    items.length===2&&kind==='expense'?relevant('budgets'):[]]);
  if(!items.length){
    const id=newId();
    return sdk.runTransaction(db,async tx=>{
      check();
      const target=ref('categories',id);
      if((await tx.get(target)).exists())throw Error('collision');
      const existing=await Promise.all(cats.map(async key=>
        (await tx.get(ref('categories',key))).data() as Category));
      const options=existing.filter(c=>c&&inSpace(c,space)&&c.type===kind);
      if(!validChange(change,options))throw Error('stale');
      const now=Date.now();
      const category:Category={
        id,name,type:kind,scope:space.scope,active:true,isDefault:false,
        sortOrder:options.reduce((last,c)=>Math.max(last,c.sortOrder),-1)+1,
        createdAt:now,updatedAt:now,
        ...(space.scope==='business'&&space.businessId!==DEFAULT_BUSINESS_ID?{businessId:space.businessId}:{}),
      };
      check();
      tx.set(target,category);
    });
  }
  const keep=items.find(i=>i.name===name)?.id??ids[0];
  const remove=ids.find(id=>id!==keep);
  return sdk.runTransaction(db,async tx=>{
    check();
    const read=async <T,>(collection:string,keys:string[])=>Promise.all(keys.map(async id=>{
      const row=ref(collection,id);
      const data=(await tx.get(row)).data() as T&{id:string};
      if(!data||data.id!==id)throw Error('stale');
      return data;
    }));
    const [categories,transactions,standing,limits]=await Promise.all([
      read<Category>('categories',cats),read<Transaction>(table,history),
      read<StandingOrder>('standingOrders',orders),read<Budget>('budgets',budgets)]);
    const options=categories.filter(c=>inSpace(c,space)&&c.type===kind);
    if(!validChange(change,options))throw Error('stale');
    const target=options.find(c=>c.id===keep)!;
    const updatedAt=Date.now();
    const mine=limits.filter(b=>inSpace(b,space)&&ids.includes(b.categoryId));
    const combined=remove?mergedBudgets(mine,keep,remove,updatedAt):[];
    for(const b of combined){
      if(!mine.some(x=>x.id===b.id)&&(await tx.get(ref('budgets',b.id))).exists())throw Error('stale');
    }
    check();
    if(remove){
      const origin=({id,categoryId,createdAt}:Transaction|StandingOrder)=>({id,categoryId,createdAt});
      tx.set(ref('categoryMerges',record.id),{...record,at:updatedAt,keep,
        categories:options.filter(c=>ids.includes(c.id)),limits:mine,combined,
        transactions:transactions.filter(t=>t.type===kind&&ids.includes(t.categoryId)&&(space.scope==='household'||businessIdOf(t)===space.businessId)).map(origin),
        orders:standing.filter(o=>inSpace(o,space)&&o.type===kind&&ids.includes(o.categoryId)).map(origin)});
    }
    for(const t of transactions){
      if(t.type!==kind||!ids.includes(t.categoryId)||(space.scope==='business'&&businessIdOf(t)!==space.businessId))continue;
      tx.set(ref(table,t.id),{...t,categoryId:keep,categoryName:name,updatedAt});
    }
    for(const o of standing)if(inSpace(o,space)&&o.type===kind&&ids.includes(o.categoryId)){
      tx.set(ref('standingOrders',o.id),{...o,categoryId:keep,categoryName:name,updatedAt});
    }
    for(const b of combined)tx.set(ref('budgets',b.id),b);
    for(const b of mine)if(b.categoryId===remove)tx.delete(ref('budgets',budgetDocId(b.categoryId,b.period)));
    tx.set(ref('categories',keep),{...target,name,active:options.some(c=>ids.includes(c.id)&&c.active),updatedAt});
    if(remove)tx.delete(ref('categories',remove));
  });
}

type Origin=Pick<Transaction,'id'|'categoryId'|'createdAt'>;
export type Merge=Change & {id:string;space:string;at:number} & (
  {kind:'debt';before:ReturnType<typeof catalog>;after:ReturnType<typeof catalog>;debts:Pick<Debt,'id'|'category'|'createdAt'>[]}
  |{kind:'expense'|'income';keep:string;categories:Category[];limits:Budget[];combined:Budget[];transactions:Origin[];orders:Origin[]});

export async function mergeHistory(uid:string,local:boolean,space:Space){
  const {sdk,db}=await moveStore(local);
  const rows=await sdk.getDocsFromServer(sdk.collection(db,'users',uid,'categoryMerges'));
  return rows.docs.map(d=>d.data() as Merge).filter(d=>d.space===space.key).sort((a,b)=>b.at-a.at);
}

// Only restore category fields on surviving records. Preserve edits, deletions and new entries.
export async function splitMerge(uid:string,local:boolean,space:Space,id:string){
  const {sdk,db}=await moveStore(local);
  const ref=(table:string,key:string)=>{
    if(!key||key.includes('/'))throw Error('invalid key');
    return sdk.doc(db,'users',uid,table,key);
  };
  const keys=(await sdk.getDocsFromServer(sdk.collection(db,'users',uid,'categories'))).docs.map(d=>d.id);
  const check=()=>{if(auth.currentUser?.uid!==uid)throw Error('account changed');};
  await sdk.runTransaction(db,async tx=>{
    check();
    const log=ref('categoryMerges',id);
    const m=(await tx.get(log)).data() as Merge;
    if(!m||m.space!==space.key||m.id!==id)throw Error('stale');
    const updatedAt=Date.now();
    const writes:(()=>void)[]=[];
    if(m.kind==='debt'){
      const settings=ref('settings','debtCategories');
      const entries=(await tx.get(settings)).data()?.hidden;
      if(!validCatalog(entries)||m.before.space!==space.key)throw Error();
      const current=catalog(entries,space.key);
      if(JSON.stringify([current.hidden,current.added])!==JSON.stringify([m.after.hidden,m.after.added]))throw Error('changed');
      await Promise.all(m.debts.map(async origin=>{
        const row=ref('debts',origin.id);
        const d=(await tx.get(row)).data() as Debt;
        if(d&&inSpace(d,space)&&d.category===m.name&&d.createdAt===origin.createdAt)
          writes.push(()=>tx.set(row,{...d,category:origin.category,updatedAt}));
      }));
      tx.set(settings,{hidden:replaceCatalog(entries,m.before),updatedAt});
    }else{
      const cats=await Promise.all([...new Set([...keys,...m.categories.map(c=>c.id)])].map(async key=>
        (await tx.get(ref('categories',key))).data() as Category));
      const target=cats.find(c=>c?.id===m.keep);
      if(!target||target.name!==m.name||!inSpace(target,space)||target.type!==m.kind)throw Error('changed');
      for(const c of m.categories){
        if(!inSpace(c,space)||c.type!==m.kind||cats.some(x=>x&&x.id!==m.keep&&(x.id===c.id||
          (x.type===m.kind&&inSpace(x,space)&&x.name.trim().toLowerCase()===c.name.trim().toLowerCase()))))throw Error('conflict');
        writes.push(()=>tx.set(ref('categories',c.id),{...c,updatedAt}));
      }
      const table=space.scope==='business'?'businessTransactions':'householdTransactions';
      async function restore(collection:string,o:Origin){
        const row=ref(collection,o.id);
        const t=(await tx.get(row)).data() as Transaction|StandingOrder;
        if(!t||t.type!==m.kind||t.createdAt!==o.createdAt||t.categoryId!==target!.id)return;
        if('scope' in t?!inSpace(t,space):space.scope==='business'&&businessIdOf(t)!==space.businessId)return;
        const c=m.categories.find(c=>c.id===o.categoryId);
        if(c)writes.push(()=>tx.set(row,{...t,categoryId:c.id,categoryName:c.name,updatedAt}));
      }
      await Promise.all([...m.transactions.map(o=>restore(table,o)),...m.orders.map(o=>restore('standingOrders',o))]);
      for(const key of new Set([...m.combined,...m.limits].map(b=>b.id))){
        const row=ref('budgets',key);
        const live=(await tx.get(row)).data() as Budget|undefined;
        const expected=m.combined.find(b=>b.id===key);
        if(live?.amountAgorot!==expected?.amountAgorot||live?.currency!==expected?.currency||
          live?.categoryId!==expected?.categoryId||(live&&!inSpace(live,space)))throw Error('budget changed');
        const b=m.limits.find(b=>b.id===key);
        if(b&&!inSpace(b,space))throw Error();
        writes.push(()=>b?tx.set(row,{...b,updatedAt}):tx.delete(row));
      }
    }
    check();
    writes.forEach(write=>write());
    tx.delete(log);
  });
}
