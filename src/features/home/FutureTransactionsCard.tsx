import {useCheques} from "../../services/cheques";
import {chequeRows} from "./FutureScreen";
import { useMemo } from 'react';
import { Amount } from '../../components/Amount';
import { forecastCashFlow, forecastTotals, type ForecastEntry } from '../../domain/cashForecast';
import { formatDisplayDate } from '../../domain/dates';
import type { Transaction } from '../../domain/types';
import { useStandingOrders } from '../../hooks/useStandingOrders';
import { businessIdOf, inSpace, type Space } from '../../domain/spaces';
import { getCurrency } from '../../domain/currency';

const sourceLabels: Record<ForecastEntry['source'], string> = {
  cheque:'צ׳ק ממתין',loan:'החזר חוב',
  entered: 'הוזנה מראש',
  order: 'הוראת קבע',
  pattern: 'הערכה לפי דפוס חוזר',
  category: 'הערכה לפי קטגוריה',
};

function ForecastDetails({ heading, entries }: { heading: string; entries: ForecastEntry[] }) {
  return (
    <section>
      <h3 className="subhead">{heading}</h3>
      {entries.length === 0 ? <p className="muted small">אין תנועות צפויות.</p> : (
        <ul className="recent-list">
          {entries.map(entry => (
            <li className="recent-row" key={entry.id}>
              <span className="recent-name">
                <span translate="no">{entry.name}</span>
                <span className="recent-date">
                  {entry.date ? <>{formatDisplayDate(entry.date)} · </> : null}
                  {sourceLabels[entry.source]}
                  {entry.category && entry.category !== entry.name ? <> · <span translate="no">{entry.category}</span></> : null}
                  {entry.intervalDays ? <> · {`כל ${entry.intervalDays} ימים`}</> : null}
                  {entry.interval && entry.interval > 1 ? <> · {`כל ${entry.interval} חודשים`}</> : null}
                </span>
              </span>
              <Amount agorot={entry.amountAgorot} currency={entry.currency} className={entry.type === 'income' ? 'tone-income' : 'tone-expense'} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function FutureTransactionsCard({ uid, space, records, today, loading, error }: {
  uid: string;
  space: Space;
  records: readonly Transaction[];
  today: string;
  loading: boolean;
  error: boolean;
}) {
  const standing = useStandingOrders(uid);
  const forecast = useMemo(() => forecastCashFlow(
    space.scope === 'business' ? records.filter(t => businessIdOf(t) === space.businessId) : records,
    standing.orders.filter(order => inSpace(order, space)),
    today,
  ), [records, space, standing.orders, today]);
  const cheques=useCheques(uid);
  const upcoming=chequeRows(cheques?.rows??[],space).filter(c=>c.date!.startsWith(today.slice(0,7))&&!records.some(t=>t.id===c.id));
  const entries=[...forecast,...upcoming].sort((a,b)=>(a.date??"z").localeCompare(b.date??"z"));
  const totals = forecastTotals(entries);
  if (totals.size === 0) totals.set(getCurrency(), { income: 0, expense: 0 });
  if (loading || standing.loading) return <section className="card future-card" role="status">טוען תנועות עתידיות…</section>;
  if (error || standing.error) return <section className="card future-card" role="status">לא הצלחנו לחשב תנועות עתידיות כרגע.</section>;

  return (
    <details className="card future-card">
      <summary>
        <h2 className="recent-title">תנועות עתידיות החודש</h2>
        {[...totals].map(([currency, amounts]) => (
          <span className="future-totals" key={currency}>
            <span>הכנסות צפויות <Amount agorot={amounts.income} currency={currency} className="tone-income" /></span>
            <span>הוצאות צפויות <Amount agorot={amounts.expense} currency={currency} className="tone-expense" /></span>
          </span>
        ))}
      </summary>
      <p className="muted small">ההערכות מחושבות לפי התנועות הרשומות במרחב הנוכחי ואינן נרשמות בחשבון. הכספים מוצגים בנפרד לכל מטבע.</p>
      <ForecastDetails heading="הכנסות צפויות" entries={entries.filter(t => t.type === 'income')} />
      <ForecastDetails heading="הוצאות צפויות" entries={entries.filter(t => t.type === 'expense')} />
    </details>
  );
}
