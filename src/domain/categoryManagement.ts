import {budgetDocId} from './budget';
import {currencyOf} from './currency';
import type {Budget} from './types';
import {debtCatalogForSpace as catalog, isDebtCatalog as validCatalog, type DebtCatalogEntry as DebtEntry} from './debtCategoryCatalog';
export { catalog, validCatalog, type DebtEntry };
export type Kind = ManagedCategoryKind;
export type Item = ManagedCategory;
export type Change = {kind: Kind; items: Item[]; name: string};
export const validChange = validCategoryChange;
import { debtCategories, GOODS_CATEGORY, MAX_DEBT_CATEGORY, type Debt } from './debt';
import { inSpace, type Space } from './spaces';
import type { Category, TransactionType } from './types';

export type ManagedCategoryKind = TransactionType | 'debt';
export interface ManagedCategory { id: string; name: string }
export interface CategoryChange {
  kind: ManagedCategoryKind;
  items: readonly ManagedCategory[];
  name: string;
}

export function managedDebtCategoryNames(
  space: Space, debts: readonly Debt[], preferences: { hidden: readonly string[]; added: readonly string[] }, keep?: string,
): string[] {
  const ownDebts = debts.filter(debt => inSpace(debt, space));
  return debtCategories([...ownDebts, ...preferences.added.map(category => ({ category }))], preferences.hidden, keep);
}

export function categoryNameConflict(name: string, selected: ReadonlySet<string>, all: readonly ManagedCategory[]): boolean {
  const normalized = name.toLowerCase();
  return all.some(item => !selected.has(item.id) && item.name.trim().toLowerCase() === normalized);
}

export function managedCategories(
  kind: ManagedCategoryKind,
  space: Space,
  categories: readonly Category[],
  debts: readonly Debt[],
  preferences: { hidden: readonly string[]; added: readonly string[] },
): ManagedCategory[] {
  if (kind === 'debt') {
    return managedDebtCategoryNames(space, debts, preferences).map(name => ({ id: name, name }));
  }
  // Management includes inactive categories; ordinary entry selection does not.
  return categories.filter(category => inSpace(category, space) && category.type === kind)
    .map(({ id, name }) => ({ id, name }));
}

export function validCategoryChange({ kind, items, name }: CategoryChange, all: readonly ManagedCategory[]): boolean {
  if (!name.trim() || name !== name.trim() || name.length > (kind === 'debt' ? MAX_DEBT_CATEGORY : 60)) return false;
  const selected = new Set(items.map(item => item.id));
  if (items.length > 2 || selected.size !== items.length) return false;
  if (kind === 'debt' && (name === GOODS_CATEGORY || items.some(item => item.id !== item.name || item.name === GOODS_CATEGORY))) {
    return false;
  }
  return items.every(item => all.some(current => current.id === item.id && current.name === item.name)) &&
    !categoryNameConflict(name, selected, all);
}

export function replaceCatalog(entries:DebtEntry[],next:ReturnType<typeof catalog>){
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
