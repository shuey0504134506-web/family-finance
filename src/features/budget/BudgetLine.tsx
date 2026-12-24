import { useState, type FormEvent, type ReactNode } from 'react';
import { currencySymbol } from '../../domain/currency';
import { Amount } from '../../components/Amount';
import { BUDGET_STATUS_LABELS, budgetUsage } from '../../domain/budget';
import { MAX_TRANSACTION_AGOROT, parseShekelsToAgorot } from '../../domain/money';
import { type Target } from './budgetPeriod';

/**
 * שורת תקציב (כללי או קטגוריה): סרגל ניצול, סטטוס ועריכה.
 * חודשי: אפשר לשמור "לכל החודשים" או "לחודש זה בלבד" (דורס את הקבוע).
 * שנתי: תקציב אחד לשנה.
 */
export function BudgetLine({
  id,
  title,
  bare,
  used,
  generalAmount,
  periodAmount,
  periodLabel,
  unit,
  monthsLeft,
  editing,
  onEdit,
  onCancel,
  onSave,
  onRemove,
  noBudgetText,
  extra,
}: {
  id: string;
  title: string;
  bare?: boolean;
  used: number;
  generalAmount: number | null;
  periodAmount: number | null;
  /** null = אין בחירה בין קבוע לתקופה (תקציב שנתי) */
  periodLabel: string | null;
  unit: 'חודשי' | 'שנתי';
  monthsLeft: number | null;
  editing: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: (target: Target, amountAgorot: number) => void;
  onRemove: (target: Target) => void;
  noBudgetText: string;
  extra?: ReactNode;
}) {
  const choosable = periodLabel !== null;
  const effective = periodAmount ?? generalAmount;
  const overridden = periodAmount !== null;
  const usage = effective === null ? null : budgetUsage(effective, used);
  const percent = usage?.percentUsed ?? 0;

  const [target, setTarget] = useState<Target>('general');
  const [text, setText] = useState('');
  const [error, setError] = useState('');

  const amountFor = (t: Target): number | null => (t === 'period' ? periodAmount : generalAmount);
  const open = () => {
    const initial: Target = choosable && overridden ? 'period' : 'general';
    setTarget(initial);
    const current = amountFor(initial) ?? (initial === 'period' ? generalAmount : null);
    setText(current === null ? '' : String(current / 100));
    setError('');
    onEdit();
  };
  const pickTarget = (t: Target) => {
    setTarget(t);
    const current = amountFor(t) ?? generalAmount;
    setText(current === null ? '' : String(current / 100));
    setError('');
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const amount = parseShekelsToAgorot(text);
    if (amount === null || amount <= 0 || amount > MAX_TRANSACTION_AGOROT) {
      setError('יש להזין סכום תקין גדול מאפס. לדוגמה: 1,500');
      return;
    }
    onSave(target, amount);
  };

  const remainingText =
    usage && monthsLeft !== null && usage.remainingAgorot > 0 ? (
      <div className="muted small">
        עוד {monthsLeft} חודשים בשנה: עד <Amount agorot={Math.floor(usage.remainingAgorot / monthsLeft)} /> בחודש.
      </div>
    ) : null;

  const body = (
    <>
      <div className="row-between">
        <strong>{title}</strong>
        {usage && (
          <span className={`budget-status budget-${usage.status}`}>{BUDGET_STATUS_LABELS[usage.status]}</span>
        )}
      </div>

      {overridden && choosable && <div className="small tone-gold">תקציב מיוחד לחודש זה</div>}

      {usage ? (
        <>
          <div
            className={`budget-bar budget-${usage.status}`}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(100, Math.round(percent))}
            aria-label={`ניצול תקציב ${title}`}
          >
            <div style={{ width: `${Math.min(100, percent)}%` }} />
          </div>
          <div className="row-between small">
            <span>
              נוצל <Amount agorot={usage.usedAgorot} /> מתוך <Amount agorot={usage.budgetAgorot} /> ({percent}%)
            </span>
            <span className={usage.remainingAgorot < 0 ? 'tone-expense' : 'muted'}>
              {usage.remainingAgorot < 0 ? 'חריגה של ' : 'נותר '}
              <Amount agorot={Math.abs(usage.remainingAgorot)} />
            </span>
          </div>
          {overridden && generalAmount !== null && (
            <div className="muted small">
              התקציב הקבוע לכל החודשים: <Amount agorot={generalAmount} />
            </div>
          )}
          {remainingText}
        </>
      ) : (
        <div className="muted small">
          {noBudgetText && <>{noBudgetText} </>}
          {unit === 'חודשי' ? 'הוצאות החודש' : 'הוצאות השנה'}: <Amount agorot={used} />
        </div>
      )}

      {extra}

      {editing ? (
        <form className="budget-edit" onSubmit={submit} noValidate>
          {choosable && (
            <div className="segmented" role="group" aria-label="תחולת התקציב">
              <button
                type="button"
                className={target === 'general' ? 'is-active' : ''}
                aria-pressed={target === 'general'}
                onClick={() => pickTarget('general')}
              >
                לכל החודשים
              </button>
              <button
                type="button"
                className={target === 'period' ? 'is-active' : ''}
                aria-pressed={target === 'period'}
                onClick={() => pickTarget('period')}
              >
                לחודש זה בלבד
              </button>
            </div>
          )}
          <label htmlFor={`b-${id}`} className="small">
            {`תקציב ${unit} (${currencySymbol()})`}
          </label>
          <input
            id={`b-${id}`}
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
                {!choosable
                  ? 'הסרת התקציב'
                  : target === 'period'
                    ? 'הסרת התקציב המיוחד (חזרה לקבוע)'
                    : 'הסרת התקציב הקבוע'}
              </button>
            )}
          </div>
        </form>
      ) : (
        <button type="button" className="link-btn" onClick={open}>
          {usage ? 'שינוי תקציב' : 'הגדרת תקציב'}
        </button>
      )}
    </>
  );

  return bare ? (
    body
  ) : (
    <section className="card budget-row" aria-label={title}>
      {body}
    </section>
  );
}
