import {budgetDocId} from './budget';
import {currencyOf} from './currency';
import {GOODS_CATEGORY, MAX_HIDDEN_DEBT_CATEGORIES} from './debt';
import type {Budget,TransactionType} from './types';

export type Kind=TransactionType|'debt';
export type Item={id:string;name:string};
// No source means create, one means rename, two means merge.
export type Change={kind:Kind;items:Item[];name:string};
export function validChange({items,kind,name}:Change,all:Item[]){
  return !!name.trim() && name===name.trim() && name.length<=(kind==='debt'?40:60)
    && items.length<=2 && new Set(items.map(x=>x.id)).size===items.length
    && (kind!=='debt'||(name!==GOODS_CATEGORY&&items.every(x=>x.id===x.name&&x.name!==GOODS_CATEGORY)))
    && items.every(x=>all.some(y=>x.id===y.id&&x.name===y.name))
    && !all.some(x=>!items.some(y=>y.id===x.id)&&x.name.trim().toLowerCase()===name.toLowerCase());
}

// Keep legacy global exclusions. A scoped entry overrides them only for that space.
type Catalog={space:string;hidden:string[];added:string[]};
export type DebtEntry=string|Catalog;
function label(x:unknown):x is string{return typeof x==='string'&&!!x.trim()&&x.length<=60;}
export function validCatalog(v:unknown):v is DebtEntry[]{
  return Array.isArray(v)&&v.length<=MAX_HIDDEN_DEBT_CATEGORIES&&v.every(x=>label(x)||
    (x&&typeof x==='object'&&typeof x.space==='string'&&x.space.length<=150&&
     Object.keys(x).length===3&&[x.hidden,x.added].every(a=>Array.isArray(a)&&a.length<=500&&a.every(label))));
}
export function catalog(entries:DebtEntry[],space:string):Catalog{
  return entries.find((x):x is Catalog=>typeof x!=='string'&&x.space===space)
    ??{space,hidden:entries.filter(label),added:[]};
}
export function replaceCatalog(entries:DebtEntry[],next:Catalog){
  const result=[...entries.filter(x=>typeof x==='string'||x.space!==next.space),next];
  if(!validCatalog(result))throw Error('catalog capacity');
  return result;
}
export function editDebts(entries:DebtEntry[],space:string,{items,name}:Change){
  const old=catalog(entries,space);
  const names=items.map(x=>x.name);
  return replaceCatalog(entries,{space,
    hidden:[...new Set([...old.hidden,...names])].filter(x=>x!==name),
    added:[...old.added.filter(x=>!names.includes(x)&&x!==name),name]});
}

// A monthly override replaces only its own category's regular amount.
export function mergedBudgets(rows:Budget[],keep:string,remove:string,now:number){
  const byId=new Map(rows.map(row=>[row.id,row]));
  const result:Budget[]=[];
  for(const period of new Set(rows.map(row=>row.period))){
    const id=budgetDocId(keep,period);
    const existing=byId.get(id);
    const parts=[keep,remove].map(key=>byId.get(budgetDocId(key,period))??
      (period?.length===7?byId.get(key):undefined)).filter((x):x is Budget=>!!x);
    const amountAgorot=parts.reduce((a,b)=>a+b.amountAgorot,0);
    if(new Set(parts.map(currencyOf)).size>1||amountAgorot>100000000000)throw Error('budget-conflict');
    const template=existing??byId.get(budgetDocId(remove,period))!;
    result.push({...template,id,categoryId:keep,amountAgorot,updatedAt:now});
  }
  return result;
}
