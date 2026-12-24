import { repaymentProgress } from '../../domain/repayment';
import { PencilIcon, TrashIcon } from '../../components/icons';
import { useState, type FormEvent } from 'react';
import { Amount } from '../../components/Amount';
import { Field } from '../../components/Field';
import { CURRENCY_SYMBOLS, currencyOf } from '../../domain/currency';
import {
  balanceAgorot,
  GOODS_AGOROT,
  GOODS_CATEGORY,
  isGoodsDebt,
  isSettled,
  paidAgorot,
  validatePayment,
  type Debt,
} from '../../domain/debt';
import { formatDisplayDate, todayIso } from '../../domain/dates';
import { parseShekelsToAgorot } from '../../domain/money';
import { paymentLabelOf } from '../../domain/payment';
import { newId } from '../../services/ids';

export function DebtCard({
  debt,
  onEdit,
  onChange,
  onDelete,
}: {
  debt: Debt;
  onEdit: () => void;
  onChange: (debt: Debt) => void;
  onDelete: () => void;
}) {
  const [paying, setPaying] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [amountText, setAmountText] = useState('');
  const [date, setDate] = useState(todayIso());
  const [error, setError] = useState('');
  const code = currencyOf(debt);
  const balance = balanceAgorot(debt);
  const { plan, paidInterest, future, nextDue, total } = repaymentProgress(debt, balance, todayIso());
  const tone = debt.direction === 'owe' ? 'tone-expense' : 'tone-income';

  const addPayment = (e: FormEvent) => {
    e.preventDefault();
    const amount = parseShekelsToAgorot(amountText);
    const problem = validatePayment(debt, amount, date);
    if (problem || amount === null) return setError(problem ?? '');
    onChange({
      ...debt,
      payments: [...debt.payments, { id: newId(), amountAgorot: amount, date }],
      updatedAt: Date.now(),
    });
    setPaying(false);
    setAmountText('');
    setError('');
  };

  const removePayment = (id: string) =>
    onChange({ ...debt, payments: debt.payments.filter((p) => p.id !== id), updatedAt: Date.now() });

  if (isGoodsDebt(debt)) {
    const returned = isSettled(debt);
    const toggleReturned = () =>
      onChange({
        ...debt,
        payments: returned ? [] : [{ id: newId(), amountAgorot: GOODS_AGOROT, date: todayIso() }],
        updatedAt: Date.now(),
      });
    return (
      <li className="card debt-card">
        <div className="row-between">
          <strong>{debt.name}</strong>
          <span className={`chip ${debt.direction === 'owe' ? 'tone-expense' : 'tone-income'}`}>
            {debt.direction === 'owe' ? 'אני חייב' : 'חייבים לי'}
          </span>
        </div>
        <strong className={tone}>{debt.note}</strong>
        <div className="muted small">
          {GOODS_CATEGORY} · {formatDisplayDate(debt.date)}
          {debt.dueDate ? ` · יעד ${formatDisplayDate(debt.dueDate)}` : ''}
          {returned && debt.payments[0] ? ` · הוחזר ${formatDisplayDate(debt.payments[0].date)}` : ''}
        </div>
        {confirming ? (
          <div className="delete-confirm" role="alert">
            <span>{`למחוק את החוב: ${debt.name} · ${formatDisplayDate(debt.date)}?`}</span>
            <button type="button" className="btn btn-danger" onClick={onDelete}>
              כן, למחוק
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setConfirming(false)}>
              ביטול
            </button>
          </div>
        ) : (
          <div className="form-actions">
            <button
              type="button"
              className={returned ? 'btn btn-secondary' : 'btn btn-primary'}
              onClick={toggleReturned}
            >
              {returned ? 'ביטול ההחזרה' : 'סימון כהוחזר'}
            </button>
            <button type="button" className="txc-icon" aria-label={`עריכת חוב ${debt.name}`} onClick={onEdit}>
              <PencilIcon />
            </button>
            <button
              type="button"
              className="txc-icon"
              aria-label={`מחיקת חוב: ${debt.name} · ${formatDisplayDate(debt.date)}`}
              onClick={() => setConfirming(true)}
            >
              <TrashIcon />
            </button>
          </div>
        )}
      </li>
    );
  }

  return (
    <li className="card debt-card">
      <div className="row-between">
        <strong>{debt.name}</strong>
        <span className={`chip ${debt.direction === 'owe' ? 'tone-expense' : 'tone-income'}`}>
          {debt.direction === 'owe' ? 'אני חייב' : 'חייבים לי'}
        </span>
      </div>
      <div className="muted small">
        {debt.category} · {paymentLabelOf(debt)} · {formatDisplayDate(debt.date)}
        {debt.dueDate ? ` · יעד ${formatDisplayDate(debt.dueDate)}` : ''}
      </div>
      <dl className="detail-list">
        <div>
          <dt>סכום מקורי</dt>
          <dd>
            <Amount agorot={debt.amountAgorot} currency={code} />
          </dd>
        </div>
        <div>
          <dt>שולם</dt>
          <dd>
            <Amount agorot={paidAgorot(debt)} currency={code} />
          </dd>
        </div>
        <div>
          <dt>יתרה</dt>
          <dd className={tone}>
            <Amount agorot={Math.max(0, balance)} currency={code} />
          </dd>
        </div>
      </dl>
      {(plan.length > 0 || paidAgorot(debt) > 0) && (
        <div className="stack">
          <progress
            style={{ width: '100%', accentColor: 'var(--business)' }}
            aria-label="התקדמות פירעון"
            max={total}
            value={paidAgorot(debt) + paidInterest}
          />
          <small>
            שולם <Amount agorot={paidAgorot(debt) + paidInterest} currency={code} /> מתוך{' '}
            <Amount agorot={total} currency={code} /> {plan.length > 0 ? 'כולל ריבית' : ''} · נותר{' '}
            <Amount agorot={total - paidAgorot(debt) - paidInterest} currency={code} />
          </small>
          {future.length > 0 && (
            <small>
              בחודש הבא צפוי לרדת <Amount agorot={nextDue} currency={code} />
            </small>
          )}
        </div>
      )}
      {debt.note && <p className="muted small">{debt.note}</p>}

      {debt.payments.length > 0 && (
        <ul className="tithe-months" aria-label="היסטוריית תשלומים">
          {debt.payments.map((p) => (
            <li key={p.id}>
              <span>{formatDisplayDate(p.date)}</span>
              <span>
                <Amount agorot={p.amountAgorot} currency={code} />{' '}
                <button
                  type="button"
                  hidden={!!plan.length}
                  className="link-btn"
                  aria-label={`מחיקת תשלום: ${debt.name} · ${formatDisplayDate(p.date)} · ${p.amountAgorot / 100}`}
                  onClick={() => removePayment(p.id)}
                >
                  <TrashIcon />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {paying ? (
        <form onSubmit={addPayment} noValidate className="stack">
          <Field
            label={`סכום התשלום (${CURRENCY_SYMBOLS[code]})`}
            inputMode="decimal"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
          />
          <Field label="תאריך" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          <div className="form-actions">
            <button type="submit" className="btn btn-primary">
              שמירת תשלום
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setPaying(false)}>
              ביטול
            </button>
          </div>
        </form>
      ) : confirming ? (
        <div className="delete-confirm" role="alert">
          <span>{`למחוק את החוב והיסטוריית התשלומים שלו: ${debt.name} · ${formatDisplayDate(debt.date)}?`}</span>
          <button type="button" className="btn btn-danger" onClick={onDelete}>
            כן, למחוק
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setConfirming(false)}>
            ביטול
          </button>
        </div>
      ) : (
        <div className="form-actions">
          {balance > 0 && !!plan.length && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={future.some((r) => r.date <= todayIso())}
              onClick={() => {
                if (window.confirm('לרשום פירעון של יתרת הקרן ולהעביר לארכיון? ריבית עתידית ועמלות לא יירשמו.'))
                  onChange({
                    ...debt,
                    payments: [...debt.payments, { id: newId(), date: todayIso(), amountAgorot: balance }],
                    updatedAt: Date.now(),
                  });
              }}
            >
              פירעון מלא
            </button>
          )}
          {balance > 0 && !plan.length && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setAmountText(String(balance / 100));
                setPaying(true);
              }}
            >
              רישום תשלום
            </button>
          )}
          <button type="button" className="txc-icon" aria-label={`עריכת חוב ${debt.name}`} onClick={onEdit}>
            <PencilIcon />
          </button>
          <button
            type="button"
            className="txc-icon"
            aria-label={`מחיקת חוב: ${debt.name} · ${formatDisplayDate(debt.date)}`}
            onClick={() => setConfirming(true)}
          >
            <TrashIcon />
          </button>
        </div>
      )}
    </li>
  );
}
