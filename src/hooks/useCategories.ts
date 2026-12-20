import type { Category } from '../domain/types';
import { subscribeCategories } from '../services/categoryService';
import { useAccountSubscription } from './useAccountSubscription';

const empty: Category[] = [];

export function useCategories(uid: string): { categories: Category[]; loading: boolean; error: boolean } {
  const { data, loading, error } = useAccountSubscription(uid, subscribeCategories);
  return { categories: data ?? empty, loading, error };
}
