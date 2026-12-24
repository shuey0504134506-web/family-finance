import {inSpace, type Space} from '../domain/spaces';
import type {Category} from '../domain/types';
import {transactionCategoryNameError} from '../domain/transactionCategories';
import {applyCategoryChange} from './categoryManagement';

export async function renameTransactionCategory(
  uid: string,
  local: boolean,
  space: Space,
  selected: Category,
  input: string,
): Promise<void> {
  const name = input.trim();
  if (transactionCategoryNameError(name, selected, [], space) || !inSpace(selected, space)) {
    throw Error('Invalid category change');
  }
  await applyCategoryChange(uid, local, space, {kind: selected.type, items: [selected], name});
}
