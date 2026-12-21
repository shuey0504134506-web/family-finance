import {todayIso,addMonths} from '../domain/dates';
import {useMonthTransactions} from './useMonthTransactions';
import {rankCategories} from '../domain/categoryUsage';
import type {Space} from '../domain/spaces';
import {useMemo} from 'react';
import type { Category } from '../domain/types';
import { subscribeCategories } from '../services/categoryService';
import { useAccountSubscription } from './useAccountSubscription';

const empty: Category[] = [];

export function useCategories(uid: string, space?: Space): { categories: Category[]; loading: boolean; error: boolean } {
  const { data, loading, error } = useAccountSubscription(uid, subscribeCategories);
  const source=data ?? empty;
  const month=todayIso().slice(0,7);
  const current=useMonthTransactions(uid,space?.scope??'household',month,!!space);
  const previous=useMonthTransactions(uid,space?.scope??'household',addMonths(month,-1),!!space);
  const categories=useMemo(()=>space?rankCategories(source,[...current.all,...previous.all],space):source,
    [source,current.all,previous.all,space]);
  return {loading,error,categories};
}
