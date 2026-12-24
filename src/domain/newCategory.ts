import type {Category} from './types';
import {DEFAULT_BUSINESS_ID} from './spaces';

/** Both creation paths must omit businessId for legacy first-business data. */
export function newCategory(
  {id, scope, type, name, sortOrder, businessId}: Pick<Category, 'id'|'scope'|'type'|'name'|'sortOrder'|'businessId'>,
  now: number,
): Category {
  return {
    id,
    scope,
    type,
    name: name.trim(),
    active: true,
    isDefault: false,
    sortOrder,
    createdAt: now,
    updatedAt: now,
    ...(scope === 'business' && businessId && businessId !== DEFAULT_BUSINESS_ID ? { businessId } : {}),
  };
}
