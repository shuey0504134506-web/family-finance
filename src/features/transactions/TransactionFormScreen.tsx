import { useEffect, useMemo, useState } from 'react';
import { defaultsKey, readFormDefaults } from '../../services/formDefaults';
import { getCurrency } from '../../domain/currency';
import { Navigate, useParams } from 'react-router-dom';
import { ScreenHeader } from '../../components/ScreenHeader';
import { todayIso } from '../../domain/dates';
import { draftFromTransaction, type TransactionDraft } from '../../domain/transactionInput';
import { businessIdOf, type Space } from '../../domain/spaces';
import { type Transaction, type TransactionType } from '../../domain/types';
import { newId } from '../../services/ids';
import { getTransaction } from '../../services/transactionService';
import { useReadyAuth } from '../auth/AuthContext';
import { useMonth } from '../month/MonthContext';
import { useSpace } from '../spaces/SpaceRoute';
import { TransactionForm } from './TransactionForm';

const isType = (value: string | undefined): value is TransactionType => value === 'income' || value === 'expense';

/** הוספה: /:scope/add/:type  |  עריכה: /:scope/edit/:id */
export function TransactionFormScreen({ mode }: { mode: 'add' | 'edit' }) {
  const params = useParams();
  const space = useSpace();

  if (mode === 'add') {
    if (!isType(params.type)) return <Navigate to={`/${space.key}`} replace />;
    return <AddLoader space={space} type={params.type} />;
  }
  if (!params.id) return <Navigate to={`/${space.key}`} replace />;
  return <EditLoader space={space} id={params.id} />;
}

function AddLoader({ space, type }: { space: Space; type: TransactionType }) {
  const month = useMonth();
  // המזהה נוצר פעם אחת בפתיחת הטופס: לחיצה כפולה או ניסיון חוזר לא יוצרים כפילות.
  const [id] = useState(newId);
  const formDefault = useMemo(() => readFormDefaults()[defaultsKey(space.scope, type)] ?? {}, [space.scope, type]);
  const initial = useMemo<TransactionDraft>(
    () => ({
      type,
      amountText: '',
      date: month.selected === month.current ? todayIso() : `${month.selected}-01`,
      counterparty: '',
      categoryId: '',
      paymentMethod: formDefault.payment?.method ?? 'cash',
      paymentLabel: formDefault.payment?.label ?? '',
      note: '',
      titheStatus: 'liable',
      isTithePayment: false,
      currency: formDefault.currency ?? getCurrency(),
    }),
    // ערכי ברירת המחדל נקבעים פעם אחת בפתיחה. שינוי חודש בזמן הקלדה לא יאפס את הטופס.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  return <TransactionForm space={space} id={id} initial={initial} existing={null} />;
}

function EditLoader({ space, id }: { space: Space; id: string }) {
  const { user } = useReadyAuth();
  const [state, setState] = useState<
    { kind: 'loading' } | { kind: 'missing' } | { kind: 'error' } | { kind: 'ready'; tx: Transaction }
  >({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    getTransaction(user.uid, space.scope, id)
      .then((tx) => {
        // פעולה של עסק אחר אינה נפתחת מתוך עסק זה (היא הייתה "עוברת" אליו בשמירה).
        const mine = tx && (space.scope === 'household' || businessIdOf(tx) === space.businessId);
        if (!cancelled) setState(tx && mine ? { kind: 'ready', tx } : { kind: 'missing' });
      })
      .catch(() => {
        if (!cancelled) setState({ kind: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [user.uid, space.scope, space.businessId, id]);

  if (state.kind === 'loading') {
    return (
      <div className="app-shell">
        <ScreenHeader title="עריכת פעולה" />
        <main className="content">
          <div className="card notice-card" role="status">
            טוען…
          </div>
        </main>
      </div>
    );
  }
  if (state.kind !== 'ready') {
    return (
      <div className="app-shell">
        <ScreenHeader title="עריכת פעולה" />
        <main className="content">
          <div className="card error-card" role="alert">
            {state.kind === 'missing'
              ? 'הפעולה לא נמצאה. ייתכן שנמחקה.'
              : 'לא הצלחנו לטעון את הפעולה. יש לבדוק את החיבור ולנסות שוב.'}
          </div>
        </main>
      </div>
    );
  }
  return (
    <TransactionForm space={space} id={state.tx.id} initial={draftFromTransaction(state.tx)} existing={state.tx} />
  );
}
