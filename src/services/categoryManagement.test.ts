import {beforeEach,expect,it,vi} from 'vitest';
import {applyCategoryChange} from './categoryManagement';
import {businessSpace,HOUSEHOLD_SPACE} from '../domain/spaces';
import {catalog,validChange} from '../domain/categoryManagement';
import {buildBudgetRowsFromMap,effectiveMonthly,splitBudgets} from '../domain/budget';
import {totalsByCategory} from '../domain/summary';
import {GOODS_CATEGORY} from '../domain/debt';
import type {Category,Budget,Transaction} from '../domain/types';

const state=vi.hoisted(()=>({docs:new Map<string,Record<string,unknown>>(),abort:false}));
vi.mock('../firebase/config',()=>({auth:{currentUser:{uid:'sample'}}}));
vi.mock('./moveStore',()=>({moveStore:async()=>({db:{},sdk:{
  collection:(_:unknown,_root:string,_uid:string,name:string)=>name,
  doc:(_:unknown,_root:string,_uid:string,name:string,id:string)=>name+'/'+id,
  where:(field:string,_op:string,value:string)=>({field,value}),
  query:(name:string,w:object)=>({name,...w}),
  getDocsFromServer:async(q:string|{name:string;field:string;value:string})=>{
    const name=typeof q==='string'?q:q.name;
    return {metadata:{hasPendingWrites:false},docs:[...state.docs].filter(([p,d])=>p.startsWith(name+'/')&&
      (typeof q==='string'||d[q.field]===q.value)).map(([path])=>({id:path.split('/')[1]}))};
  },
  runTransaction:async(_:unknown,fn:(tx:object)=>Promise<void>)=>{
    const next=new Map(state.docs);
    await fn({get:async(p:string)=>({data:()=>state.docs.get(p),exists:()=>state.docs.has(p)}),
      set:(p:string,d:Record<string,unknown>)=>next.set(p,d),delete:(p:string)=>next.delete(p)});
    if(state.abort)throw Error('offline');
    state.docs=next;
  }
}})}));
const a={id:'a',name:'A'},b={id:'b',name:'B'};
const change={kind:'expense' as const,items:[a,b],name:'Both'};
const apply=(name:string)=>applyCategoryChange('sample',false,HOUSEHOLD_SPACE,{...change,name});
function rows<T>(table:string){
  return [...state.docs].filter(([k])=>k.startsWith(table+'/')).map(([,v])=>v as T);
}
beforeEach(()=>{
  state.docs.clear();state.abort=false;
  for(const item of [a,b]){
    state.docs.set('categories/'+item.id,{...item,type:'expense',scope:'household',active:true,sortOrder:4});
    for(const year of [2001,2026]){
      const id=item.id+year;
      state.docs.set('householdTransactions/'+id,{id,type:'expense',categoryId:item.id,categoryName:item.name,amountAgorot:500,year});
    }
  }
  state.docs.set('standingOrders/o',{id:'o',type:'expense',scope:'household',categoryId:'a',categoryName:'A'});
  for(const [id,amountAgorot] of [['a',2000],['b',3000],['a@2026-02',4000],['a@2026',50000],['b@2026',20000]] as const){
    const [categoryId,period]=id.split('@');
    state.docs.set('budgets/'+id,{id,categoryId,period,scope:'household',amountAgorot,createdAt:1});
  }
});
it('renames every year and standing order without changing the budget or unrelated rows',async()=>{
  const budgets=rows('budgets');
  await applyCategoryChange('sample',true,HOUSEHOLD_SPACE,{...change,items:[a],name:'New'});
  expect(rows<Transaction>('householdTransactions').map(t=>t.categoryName)).toEqual(['New','New','B','B']);
  expect(state.docs.get('standingOrders/o')?.categoryName).toBe('New');
  expect(rows('budgets')).toEqual(budgets);
  expect(buildBudgetRowsFromMap(rows<Category>('categories'),new Map(),new Map()).map(x=>x.categoryName)).toContain('New');
});
it.each(['A','B','Both'])('uses a single budget row for %s without doubling spend',async name=>{
  await apply(name);
  const budgets=rows<Budget>('budgets');
  const feb=effectiveMonthly(budgets,'household','','2026-02');
  expect(feb.categoriesTotalAgorot).toBe(7000);
  expect(effectiveMonthly(budgets,'household','','2026-03').categoriesTotalAgorot).toBe(5000);
  expect(splitBudgets(budgets,'household','','2026').categoriesTotalAgorot).toBe(70000);
  const totals=totalsByCategory(rows<Transaction>('householdTransactions'),'expense');
  expect(buildBudgetRowsFromMap(rows<Category>('categories'),feb.byCategory,totals))
    .toMatchObject([{categoryName:name,usedAgorot:2000,usage:{budgetAgorot:7000}}]);
  expect(rows<Transaction>('householdTransactions').every(t=>t.categoryName===name)).toBe(true);
});
it('scopes income to the selected business',async()=>{
  state.docs.set('categories/a',{...a,scope:'business',businessId:'second',type:'income'});
  for(const id of ['main','second'])state.docs.set('businessTransactions/'+id,{id,businessId:id,type:'income',categoryId:'a',categoryName:'A'});
  await applyCategoryChange('sample',false,businessSpace('second'),{kind:'income',items:[a],name:'Income'});
  expect(rows<Transaction>('businessTransactions').map(t=>t.categoryName)).toEqual(['A','Income']);
});
it('updates even settled debts and leaves other spaces and goods intact',async()=>{
  for(const [id,category] of [['1','A'],['2','B'],['3',GOODS_CATEGORY],['4','A']]){
    state.docs.set('debts/'+id,{id,category,scope:id==='4'?'business':'household',payments:[{amountAgorot:10}]});
  }
  await applyCategoryChange('sample',false,HOUSEHOLD_SPACE,{kind:'debt',items:[{id:'A',name:'A'},{id:'B',name:'B'}],name:'Both'});
  expect(rows<{category:string}>('debts').map(x=>x.category)).toEqual(['Both','Both',GOODS_CATEGORY,'A']);
  const hidden=state.docs.get('settings/debtCategories')?.hidden as [];
  expect(catalog(hidden,'household').added).toEqual(['Both']);
  expect(catalog(hidden,'business').hidden).toEqual([]);
});
it('rejects collisions, incompatible budgets and interrupted commits',async()=>{
  expect(validChange({...change,items:[a],name:'B'},[a,b])).toBe(false);
  state.abort=true;
  const before=structuredClone(state.docs);
  await expect(apply('Both')).rejects.toThrow('offline');
  expect(state.docs).toEqual(before);
  state.abort=false;
  state.docs.get('budgets/a')!.currency='USD';
  await expect(apply('Both')).rejects.toThrow('budget-conflict');
  expect(rows('categories')).toHaveLength(2);
});
it('adds a zero-usage expense row to the budget and rejects duplicates',async()=>{
  const add={kind:'expense' as const,items:[],name:'Food'};
  await applyCategoryChange('sample',false,HOUSEHOLD_SPACE,add);
  const categories=rows<Category>('categories');
  expect(categories.at(-1)).toMatchObject({name:'Food',active:true,sortOrder:5,scope:'household'});
  expect(buildBudgetRowsFromMap(categories,new Map(),new Map())).toContainEqual(
    expect.objectContaining({categoryName:'Food',usedAgorot:0,usage:null}));
  await expect(applyCategoryChange('sample',false,HOUSEHOLD_SPACE,{...add,name:'food'})).rejects.toThrow();
  expect(rows('categories')).toHaveLength(3);
  expect(rows('householdTransactions')).toHaveLength(4);
});
it('creates income within the chosen business and keeps debt choices without a debt',async()=>{
  const space=businessSpace('second');
  await applyCategoryChange('sample',true,space,{kind:'income',items:[],name:'A'});
  expect(rows<Category>('categories').at(-1)).toMatchObject({type:'income',scope:'business',businessId:'second',name:'A'});
  await applyCategoryChange('sample',true,space,{kind:'debt',items:[],name:'Loan'});
  const entries=state.docs.get('settings/debtCategories')?.hidden as [];
  expect(catalog(entries,space.key).added).toEqual(['Loan']);
  expect(catalog(entries,'household').added).toEqual([]);
  expect(rows('debts')).toHaveLength(0);
  await expect(applyCategoryChange('sample',true,space,{kind:'debt',items:[],name:GOODS_CATEGORY})).rejects.toThrow();
});

