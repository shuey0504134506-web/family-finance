import {todayIso,addMonths} from '../domain/dates';
import {useMonthTransactions} from './useMonthTransactions';
import {rankCategories} from '../domain/categoryUsage';
import type {Space} from '../domain/spaces';
import { useEffect, useState,useMemo } from 'react';
import type { Category } from '../domain/types';
import { subscribeCategories } from '../services/categoryService';

export function useCategories(uid: string,space?:Space): { categories: Category[]; loading: boolean } {
  const [state, setState] = useState<{ categories: Category[]; loading: boolean }>({
    categories: [],
    loading: true,
  });

  useEffect(
    () =>
      subscribeCategories(
        uid,
        (categories) => setState({ categories, loading: false }),
        () => setState({ categories: [], loading: false }),
      ),
    [uid],
  );

  const month=todayIso().slice(0,7);
  const current=useMonthTransactions(uid,space?.scope??'household',month,!!space);
  const previous=useMonthTransactions(uid,space?.scope??'household',addMonths(month,-1),!!space);
  const categories=useMemo(()=>space?rankCategories(state.categories,[...current.all,...previous.all],space):state.categories,
    [state.categories,current.all,previous.all,space]);
  return {...state,categories};
}
