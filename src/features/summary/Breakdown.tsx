import { Amount } from '../../components/Amount';
import { categoryBreakdown, type LabelShare } from '../../domain/periods';

export function Breakdown({
  title,
  shares,
  nameOf,
  tone,
}: {
  title: string;
  shares: ReturnType<typeof categoryBreakdown>;
  nameOf: (id: string) => string;
  tone: 'income' | 'expense';
}) {
  if (shares.length === 0) return null;
  return (
    <section className="card">
      <h2 className="card-title">{title}</h2>
      <ul className="share-list">
        {shares.map((s) => (
          <li key={s.categoryId}>
            <div className="row-between">
              <span>{nameOf(s.categoryId)}</span>
              <span>
                <Amount agorot={s.amountAgorot} /> · {s.percent}%
              </span>
            </div>
            <div className={`share-bar share-${tone}`} aria-hidden="true">
              <div style={{ width: `${Math.max(2, s.percent)}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** פירוט הוצאות לפי תווית (צורת תשלום, בית עסק), באותו עיצוב כמו הפירוט לפי קטגוריה. */
export function LabelBreakdown({ title, shares }: { title: string; shares: LabelShare[] }) {
  if (shares.length === 0) return null;
  return (
    <section className="card">
      <h2 className="card-title">{title}</h2>
      <ul className="share-list">
        {shares.map((s) => (
          <li key={s.id}>
            <div className="row-between">
              <span>{s.label}</span>
              <span>
                <Amount agorot={s.amountAgorot} /> · {s.percent}%
              </span>
            </div>
            <div className="share-bar share-expense" aria-hidden="true">
              <div style={{ width: `${Math.max(2, s.percent)}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
