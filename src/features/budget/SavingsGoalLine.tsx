import { useState, type FormEvent } from 'react';
import { currencySymbol } from '../../domain/currency';
import { Amount } from '../../components/Amount';
import { MAX_TRANSACTION_AGOROT, parseShekelsToAgorot } from '../../domain/money';
import { SavingsBar } from './SavingsBar';
import { type Target } from './budgetPeriod';

/**
 * יעד חיסכון חודשי: סכום שרוצים לחסוך (הכנסות פחות הוצאות) בכל חודש.
 * אפשר יעד קבוע לכל החודשים, ויעד מיוחד לחודש שנבחר.
 */
export function SavingsGoalLine({
  balance,
  generalAmount,
  periodAmount,
  periodLabel,
  editing,
  onEdit,
  onCancel,
  onSave,
  onRemove,
}: {
  balance: number | 'loading' | 'error';
  generalAmount: number | null;
  periodAmount: number | null;
  periodLabel: string;
  editing: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: (target: Target, amountAgorot: number) => void;
  onRemove: (target: Target) => void;
}) {
  const effective = periodAmount ?? generalAmount;
  const [target, setTarget] = useState<Target>('general');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const amountFor = (t: Target) => (t === 'period' ? periodAmount : generalAmount);
  const fill = (t: Target) => {
    const current = amountFor(t) ?? generalAmount;
    setText(current === null ? '' : String(current / 100));
    setError('');
  };
  const open = () => {
    const initial: Target = periodAmount !== null ? 'period' : 'general';
    setTarget(initial);
    fill(initial);
    onEdit();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const amount = parseShekelsToAgorot(text);
    if (amount === null || amount <= 0 || amount > MAX_TRANSACTION_AGOROT) {
      setError('יש להזין סכום תקין גדול מאפס. לדוגמה: 2,000');
      return;
    }
    onSave(target, amount);
  };
  return (
    <section className="card budget-row" aria-label="יעד חיסכון חודשי">
      <div className="row-between">
        <strong>יעד חיסכון חודשי</strong>
        {effective !== null && <Amount agorot={effective} />}
      </div>
      {effective !== null &&
        (balance === 'loading' ? (
          <div role="status">טוען נתונים…</div>
        ) : balance === 'error' ? (
          <p role="alert">לא ניתן לחשב את החיסכון ללא נתוני העסקים.</p>
        ) : (
          <SavingsBar goal={effective} balance={balance} />
        ))}
      {periodAmount !== null && <div className="small tone-gold">יעד מיוחד לחודש זה</div>}
      {periodAmount !== null && generalAmount !== null && (
        <div className="muted small">
          היעד הקבוע לכל החודשים: <Amount agorot={generalAmount} />
        </div>
      )}
      {effective === null && <div className="muted small">הגדירו יעד כדי לעקוב אחר החיסכון כאן ובמסך הבית.</div>}
      {editing ? (
        <form className="budget-edit" onSubmit={submit} noValidate>
          <div className="segmented" role="group" aria-label="תחולת היעד">
            {(
              [
                ['general', 'לכל החודשים'],
                ['period', 'לחודש זה בלבד'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={target === value ? 'is-active' : ''}
                aria-pressed={target === value}
                onClick={() => {
                  setTarget(value);
                  fill(value);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <label htmlFor="b-savings" className="small">
            {`יעד חיסכון חודשי (${currencySymbol()})`}
          </label>
          <input
            id="b-savings"
            className={`input${error ? ' input-error' : ''}`}
            inputMode="decimal"
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {error && <div className="field-error">{error}</div>}
          <div className="budget-actions">
            <button type="submit" className="btn btn-primary">
              שמירה
            </button>
            <button type="button" className="btn btn-secondary" onClick={onCancel}>
              ביטול
            </button>
            {amountFor(target) !== null && (
              <button type="button" className="btn btn-danger-outline" onClick={() => onRemove(target)}>
                {target === 'period' ? `הסרת היעד המיוחד (${periodLabel})` : 'הסרת היעד הקבוע'}
              </button>
            )}
          </div>
        </form>
      ) : (
        <button type="button" className="link-btn" onClick={open}>
          {effective !== null ? 'שינוי יעד' : 'הגדרת יעד חיסכון'}
        </button>
      )}
    </section>
  );
}
