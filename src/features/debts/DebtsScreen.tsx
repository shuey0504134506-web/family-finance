import { useMemo, useState } from 'react';
import { Amount } from '../../components/Amount';
import { ScreenHeader } from '../../components/ScreenHeader';
import { currencyOf } from '../../domain/currency';
import { balanceAgorot, debtTotals, isGoodsDebt, isSettled, type Debt } from '../../domain/debt';
import { inSpace } from '../../domain/spaces';
import { useDebts } from '../../hooks/useDebts';
import { deleteDebt, saveDebt } from '../../services/debtService';
import { useReadyAuth } from '../auth/AuthContext';
import { useSpaces } from '../spaces/SpacesContext';
import { useSpace } from '../spaces/SpaceRoute';
import { DebtCard } from './DebtCard';
import { DebtForm } from './DebtForm';

type Filter = 'open' | 'settled';

/** חובות של המרחב הנוכחי: "אני חייב" ו"חייבים לי". ספר נפרד, לא נספר בהכנסות, בהוצאות או בתקציב. */
export function DebtsScreen() {
  const { user } = useReadyAuth();
  const space = useSpace();
  const { nameOf } = useSpaces();
  const { debts: all, loading, error } = useDebts(user.uid);
  const debts = useMemo(() => all.filter((d) => inSpace(d, space)), [all, space]);
  const [filter, setFilter] = useState<Filter>('open');
  const [editing, setEditing] = useState<Debt | 'new' | null>(null);
  const [failure, setFailure] = useState('');

  const totals = useMemo(() => debtTotals(debts), [debts]);
  const openGoods = useMemo(() => debts.filter((d) => isGoodsDebt(d) && !isSettled(d)), [debts]);
  const goodsOwe = openGoods.filter((d) => d.direction === 'owe').length;
  const goodsOwed = openGoods.length - goodsOwe;
  const visible = debts.filter((d) => (filter === 'open' ? !isSettled(d) : isSettled(d)));

  const persist = (debt: Debt, base: Debt | null, paymentOnly = false) => {
    setFailure('');
    saveDebt(user.uid, debt, base, paymentOnly).catch(() => setFailure('לא הצלחנו לשמור. יש לנסות שוב.'));
  };
  const remove = (id: string) => {
    setFailure('');
    deleteDebt(user.uid, id).catch(() => setFailure('לא הצלחנו למחוק. יש לנסות שוב.'));
  };

  return (
    <div className={`app-shell scope-${space.scope}`}>
      <ScreenHeader
        rows={visible.map((d) => [
          d.name,
          d.direction === 'owe' ? 'אני חייב' : 'חייבים לי',
          isGoodsDebt(d) ? d.note : balanceAgorot(d) / 100 + ' ' + currencyOf(d),
          d.date,
        ])}
        title={`חובות · ${nameOf(space)}`}
      />
      <main className="content lists-page" aria-busy={loading}>
        {error && (
          <div className="card error-card" role="alert">
            לא הצלחנו לטעון את החובות. יש לבדוק את החיבור ולנסות שוב.
          </div>
        )}
        {failure && (
          <div className="form-error" role="alert">
            {failure}
          </div>
        )}

        {editing ? (
          <DebtForm
            key={editing === 'new' ? 'new' : editing.id}
            initial={editing === 'new' ? null : editing}
            debts={debts}
            onCancel={() => setEditing(null)}
            onSave={(debt) => {
              persist(debt, editing === 'new' ? null : editing);
              setEditing(null);
            }}
            spaceBusinessId={space.scope === 'business' ? space.businessId : undefined}
            scope={space.scope}
          />
        ) : (
          <>
            <section className="card" aria-label="סיכום חובות">
              <h2 className="card-title">סיכום יתרות פתוחות</h2>
              {totals.length === 0 && openGoods.length === 0 ? (
                <p className="muted">אין חובות פתוחים.</p>
              ) : (
                totals.map((t) => (
                  <dl className="detail-list" key={t.currency}>
                    <div>
                      <dt>אני חייב</dt>
                      <dd>
                        <Amount
                          agorot={t.oweAgorot}
                          currency={t.currency}
                          className={t.oweAgorot > 0 ? 'tone-expense' : undefined}
                        />
                      </dd>
                    </div>
                    <div>
                      <dt>חייבים לי</dt>
                      <dd>
                        <Amount
                          agorot={t.owedAgorot}
                          currency={t.currency}
                          className={t.owedAgorot > 0 ? 'tone-income' : undefined}
                        />
                      </dd>
                    </div>
                    <div>
                      <dt>מאזן</dt>
                      <dd>
                        <Amount agorot={t.owedAgorot - t.oweAgorot} currency={t.currency} />
                      </dd>
                    </div>
                  </dl>
                ))
              )}
              {openGoods.length > 0 && (
                <dl className="detail-list">
                  <div>
                    <dt>מצרכים וחפצים שאני חייב להחזיר</dt>
                    <dd>{goodsOwe}</dd>
                  </div>
                  <div>
                    <dt>מצרכים וחפצים שחייבים לי</dt>
                    <dd>{goodsOwed}</dd>
                  </div>
                </dl>
              )}
            </section>

            <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
              הוספת חוב
            </button>

            <div className="setup-tip">
              כסף שמקבלים בהלוואה מחזירים בהמשך, ולכן הקרן והחזריה אינם הכנסה או הוצאה. בחוב כספי שאני חייב אפשר
              לצרף לוח סילוקין במקום תאריך יעד. הריבית בלוח נרשמת כהוצאה במועד התשלום עם פתיחת האפליקציה.
            </div>
            {loading ? (
              <div className="card notice-card" role="status">
                טוען…
              </div>
            ) : visible.length === 0 ? (
              <p className="muted">{filter === 'open' ? 'אין חובות פתוחים.' : 'אין חובות ששולמו או הוחזרו.'}</p>
            ) : (
              <ul className="debt-list">
                {visible.map((d) => (
                  <div id={`debt-${d.id}`} key={d.id}>
                    <DebtCard
                      debt={d}
                      onEdit={() => setEditing(d)}
                      onChange={next => persist(next, d, true)}
                      onDelete={() => remove(d.id)}
                    />
                  </div>
                ))}
              </ul>
            )}
            <button
              type="button"
              className="link-btn"
              onClick={() => setFilter(filter === 'open' ? 'settled' : 'open')}
            >
              {filter === 'open'
                ? `הצגת חובות ששולמו או הוחזרו (${debts.filter(isSettled).length})`
                : 'חזרה לחובות פתוחים'}
            </button>
          </>
        )}
      </main>
    </div>
  );
}
