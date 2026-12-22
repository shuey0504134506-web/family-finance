import type { Dispatch, SetStateAction } from 'react';
import { renameTransactionCategory } from '../../services/renameTransactionCategory';
import { isLocalAccount } from '../../services/localAccount';

import { useMemo, useState } from 'react';
import { CategoryChip } from '../../components/CategoryChip';
import { CategoryDialog } from '../../components/CategoryDialog';
import { Icon } from '../../components/Icon';
import { type DraftErrors, type TransactionDraft } from '../../domain/transactionInput';
import { type Space } from '../../domain/spaces';
import {
  planTransactionCategory,
  transactionCategoryNameError,
  transactionCategoryOptions,
  type CategoryOption,
} from '../../domain/transactionCategories';
import { type Transaction } from '../../domain/types';
import { useCategories } from '../../hooks/useCategories';
import { createCategory, deleteCategory, updateCategory } from '../../services/categoryService';
import { useReadyAuth } from '../auth/AuthContext';
import { useSyncNotice } from '../sync/SyncNotice';

export function useTransactionCategory(
  space: Space,
  draft: TransactionDraft,
  existing: Transaction | null,
  setDraft: Dispatch<SetStateAction<TransactionDraft>>,
) {
  const { user } = useReadyAuth();
  const { reportFailure } = useSyncNotice();
  const { categories, loading: categoriesLoading } = useCategories(user.uid, space);
  const scope = space.scope;
  const select = (categoryId: string) => setDraft((previous) => ({ ...previous, categoryId }));
  // קטגוריות שנוספו עכשיו מהטופס, כדי שיופיעו מיד גם לפני שהמנוי מתעדכן
  const [added, setAdded] = useState<CategoryOption[]>([]);
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [categoryError, setCategoryError] = useState('');

  const options = useMemo(
    () => transactionCategoryOptions(categories, space, draft.type, existing, added),
    [categories, space, draft.type, existing, added],
  );

  const [managing, setManaging] = useState<string | null>(null);
  const managed = managing ? categories.find((c) => c.id === managing) : undefined;
  const failCategory = () => reportFailure('לא הצלחנו לסנכרן את שינוי הקטגוריות. יש לנסות שוב.');

  const onAddCategory = () => {
    const action = planTransactionCategory(newCategoryName, options, categories, space, draft.type);
    switch (action.kind) {
      case 'invalid':
        return setCategoryError(action.error);
      case 'select':
        select(action.id);
        break;
      case 'reactivate': {
        const { category } = action;
        updateCategory(user.uid, category, { active: true }).catch(failCategory);
        setAdded((previous) => [...previous, { id: category.id, name: category.name }]);
        select(category.id);
        break;
      }
      case 'create': {
        const { name, sortOrder } = action;
        const { id, saved } = createCategory(user.uid, scope, draft.type, name, sortOrder, space.businessId);
        saved.catch(() => reportFailure('לא הצלחנו לסנכרן את הקטגוריה החדשה. יש לנסות שוב.'));
        setAdded((previous) => [...previous, { id, name }]);
        select(id);
        break;
      }
    }
    setNewCategoryName('');
    setCategoryError('');
    setAddingCategory(false);
  };

  const rename = (n: string) => {
    if (!managed) return;
    void renameTransactionCategory(user.uid, isLocalAccount(user), space, managed, n)
      .then(() => setAdded((previous) => previous.map((x) => (x.id === managed.id ? { ...x, name: n } : x))))
      .catch(failCategory);
  };
  const remove = () => {
    if (!managed) return;
    if (draft.categoryId === managed.id) select('');
    setAdded((previous) => previous.filter((x) => x.id !== managed.id));
    deleteCategory(user.uid, managed.id).catch(failCategory);
  };
  return {
    categories,
    categoriesLoading,
    options,
    select,
    managed,
    setManaging,
    rename,
    remove,
    space,
    addingCategory,
    setAddingCategory,
    categoryError,
    setCategoryError,
    newCategoryName,
    setNewCategoryName,
    onAddCategory,
    selectedId: draft.categoryId,
  };
}
export function TransactionCategoryField({
  model,
  errors,
}: {
  model: ReturnType<typeof useTransactionCategory>;
  errors: DraftErrors;
}) {
  const {
    categories,
    categoriesLoading,
    options,
    select,
    managed,
    setManaging,
    rename,
    remove,
    space,
    addingCategory,
    setAddingCategory,
    categoryError,
    setCategoryError,
    newCategoryName,
    setNewCategoryName,
    onAddCategory,
    selectedId,
  } = model;
  return (
    <div className="field">
      <span className="field-label" id="tx-category-label">
        קטגוריה
      </span>
      <div
        className={`chip-group${errors.category ? ' chip-group-error' : ''}`}
        role="radiogroup"
        aria-labelledby="tx-category-label"
        aria-invalid={errors.category ? true : undefined}
      >
        {categoriesLoading && options.length === 0 && <span className="muted small">טוען…</span>}
        {options.map((c) => (
          <CategoryChip
            key={c.id}
            label={c.name}
            selected={selectedId === c.id}
            onSelect={() => select(c.id)}
            onManage={categories.some((x) => x.id === c.id) ? () => setManaging(c.id) : undefined}
          />
        ))}
      </div>
      {errors.category && <div className="field-error">{errors.category}</div>}
      {managed && (
        <CategoryDialog
          name={managed.name}
          onClose={() => setManaging(null)}
          nameError={(name) => transactionCategoryNameError(name, managed, categories, space)}
          onRename={rename}
          onDelete={remove}
          deleteText="למחוק את הקטגוריה? פעולות שכבר נרשמו בה נשארות עם שמה, והתקציב שלה יימחק."
        />
      )}
      {addingCategory ? (
        <div className="inline-add">
          <input
            className={`input${categoryError ? ' input-error' : ''}`}
            aria-label="שם הקטגוריה החדשה"
            autoFocus
            value={newCategoryName}
            onChange={(e) => setNewCategoryName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onAddCategory();
              }
            }}
          />
          {categoryError && <div className="field-error">{categoryError}</div>}
          <div className="inline-add-actions">
            <button type="button" className="btn btn-primary" onClick={onAddCategory}>
              הוספה
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setAddingCategory(false);
                setCategoryError('');
              }}
            >
              ביטול
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="link-btn" onClick={() => setAddingCategory(true)}>
          <Icon name="plus" /> קטגוריה חדשה
        </button>
      )}
    </div>
  );
}
