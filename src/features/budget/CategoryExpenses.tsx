import { Amount } from '../../components/Amount';
import { formatDisplayDate } from '../../domain/dates';
import type { TransactionRecord } from '../../domain/types';

/** רשימת ההוצאות של קטגוריה בתקופה, נפתחת בלחיצה. הסכומים כבר אחרי המרה למטבע הראשי, כמו בניצול התקציב. */
export function CategoryExpenses({
  id,
  items,
  open,
  onToggle,
  monthly,
}: {
  id: string;
  items: readonly TransactionRecord[];
  open: boolean;
  onToggle: () => void;
  monthly: boolean;
}) {
  if (items.length === 0) return null;
  const listId = `cat-exp-${id}`;
  return (
    <div className="cat-expenses">
      <button type="button" className="link-btn" aria-expanded={open} aria-controls={listId} onClick={onToggle}>
        {open
          ? 'הסתרת ההוצאות'
          : `${monthly ? 'הצגת ההוצאות של החודש' : 'הצגת ההוצאות של השנה'} (${items.length})`}
      </button>
      {open && (
        <ul id={listId} className="cat-expense-list">
          {items.map((t) => (
            <li key={t.id} className="cat-expense-row">
              <span className="cat-expense-name">
                {t.counterparty || t.categoryName}
                <span className="cat-expense-date">{formatDisplayDate(t.date)}</span>
              </span>
              <Amount agorot={t.amountAgorot} className="tone-expense" />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
