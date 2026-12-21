import { todayIso } from '../domain/dates';
import { orderFromTransaction } from '../domain/standingOrder';
import type { Scope, StandingOrder, Transaction } from '../domain/types';
import { saveStandingOrder } from './standingOrderService';
import { saveTransaction } from './transactionService';

interface TransactionFormSave {
  uid: string;
  scope: Scope;
  transaction: Transaction;
  existingOrderId?: string;
  save?: () => Promise<void>;
  reportFailure: (message: string) => void;
}

/**
 * Queue local writes in the same order as the editor. Navigation must not await
 * the backend: when offline these promises settle only after reconnecting.
 * The two writes are intentionally still independent; atomicity is a separate change.
 */
export function queueTransactionFormSave({
  uid,
  scope,
  transaction,
  existingOrderId,
  reportFailure,
  save = () => saveTransaction(uid, scope, transaction),
}: TransactionFormSave): StandingOrder | null {
  const orderId = transaction.standingOrderId;
  const newOrder = orderId && !existingOrderId
    ? orderFromTransaction(transaction, scope, { id: orderId, now: Date.now(), today: todayIso() })
    : null;

  if (newOrder) {
    void saveStandingOrder(uid, newOrder).catch(() =>
      reportFailure('לא הצלחנו לשמור את הוראת הקבע. יש לנסות שוב.'),
    );
  }
  void save().catch(() =>
    reportFailure('לא הצלחנו לסנכרן פעולה אחרונה, והיא לא נשמרה בשרת. יש לבדוק ולהזין אותה שוב.'),
  );

  return newOrder;
}
