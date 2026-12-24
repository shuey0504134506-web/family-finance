import {todayIso,addMonths} from '../domain/dates';
import {useRawTransactionFeed} from './useTransactionFeed';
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
  const current=useRawTransactionFeed('month',uid,space?.scope??'household',month,!!space);
  const previous=useRawTransactionFeed('month',uid,space?.scope??'household',addMonths(month,-1),!!space);
  const categories=useMemo(()=>space?rankCategories(source,[...current.records,...previous.records],space):source,
    [source,current.records,previous.records,space]);
  return {loading,error,categories};
}
