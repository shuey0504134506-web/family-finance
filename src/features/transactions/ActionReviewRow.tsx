import { CategoryBubbles } from '../../components/CategoryBubbles';
import { Amount } from '../../components/Amount';
import { tr } from '../../i18n/translate';
import { formatDisplayDate } from '../../domain/dates';
import { CURRENCY_CODES, isCurrencyCode } from '../../domain/currency';
import type { Category, TransactionType } from '../../domain/types';
import { REMIND_LABELS, type RemindMode } from '../../domain/tasks';
import { GOODS_CATEGORY } from '../../domain/debt';
import { parseShekelsToAgorot } from '../../domain/money';
import { validActionRow, type Row } from '../../domain/aiActionRows';

const typeLabels = {
  transaction: 'פעולה',
  standing: 'הוראת קבע',
  task: 'משימה',
  shopping: 'פריט קנייה',
  debt: 'חוב',
};
const moneyRow = (row: Row) => row.kind === 'transaction' || row.kind === 'standing' || row.kind === 'debt';
const goodsRow = (row: Row) => row.kind === 'debt' && row.debtCategory === GOODS_CATEGORY;

export function ActionReviewRow({
  row,
  i,
  editedId,
  setEditedId,
  saving,
  update,
  remove,
  available,
  debtChoices,
  payments,
}: {
  row: Row;
  i: number;
  editedId: string | null;
  setEditedId: (id: string | null) => void;
  saving: boolean;
  update: (id: string, patch: Partial<Row>) => void;
  remove: (id: string) => void;
  available: Category[];
  debtChoices: string[];
  payments: { type: TransactionType; key: string; name: string }[];
}) {
  const complete = validActionRow(row, available, payments);
  const amount = moneyRow(row) && !goodsRow(row) ? parseShekelsToAgorot(row.amountText) : null;
  const category = available.find((c) => c.id === row.categoryId && c.type === row.type);
  const payment = payments.find(
    (p) => p.type === (row.kind === 'debt' ? 'expense' : row.type) && p.key === row.payment,
  );
  const label = row.kind === 'transaction' ? (row.type === 'income' ? 'הכנסה' : 'הוצאה') : typeLabels[row.kind];
  const title = (moneyRow(row) ? row.counterparty : row.title).trim() || tr(label);
  return (
    <li className="txc ai-action-review-row">
      <div className="txc-top">
        <div className="txc-head">
          <strong className="txc-title" dir="auto" translate="no">
            {title}
          </strong>
          <span className="txc-date">{row.date ? formatDisplayDate(row.date) : ''}</span>
        </div>
      </div>
      <div className="txc-mid">
        <span className="txc-chips">
          <span className="txc-chip">{label}</span>
          {category && (
            <span className="txc-chip" translate="no">
              {category.name}
            </span>
          )}
          {payment && <span className="txc-chip">{payment.name}</span>}
        </span>
        {amount !== null && isCurrencyCode(row.currency) && (
          <Amount
            agorot={amount}
            currency={row.currency}
            className={row.kind !== 'debt' && row.type === 'income' ? 'tone-income' : 'tone-expense'}
          />
        )}
      </div>
      {!complete && (
        <p className="field-error">
          {moneyRow(row) ? 'יש להשלים את השדות החסרים לפני השמירה.' : 'יש להשלים את פרטי הפעולה.'}
        </p>
      )}
      <div className="ai-action-row-controls">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={saving}
          aria-label={`${tr(editedId === row.id ? 'סיום עריכה' : 'עריכת פעולה')} ${i + 1}`}
          aria-expanded={editedId === row.id}
          onClick={() => setEditedId(editedId === row.id ? null : row.id)}
        >
          {editedId === row.id ? 'סיום עריכה' : 'עריכת פעולה'}
        </button>
        <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => remove(row.id)}>
          הסרת פעולה
        </button>
      </div>
      {editedId === row.id && (
        <fieldset className="stack ai-action-fields" disabled={saving}>
          {row.kind === 'task' || row.kind === 'shopping' ? (
            <>
              <label>
                תיאור
                <input
                  className="input"
                  value={row.title}
                  maxLength={row.kind === 'task' ? 200 : 120}
                  onChange={(e) => update(row.id, { title: e.target.value })}
                />
              </label>
              {row.kind === 'task' && (
                <>
                  <label>
                    תזכורת
                    <select
                      className="input"
                      value={row.remind}
                      onChange={(e) => update(row.id, { remind: e.target.value as RemindMode })}
                    >
                      {Object.entries(REMIND_LABELS).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {row.remind === 'date' && (
                    <label>
                      תאריך
                      <input
                        className="input"
                        type="date"
                        value={row.remindDate}
                        onChange={(e) => update(row.id, { remindDate: e.target.value })}
                      />
                    </label>
                  )}
                </>
              )}
            </>
          ) : (
            <>
              {row.kind === 'debt' ? (
                <label>
                  כיוון החוב
                  <select
                    className="input"
                    value={row.direction}
                    onChange={(e) => update(row.id, { direction: e.target.value as Row['direction'] })}
                  >
                    <option value="">בחר כיוון</option>
                    <option value="owe">אני חייב</option>
                    <option value="owed">חייבים לי</option>
                  </select>
                </label>
              ) : (
                <label>
                  {tr('סוג פעולה')}
                  <select
                    className="input"
                    value={row.type}
                    onChange={(e) =>
                      update(row.id, {
                        type: e.target.value as TransactionType,
                        categoryId: '',
                        payment: '',
                      })
                    }
                  >
                    <option value="expense">הוצאה</option>
                    <option value="income">הכנסה</option>
                  </select>
                </label>
              )}
              {row.kind === 'debt' && (
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={goodsRow(row)}
                    onChange={(e) => update(row.id, { debtCategory: e.target.checked ? GOODS_CATEGORY : '' })}
                  />
                  חוב במצרכים או בחפצים
                </label>
              )}
              {!goodsRow(row) && (
                <>
                  <label>
                    סכום
                    <input
                      className="input"
                      inputMode="decimal"
                      value={row.amountText}
                      onChange={(e) => update(row.id, { amountText: e.target.value })}
                    />
                  </label>
                  <label>
                    מטבע
                    <select
                      className="input"
                      value={row.currency}
                      onChange={(e) => update(row.id, { currency: e.target.value })}
                    >
                      <option value="">בחר מטבע</option>
                      {CURRENCY_CODES.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              <label>
                תאריך
                <input
                  className="input"
                  type="date"
                  value={row.date}
                  onChange={(e) => update(row.id, { date: e.target.value })}
                />
              </label>
              <label>
                שם
                <input
                  className="input"
                  value={row.counterparty}
                  maxLength={120}
                  onChange={(e) => update(row.id, { counterparty: e.target.value })}
                />
              </label>
              {row.kind === 'debt' ? (
                <>
                  <label>
                    קטגוריה
                    <input
                      className="input"
                      maxLength={40}
                      value={row.debtCategory}
                      onChange={(e) => update(row.id, { debtCategory: e.target.value })}
                    />
                  </label>
                  <CategoryBubbles
                    items={debtChoices.map((name) => ({ id: name, name }))}
                    value={row.debtCategory}
                    change={(debtCategory) => update(row.id, { debtCategory })}
                  />
                  <label>
                    תאריך יעד
                    <input
                      className="input"
                      type="date"
                      value={row.dueDate}
                      onChange={(e) => update(row.id, { dueDate: e.target.value })}
                    />
                  </label>
                </>
              ) : (
                <CategoryBubbles
                  items={available.filter((c) => c.type === row.type)}
                  value={row.categoryId}
                  change={(categoryId) => update(row.id, { categoryId })}
                />
              )}
              {!goodsRow(row) && (
                <label>
                  אמצעי תשלום
                  <select
                    className="input"
                    value={row.payment}
                    onChange={(e) => update(row.id, { payment: e.target.value })}
                  >
                    <option value="">בחר אמצעי תשלום</option>
                    {payments
                      .filter((p) => p.type === (row.kind === 'debt' ? 'expense' : row.type))
                      .map((p) => (
                        <option key={p.key} value={p.key}>
                          {p.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <label>
                הערה
                <input
                  className="input"
                  value={row.note}
                  maxLength={1000}
                  onChange={(e) => update(row.id, { note: e.target.value })}
                />
              </label>
              {row.kind !== 'debt' &&
                (row.type === 'income' ? (
                  <label>
                    מעשרות
                    <select
                      className="input"
                      value={row.titheStatus}
                      onChange={(e) => update(row.id, { titheStatus: e.target.value as Row['titheStatus'] })}
                    >
                      <option value="liable">חייב במעשר</option>
                      <option value="exempt">פטור ממעשר</option>
                    </select>
                  </label>
                ) : (
                  <label>
                    <input
                      type="checkbox"
                      checked={row.isTithePayment}
                      onChange={(e) => update(row.id, { isTithePayment: e.target.checked })}
                    />{' '}
                    תשלום מעשר
                  </label>
                ))}
              {row.kind === 'standing' && (
                <p className="small">הפעולה תחזור אוטומטית מדי חודש החל מהתאריך שנבחר.</p>
              )}
            </>
          )}
          {row.evidence && (
            <p className="muted small" dir="auto" translate="no">
              {row.evidence}
            </p>
          )}
        </fieldset>
      )}
    </li>
  );
}
