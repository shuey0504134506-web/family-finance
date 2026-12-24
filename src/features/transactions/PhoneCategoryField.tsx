import { CategoryBubbles } from '../../components/CategoryBubbles';
import type { Category } from '../../domain/types';

export function CategoryField({
  categories,
  value,
  change,
  income,
  businessId,
}: {
  businessId?: string;
  income: boolean;
  categories: Category[];
  value: string;
  change: (v: string) => void;
}) {
  return (
    <div className="field">
      <span>קטגוריה</span>
      <CategoryBubbles
        value={value}
        change={change}
        items={categories.filter(
          (c) =>
            c.type === (income ? 'income' : 'expense') &&
            c.active &&
            (businessId
              ? c.scope === 'business' && (c.businessId || 'main') === businessId
              : c.scope === 'household'),
        )}
      />
    </div>
  );
}
