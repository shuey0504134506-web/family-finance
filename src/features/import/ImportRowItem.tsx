import { CategoryBubbles } from '../../components/CategoryBubbles';
import { Amount } from '../../components/Amount';
import { formatDisplayDate } from '../../domain/dates';
import { type ImportRow } from '../../domain/import/parse';
import { type PlannedRow, type RowChoice } from '../../domain/import/plan';
import { choiceKey, choiceText, choicesFor } from '../../domain/payment';

const MATCH_TEXT = { exact: 'כבר יובאה', likely: 'כנראה קיימת', possible: 'ייתכן שקיימת', none: '' } as const;

export function ImportRowItem({
  planned,
  choice,
  categories,
  methods,
  problem,
  onSelect,
  onCategory,
  onPayment,
  onEdit,
}: {
  planned: PlannedRow;
  choice: RowChoice;
  categories: { id: string; name: string }[];
  methods: ReturnType<typeof choicesFor>;
  problem: string | null;
  onSelect: (selected: boolean) => void;
  onCategory: (id: string) => void;
  onPayment: (key: string) => void;
  onEdit: (change: Partial<Pick<ImportRow, 'date' | 'name'>>) => void;
}) {
  const { row, match } = planned;
  const level = match.level;
  const flags = [
    row.cardLumpSum ? 'נראה כחיוב כרטיס אשראי מסכם' : '',
    row.pending ? 'טרם נקלטה' : '',
    row.refund ? 'זיכוי' : '',
    row.currency === null ? 'מטבע לא נתמך' : '',
  ].filter(Boolean);
  const mark = choice.selected && problem ? 'incomplete' : choice.selected ? 'on' : 'off';
  return (
    <li className={`imp-row imp-${mark}`}>
      <input
        type="checkbox"
        className="imp-check"
        checked={choice.selected}
        disabled={row.currency === null || level === 'exact'}
        onChange={(e) => onSelect(e.target.checked)}
        aria-label={`ייבוא ${row.name || 'שורה'}`}
      />
      <div className="imp-main">
        <div className="imp-line">
          <input
            className="input imp-name"
            aria-label="שם העסק"
            value={row.name}
            maxLength={120}
            onChange={(e) => onEdit({ name: e.target.value })}
          />
          <Amount
            agorot={row.amountAgorot}
            className={row.type === 'income' ? 'tone-income' : 'tone-expense'}
            currency={row.currency ?? undefined}
          />
        </div>
        <div className="imp-meta muted small">
          {[formatDisplayDate(row.date), row.card ? `כרטיס ${row.card}` : '', row.issuerCategory]
            .filter(Boolean)
            .join(' · ')}
        </div>
        <label className="imp-col-field">
          <span>תאריך העסקה</span>
          <input
            className="input"
            type="date"
            value={row.date}
            onChange={(e) => onEdit({ date: e.target.value })}
          />
        </label>
        {row.details && <p className="muted small">{row.details}</p>}
        {problem && <p className="field-error">{problem}</p>}
        {flags.length > 0 || level !== 'none' ? (
          <div className="imp-badges">
            {level !== 'none' ? (
              <span
                className={`imp-badge imp-badge-${level}`}
              >{`${MATCH_TEXT[level]}${level === 'exact' ? '' : ` · ${Math.round(match.probability * 100)}%`}`}</span>
            ) : null}
            {flags.map((f) => (
              <span key={f} className="imp-badge imp-badge-warn">
                {f}
              </span>
            ))}
          </div>
        ) : null}
        {match.existing && level !== 'none' ? (
          <div className="imp-dup muted small">
            {`קיימת: ${match.existing.counterparty || 'ללא שם'} · ${formatDisplayDate(match.existing.date)} · ${(match.existing.amountAgorot / 100).toFixed(2)}`}
          </div>
        ) : null}
        <div className="imp-selects">
          <CategoryBubbles compact clearable items={categories} value={choice.categoryId} change={onCategory} />
          <select aria-label="אמצעי תשלום" value={choice.paymentKey} onChange={(e) => onPayment(e.target.value)}>
            {methods.map((m) => (
              <option key={choiceKey(m)} value={choiceKey(m)}>
                {choiceText(m)}
              </option>
            ))}
          </select>
        </div>
      </div>
    </li>
  );
}
