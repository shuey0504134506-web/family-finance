import { privateStorage } from '../../services/devicePrivacy';
import { useEffect, useMemo, useState } from 'react';
import { Amount } from '../../components/Amount';
import { addMonths, formatDisplayDate, todayIso, yearMonthOfDate } from '../../domain/dates';
import {
  detectRecurring,
  firstDueDate,
  isDismissed,
  type Dismissals,
  type RecurringSuggestion,
} from '../../domain/standingOrder';
import { businessIdOf } from '../../domain/spaces';
import type { StandingOrder, Transaction } from '../../domain/types';
import { newId } from '../../services/ids';
import { linkTransactionsToOrder, subscribeTransactionsSince } from '../../services/standingOrderService';
import { useSpace } from '../spaces/SpaceRoute';
import { useSyncNotice } from '../sync/SyncNotice';

const dismissedKey = (uid: string) => `ff.standing.dismissed.v1.${uid}`;

/** דחיות שמורות במכשיר: מפתח -> חודש הדחייה. רשימה ישנה (מפתחות בלבד) נחשבת כנדחתה החודש. */
function readDismissed(uid: string, today: string): Dismissals {
  try {
    const parsed: unknown = JSON.parse(privateStorage.getItem(dismissedKey(uid)) ?? '{}');
    if (Array.isArray(parsed)) {
      const month = yearMonthOfDate(today);
      const migrated = Object.fromEntries(
        parsed.filter((x): x is string => typeof x === 'string').map((k) => [k, month]),
      );
      privateStorage.setItem(dismissedKey(uid), JSON.stringify(migrated));
      return migrated;
    }
    if (parsed && typeof parsed === 'object') {
      return Object.fromEntries(
        Object.entries(parsed).filter((e): e is [string, string] => typeof e[1] === 'string'),
      );
    }
    return {};
  } catch {
    return {};
  }
}

export function Suggestions({
  uid,
  orders,
  space,
}: {
  uid: string;
  orders: StandingOrder[];
  space: ReturnType<typeof useSpace>;
}) {
  const { reportFailure } = useSyncNotice();
  const [txs, setTxs] = useState<Transaction[]>([]);
  const today = todayIso();
  const [dismissed, setDismissed] = useState<Dismissals>(() => readDismissed(uid, today));

  useEffect(
    () =>
      subscribeTransactionsSince(uid, space.scope, `${addMonths(yearMonthOfDate(today), -6)}-01`, setTxs, () =>
        setTxs([]),
      ),
    [uid, space.scope, today],
  );

  // הזיהוי יקר יחסית, ולכן רץ אחרי שהמסך צויר ומשולבות בו כמה עדכוני נתונים רצופים (מטמון ואז שרת)
  const [detected, setDetected] = useState<RecurringSuggestion[]>([]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const mine = txs.filter((t) => space.scope === 'household' || businessIdOf(t) === space.businessId);
      setDetected(detectRecurring(mine, orders, today));
    }, 60);
    return () => window.clearTimeout(timer);
  }, [txs, orders, today, space.scope, space.businessId]);
  const suggestions = useMemo(() => detected.filter((s) => !isDismissed(dismissed, s)), [detected, dismissed]);

  const dismiss = (key: string) => {
    const next = { ...dismissed, [key]: yearMonthOfDate(today) };
    setDismissed(next);
    try {
      privateStorage.setItem(dismissedKey(uid), JSON.stringify(next));
    } catch {
      /* אחסון חסום: ההצעה תחזור בפתיחה הבאה */
    }
  };

  const accept = (s: RecurringSuggestion) => {
    const latest = s.transactions[s.transactions.length - 1];
    const now = Date.now();
    const order: StandingOrder = {
      id: newId(),
      scope: space.scope,
      ...(latest.businessId ? { businessId: latest.businessId } : {}),
      type: s.type,
      name: s.name,
      amountAgorot: latest.amountAgorot,
      ...(latest.currency ? { currency: latest.currency } : {}),
      categoryId: latest.categoryId,
      categoryName: latest.categoryName,
      paymentMethod: latest.paymentMethod,
      ...(latest.paymentLabel ? { paymentLabel: latest.paymentLabel } : {}),
      note: latest.note,
      titheStatus: latest.titheStatus,
      isTithePayment: latest.isTithePayment,
      dayOfMonth: s.dayOfMonth,
      nextDue: firstDueDate(s.dayOfMonth, latest.date, today),
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    linkTransactionsToOrder(uid, space.scope, s.transactions, order, now).catch(() =>
      reportFailure('לא הצלחנו ליצור את הוראת הקבע. יש לנסות שוב.', 'standing'),
    );
  };

  if (suggestions.length === 0) return null;
  return (
    <section className="stack" aria-label="הצעות להוראות קבע">
      <h2 className="subhead">הצעות</h2>
      {suggestions.map((s) => {
        const months = s.transactions.length;
        const kind = s.type === 'income' ? 'הכנסה קבועה' : 'הוצאה קבועה';
        return (
          <div key={s.key} className="card suggest-card">
            <p>
              {`המערכת מזהה שב-${months} החודשים האחרונים הייתה ${kind} סביב ה-${s.dayOfMonth} בחודש, אצל "${s.name}", בסכום של `}
              <Amount agorot={s.amountAgorot} />
              {'. להפוך את זה להוראת קבע?'}
            </p>
            <ul className="standing-pick-list">
              {s.transactions.map((t) => (
                <li key={t.id} className="standing-pick-text">
                  <span>{formatDisplayDate(t.date)}</span>
                  <span>{t.counterparty || t.categoryName}</span>
                  <Amount agorot={t.amountAgorot} />
                </li>
              ))}
            </ul>
            <p className="muted small">
              אם כן, כל הפעולות האלה יקבלו את אותו שם ואותה קטגוריה, והפעולה הבאה תירשם אוטומטית בתאריך החיוב.
            </p>
            <div className="dialog-actions">
              <button type="button" className="btn btn-primary" onClick={() => accept(s)}>
                כן, להפוך להוראת קבע
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => dismiss(s.key)}>
                לא, תודה
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
