import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Amount } from '../../components/Amount';
import { Field } from '../../components/Field';
import { currencyOf } from '../../domain/currency';
import { addMonths, formatDisplayDate, yearMonthOfDate } from '../../domain/dates';
import { parseShekelsToAgorot, MAX_TRANSACTION_AGOROT } from '../../domain/money';
import { dueDateIn, installmentCount } from '../../domain/standingOrder';
import type { StandingOrder, Transaction } from '../../domain/types';
import {
  deleteStandingOrder,
  saveStandingOrder,
  subscribeOrderTransactions,
} from '../../services/standingOrderService';
import { useSyncNotice } from '../sync/SyncNotice';

export function OrderDetails({
  uid,
  order,
  spaceKey,
  onDeleted,
}: {
  uid: string;
  order: StandingOrder;
  spaceKey: string;
  onDeleted: () => void;
}) {
  const { reportFailure } = useSyncNotice();
  const [txs, setTxs] = useState<Transaction[] | null>(null);
  const [name, setName] = useState(order.name);
  const [amountText, setAmountText] = useState(String(order.amountAgorot / 100));
  const [day, setDay] = useState(String(order.dayOfMonth));
  const [editedCount, setEditedCount] = useState<string | null>(null);
  const remaining = installmentCount(order);
  const countText = editedCount ?? (remaining === null ? '' : String(remaining));
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(
    () => subscribeOrderTransactions(uid, order.scope, order.id, setTxs, () => setTxs([])),
    [uid, order.scope, order.id],
  );

  const save = (patch: Partial<StandingOrder> = {}) => {
    const nextName = (patch.name ?? name).trim();
    const nextAmount = patch.amountAgorot ?? parseShekelsToAgorot(amountText);
    const nextDay = patch.dayOfMonth ?? Number(day);
    if (!nextName) return setError('יש להזין שם.');
    if (nextAmount === null || nextAmount <= 0 || nextAmount > MAX_TRANSACTION_AGOROT)
      return setError('הסכום אינו תקין.');
    if (!Number.isInteger(nextDay) || nextDay < 1 || nextDay > 31)
      return setError('יום החיוב חייב להיות בין 1 ל-31.');
    const count = countText.trim() ? Number(countText) : null;
    if (count !== null && (!Number.isSafeInteger(count) || count < 0 || count > 1200)) {
      return setError('מספר התשלומים העתידיים חייב להיות בין 0 ל-1200.');
    }
    const nextDueMonth = yearMonthOfDate(order.nextDue);
    const nextDue = nextDay === order.dayOfMonth ? order.nextDue : dueDateIn(nextDueMonth, nextDay);
    const { lastDueMonth, ...base } = order;
    const finalMonth =
      editedCount === null
        ? lastDueMonth
        : count === null
          ? undefined
          : addMonths(yearMonthOfDate(nextDue), count - 1);
    const finished = finalMonth !== undefined && yearMonthOfDate(nextDue) > finalMonth;
    setError('');
    const nextOrder: StandingOrder = {
      ...base,
      name: nextName,
      amountAgorot: nextAmount,
      dayOfMonth: nextDay,
      nextDue,
      active: !finished && (patch.active ?? order.active),
      ...(finalMonth === undefined ? {} : { lastDueMonth: finalMonth }),
      updatedAt: Date.now(),
    };
    saveStandingOrder(uid, nextOrder, order)
      .then(() => setEditedCount(null))
      .catch(() => reportFailure('לא הצלחנו לשמור את הוראת הקבע. יש לנסות שוב.', 'standing'));
  };

  const remove = () => {
    deleteStandingOrder(uid, order.id).catch(() =>
      reportFailure('לא הצלחנו למחוק את הוראת הקבע. יש לנסות שוב.', 'standing'),
    );
    onDeleted();
  };

  return (
    <div className="stack">
      <p className="muted small">
        {`${order.type === 'income' ? 'נכנסת' : 'יורדת'} ב-${order.dayOfMonth} לכל חודש · קטגוריה: ${order.categoryName} · `}
        {remaining === 0
          ? 'התשלומים הסתיימו'
          : order.active
            ? `החיוב הבא: ${formatDisplayDate(order.nextDue)}`
            : 'מושהית: לא נוצרות פעולות חדשות'}
      </p>
      <p>
        <strong>{txs === null ? 'טוען…' : `${txs.length} פעולות נרשמו עד היום תחת ההוראה הזו`}</strong>
      </p>

      <Field label="שם" value={name} onChange={(e) => setName(e.target.value)} />
      <Field
        label="סכום החיוב"
        inputMode="decimal"
        value={amountText}
        onChange={(e) => setAmountText(e.target.value)}
      />
      <Field
        label="יום בחודש (1 עד 31)"
        inputMode="numeric"
        value={day}
        onChange={(e) => setDay(e.target.value)}
      />
      <Field
        label="מספר תשלומים עתידיים"
        inputMode="numeric"
        value={countText}
        onChange={(e) => setEditedCount(e.target.value)}
      />
      <p className="field-hint">השארת השדה ריק מאפשרת להוראה להמשיך ללא הגבלה. האפס מפסיק תשלומים עתידיים.</p>
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      <p className="muted small">
        שינוי נוגע לפעולות החדשות בלבד. פעולות שכבר נרשמו נשארות כפי שהן ואפשר לערוך אותן בנפרד.
      </p>
      <div className="dialog-actions">
        <button type="button" className="btn btn-primary" onClick={() => save()}>
          שמירת שינויים
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => save({ active: !order.active })}>
          {order.active ? 'השהיית ההוראה' : 'חידוש ההוראה'}
        </button>
      </div>

      {txs && txs.length > 0 && (
        <>
          <h3 className="subhead">הפעולות שנרשמו</h3>
          <ul className="tx-list" aria-label="פעולות תחת הוראת הקבע">
            {txs.map((t) => (
              <li key={t.id} className="txc">
                <Link to={`/${spaceKey}/edit/${t.id}`} className="standing-tx-link">
                  <span>{formatDisplayDate(t.date)}</span>
                  <Amount agorot={t.amountAgorot} currency={currencyOf(t)} />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      {confirmDelete ? (
        <div className="dialog-actions">
          <p className="muted small">למחוק את הוראת הקבע? הפעולות שכבר נרשמו נשארות, ופשוט לא ייווצרו חדשות.</p>
          <button type="button" className="btn btn-danger-outline" onClick={remove}>
            כן, למחוק
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setConfirmDelete(false)}>
            ביטול
          </button>
        </div>
      ) : (
        <button type="button" className="link-btn" onClick={() => setConfirmDelete(true)}>
          מחיקת הוראת הקבע
        </button>
      )}
    </div>
  );
}
