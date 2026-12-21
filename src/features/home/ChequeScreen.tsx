import { currencyOf } from '../../domain/currency';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { useCheques, useMode } from '../../hooks/useCheques';
import { settle } from '../../services/cheques';
import { isLocalAccount } from '../../services/localAccount';
import { useReadyAuth } from '../auth/AuthContext';
import { useSpace } from '../spaces/SpaceRoute';
import { useSpaces } from '../spaces/SpacesContext';
import { useSyncNotice } from '../sync/SyncNotice';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Amount } from '../../components/Amount';
import { todayIso, formatDisplayDate } from '../../domain/dates';
import { inSpace } from '../../domain/spaces';
import type { Cheque } from '../../domain/cheque';
import { ChequeDialog } from '../transactions/ChequeDialog';

export function ChequeScreen() {
  const { user } = useReadyAuth();
  const space = useSpace();
  const { nameOf } = useSpaces();
  const { reportFailure } = useSyncNotice();
  const [edit, change] = useState<Cheque>();
  const [busy, wait] = useState(false);
  const mode = useMode(user.uid);
  const list = useCheques(user.uid);
  const rows =
    list?.rows.filter((c) => inSpace({ scope: c.scope, businessId: c.transaction.businessId }, space)) ?? [];
  const pending = rows.filter((c) => c.kind !== 'returnedCheque');
  const returned = rows.filter((c) => c.kind === 'returnedCheque');
  const today = todayIso();
  async function apply(c: Cheque, action: 'defer' | 'manual' | 'cancel' | 'return', date = today) {
    if (busy) return;
    if (
      action === 'return' &&
      !window.confirm('לסמן שהצ׳ק חזר? הוא יוסר מהתזרים ומהסיכומים ויישמר ברשימת הצ׳קים שחזרו.')
    )
      return;
    if (
      action === 'cancel' &&
      !window.confirm(
        c.kind === 'postedCheque' ? 'לבטל את הצ׳ק ולהסיר גם את הפעולה הרשומה?' : 'לבטל את הצ׳ק הממתין?',
      )
    )
      return;
    wait(true);
    try {
      await settle(user.uid, isLocalAccount(user), c, action, date);
      change(undefined);
    } catch {
      reportFailure('עדכון הצ׳ק נכשל. בדקו חיבור ונסו שוב.');
    } finally {
      wait(false);
    }
  }
  return (
    <div className="app-shell">
      <ScreenHeader
        title={`צ׳קים · ${nameOf(space)}`}
        rows={pending.map(({ transaction: t }) => [
          t.date,
          t.counterparty || t.categoryName,
          t.type === 'expense' ? 'הוצאה' : 'הכנסה',
          String(t.amountAgorot / 100),
          currencyOf(t),
        ])}
      />
      <main className="content stack">
        <div className="setup-tip">
          {(mode === 'immediate' || pending.some((c) => c.kind === 'postedCheque')) && (
            <p>
              צ׳קים ברישום מיידי כבר נכללו בהוצאות ובהכנסות ביום הפעולה. כאן מוצגים רק המועדים שבהם הכסף צפוי לצאת
              מהחשבון או להיכנס אליו. הפירעון לא יירשם פעמיים.
            </p>
          )}
          <Link to="/settings?s=manage">הגדרות צ׳קים</Link>
        </div>
        {list?.error ? (
          <p role="alert">טעינת הנתונים נכשלה.</p>
        ) : !list ? (
          <p>טוען…</p>
        ) : !pending.length ? (
          <p>אין צ׳קים ממתינים לפירעון.</p>
        ) : (
          pending.map((c) => {
            const r = c.transaction;
            return (
              <section key={r.id} className="card stack">
                <div className="row-between">
                  <strong>{r.counterparty || r.categoryName}</strong>
                  <Amount
                    className={r.type === 'expense' ? 'tone-expense' : 'tone-income'}
                    agorot={r.amountAgorot}
                    currency={currencyOf(r)}
                  />
                </div>
                <strong>
                  {r.type === 'expense' ? 'צפוי לצאת מהחשבון' : 'צפוי להיכנס לחשבון'} · {formatDisplayDate(r.date)}
                </strong>
                <small>
                  {c.kind === 'postedCheque' ? 'נרשם · ממתין לפירעון' : 'צ׳ק ממתין'}{' '}
                  {r.date < today ? '· עבר המועד' : ''}
                </small>
                {c && (
                  <div className="form-actions" style={{ flexWrap: 'wrap' }}>
                    <button
                      className="btn btn-primary"
                      disabled={busy}
                      onClick={() => {
                        if (
                          window.confirm(
                            c.kind === 'postedCheque'
                              ? 'לאשר פירעון ללא שינוי בתאריך הפעולה המקורי?'
                              : 'לאשר שהצ׳ק נפרע ולרשום אותו היום?',
                          )
                        )
                          void apply(c, 'manual');
                      }}
                    >
                      נפרע היום
                    </button>
                    <button className="link-btn" disabled={busy} onClick={() => change(c)}>
                      שינוי מועד
                    </button>
                    <button className="link-btn" disabled={busy} onClick={() => void apply(c, 'return')}>
                      צ׳ק חזר
                    </button>
                    <button className="link-btn" disabled={busy} onClick={() => void apply(c, 'cancel')}>
                      ביטול צ׳ק
                    </button>
                  </div>
                )}
              </section>
            );
          })
        )}
        {returned.length > 0 && (
          <section className="card stack">
            <h3>צ׳קים שחזרו</h3>
            {returned.map(({ transaction: t }) => (
              <div className="row-between" key={t.id}>
                <span>
                  {t.counterparty || t.categoryName} · {formatDisplayDate(t.date)}
                </span>
                <Amount
                  agorot={t.amountAgorot}
                  currency={currencyOf(t)}
                  className={t.type === 'expense' ? 'tone-expense' : 'tone-income'}
                />
              </div>
            ))}
          </section>
        )}
        {edit && (
          <ChequeDialog
            initial={edit.transaction.date}
            close={() => change(undefined)}
            accept={(date) => void apply(edit, 'defer', date)}
          />
        )}
      </main>
    </div>
  );
}
