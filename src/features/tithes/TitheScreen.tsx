import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Amount } from '../../components/Amount';
import { ScreenHeader } from '../../components/ScreenHeader';
import { formatDisplayDate, formatMonthYear } from '../../domain/dates';
import { useMonth } from '../month/MonthContext';
import { useSpaces } from '../spaces/SpacesContext';
import { HOUSEHOLD_SPACE } from '../../domain/spaces';
import { useSettings } from '../settings/SettingsContext';
import { useTitheRows } from './useTitheRows';

/**
 * מסך מעשרות. החוב מצטבר מתחילת הנתונים ועד סוף החודש הנבחר, ואינו מתאפס בתחילת חודש.
 * הנוסחה עצמה נמצאת ב-src/domain/tithe.ts ונבדקת שם.
 */
export function TitheScreen() {
  const settings = useSettings();
  const { nameOf } = useSpaces();
  const month = useMonth();
  const [openRecipient, setOpenRecipient] = useState<string | null>(null);
  const { rows, recipients, loading, error, hasBusiness, hasHousehold } = useTitheRows(true);

  if (!hasHousehold) return <Navigate to="/" replace />;

  const current = rows[rows.length - 1];
  const previous = rows.length > 1 ? rows[rows.length - 2] : null;
  const addedThisMonth =
    current && current.cumulative.requiredAgorot - (previous?.cumulative.requiredAgorot ?? 0);
  const paidThisMonth = current ? current.month.paidAgorot : 0;
  const percent = settings.titheBps / 100;

  return (
    <div className="app-shell scope-household">
      <ScreenHeader title={`מעשרות · ${nameOf(HOUSEHOLD_SPACE)}`} backTo="/household" />
      <main className="content" aria-busy={loading}>
        <div className="setup-tip">המסך מציג את המעשר המחושב לפי ההגדרות, את התשלומים שסימנתם ואת היתרה. <Link to="/settings?s=manage&panel=formulas">שינוי אחוז המעשר</Link><p className="small">פעולות במטבע אחר נכללות אחרי המרה למטבע הראשי, לפי שער יום הפעולה.</p></div>

        {error ? (
          <div className="card error-card" role="alert">
            לא הצלחנו לטעון את הנתונים. יש לבדוק את החיבור ולנסות שוב.
          </div>
        ) : loading || !current ? (
          <div className="card notice-card" role="status">
            טוען נתונים…
          </div>
        ) : (
          <>
            <section className="card tithe-hero" aria-label="יתרת מעשרות מצטברת">
              <div className="muted">מצטבר עד סוף {formatMonthYear(current.yearMonth)}</div>
              {current.cumulative.remainingAgorot > 0 ? (
                <>
                  <div className="tithe-label">נותר לתת</div>
                  <Amount agorot={current.cumulative.remainingAgorot} className="tithe-big tone-tithe" />
                </>
              ) : current.cumulative.surplusAgorot > 0 ? (
                <>
                  <div className="tithe-label">עודף שניתן</div>
                  <Amount agorot={current.cumulative.surplusAgorot} className="tithe-big tone-income" />
                </>
              ) : (
                <>
                  <div className="tithe-label">המעשר מאוזן</div>
                  <Amount agorot={0} className="tithe-big" />
                </>
              )}
            </section>

            <section className="card">
              <h2 className="card-title">פירוט מצטבר</h2>
              <dl className="detail-list">
                <div>
                  <dt>הכנסות משק הבית החייבות</dt>
                  <dd>
                    <Amount
                      agorot={
                        current.cumulative.liableIncomeAgorot -
                        Math.max(0, current.cumulativeBusinessNetAgorot)
                      }
                    />
                  </dd>
                </div>
                {hasBusiness && (
                  <div>
                    <dt>נטו העסק המצטבר</dt>
                    <dd>
                      <Amount
                        agorot={current.cumulativeBusinessNetAgorot}
                        className={current.cumulativeBusinessNetAgorot < 0 ? 'tone-expense' : undefined}
                      />
                    </dd>
                  </div>
                )}
                <div>
                  <dt>מעשר נדרש ({percent}%)</dt>
                  <dd>
                    <Amount agorot={current.cumulative.requiredAgorot} />
                  </dd>
                </div>
                <div>
                  <dt>מעשר ששולם</dt>
                  <dd>
                    <Amount agorot={current.cumulative.paidAgorot} />
                  </dd>
                </div>
              </dl>
              {current.cumulativeBusinessNetAgorot < 0 && (
                <p className="muted small">
                  העסק במינוס מצטבר. ההפסד מקטין רק את החלק של המעשר שנובע מהעסק, ואינו מקטין מעשר על
                  הכנסות אחרות של משק הבית.
                </p>
              )}
            </section>

            <section className="card">
              <h2 className="card-title">{formatMonthYear(month.selected)}</h2>
              <dl className="detail-list">
                <div>
                  <dt>{(addedThisMonth ?? 0) < 0 ? 'קיטון בחיוב החודש' : 'חיוב שנוסף החודש'}</dt>
                  <dd>
                    <Amount agorot={Math.abs(addedThisMonth ?? 0)} />
                  </dd>
                </div>
                <div>
                  <dt>שולם החודש</dt>
                  <dd>
                    <Amount agorot={paidThisMonth} />
                  </dd>
                </div>
              </dl>
            </section>

            <section className="card" aria-label="למי ניתנו מעשרות">
              <h2 className="card-title">למי ניתנו מעשרות</h2>
              {recipients.length === 0 ? (
                <p className="muted">עדיין לא נרשמו תשלומי מעשר.</p>
              ) : (
                <ul className="tithe-months">
                  {recipients.map((r) => {
                    const key = r.name || '__none__';
                    const open = openRecipient === key;
                    return (
                      <li key={key} className="recipient">
                        <button
                          type="button"
                          className="recipient-head"
                          aria-expanded={open}
                          onClick={() => setOpenRecipient(open ? null : key)}
                        >
                          <span>
                            {r.name || 'ללא שם'}
                            <span className="muted small">
                              {' '}
                              · {r.count} {r.count === 1 ? 'תשלום' : 'תשלומים'} · אחרון {formatDisplayDate(r.lastDate)}
                            </span>
                          </span>
                          <Amount agorot={r.totalAgorot} />
                        </button>
                        {open && (
                          <ul className="recipient-payments">
                            {r.payments.map((p) => (
                              <li key={p.id || p.date}>
                                <Link to={`/${p.space}/edit/${p.id}`}>
                                  <span>{formatDisplayDate(p.date)}</span>
                                  <Amount agorot={p.amountAgorot} />
                                </Link>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="muted small">מצטבר מתחילת הנתונים ועד סוף {formatMonthYear(current.yearMonth)}.</p>
            </section>

            {rows.length > 1 && (
              <section className="card">
                <h2 className="card-title">חודשים קודמים</h2>
                <ul className="tithe-months">
                  {[...rows]
                    .reverse()
                    .slice(1, 13)
                    .map((row) => (
                      <li key={row.yearMonth}>
                        <span>{formatMonthYear(row.yearMonth)}</span>
                        <span>
                          {row.cumulative.remainingAgorot > 0 ? (
                            <>
                              נותר <Amount agorot={row.cumulative.remainingAgorot} />
                            </>
                          ) : row.cumulative.surplusAgorot > 0 ? (
                            <>
                              עודף <Amount agorot={row.cumulative.surplusAgorot} />
                            </>
                          ) : (
                            'מאוזן'
                          )}
                        </span>
                      </li>
                    ))}
                </ul>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
