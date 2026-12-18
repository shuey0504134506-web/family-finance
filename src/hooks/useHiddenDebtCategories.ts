import {useEffect,useMemo,useState} from 'react';
import {catalog,type DebtEntry} from '../domain/categoryManagement';
import {subscribeHiddenDebtCategories} from '../services/debtCategoriesService';

export function useHiddenDebtCategories(uid:string,space:string){
  const [entries,set]=useState<DebtEntry[]>();
  const [error,fail]=useState(false);
  useEffect(()=>subscribeHiddenDebtCategories(uid,v=>{set(v);fail(false);},()=>fail(true)),[uid]);
  return useMemo(()=>({...catalog(entries??[],space),loading:!entries,error}),[entries,space,error]);
}
