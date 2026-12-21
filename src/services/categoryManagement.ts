import {auth} from '../firebase/config';
import {newCategory} from '../domain/newCategory';
import {businessIdOf,inSpace,type Space} from '../domain/spaces';
import {debtCategories,type Debt} from '../domain/debt';
import {budgetDocId} from '../domain/budget';
import {catalog,editDebts,mergedBudgets,validCatalog,validChange,type Change} from '../domain/categoryManagement';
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
      const category = newCategory({
        id, name, type: kind, scope: space.scope, businessId: space.businessId,
        sortOrder: options.reduce((last,c)=>Math.max(last,c.sortOrder),-1)+1,
      }, now);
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

export {mergeHistory, splitMerge, type Merge} from './categoryMergeHistory';