it('splits a merge without reverting newer amounts, deleted rows or later entries', async () => {
  const {splitMerge}=await import('./categoryManagement');
  await apply('Both');
  const [{id}]=rows<{id:string}>('categoryMerges');
  state.docs.get('householdTransactions/b2026')!.amountAgorot=750;
  state.docs.delete('householdTransactions/a2001');
  state.docs.set('householdTransactions/later',{categoryId:'a',categoryName:'Both'});
  await expect(splitMerge('sample',true,businessSpace('second'),id)).rejects.toThrow();
  await splitMerge('sample',true,HOUSEHOLD_SPACE,id);
  expect(state.docs.get('householdTransactions/b2026')).toMatchObject({categoryId:'b',categoryName:'B',amountAgorot:750});
  expect(state.docs.has('householdTransactions/a2001')).toBe(false);
  expect(state.docs.get('householdTransactions/later')).toEqual({categoryId:'a',categoryName:'Both'});
  expect(state.docs.get('budgets/a@2026-02')?.amountAgorot).toBe(4000);
  expect(state.docs.get('budgets/b@2026')?.amountAgorot).toBe(20000);
  expect(rows('categoryMerges')).toHaveLength(0);
  await expect(splitMerge('sample',true,HOUSEHOLD_SPACE,id)).rejects.toThrow();
});

it('blocks history access, changes and undo when the active account differs', async () => {
  const {mergeHistory,splitMerge}=await import('./categoryManagement');
  const snapshot=structuredClone(state.docs);
  await expect(mergeHistory('other',false,HOUSEHOLD_SPACE)).rejects.toThrow('account changed');
  await expect(applyCategoryChange('other',false,HOUSEHOLD_SPACE,change)).rejects.toThrow('account changed');
  await expect(splitMerge('other',false,HOUSEHOLD_SPACE,'record')).rejects.toThrow('account changed');
  expect(state.docs).toEqual(snapshot);
});

it('does not interpret a nested path as a merge record id', async () => {
  const {splitMerge}=await import('./categoryManagement');
  await expect(splitMerge('sample',false,HOUSEHOLD_SPACE,'record/sub/id')).rejects.toThrow('invalid key');
});
