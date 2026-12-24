import { type AdminOverview } from '../../services/adminService';
import { platformLabel } from './adminTools';

export function DailyActivity({
  data,
  openDay,
  setOpenDay,
}: {
  data: AdminOverview;
  openDay: string | null;
  setOpenDay: (next: string | null) => void;
}) {
  const max = Math.max(1, ...data.daily.map((x) => x.opens));
  return (
    <div className="stack">
      <ul className="share-list" aria-label="פתיחות לפי יום">
        {data.daily.map((d) => {
          const isOpen = openDay === d.date;
          return (
            <li key={d.date}>
              <button
                type="button"
                className="day-btn"
                aria-expanded={isOpen}
                disabled={d.opens === 0}
                onClick={() => setOpenDay(isOpen ? null : d.date)}
              >
                <span className="row-between">
                  <span>
                    {d.date.slice(8)}/{d.date.slice(5, 7)}
                  </span>
                  <span>
                    {d.opens} פתיחות · {d.activeAccounts} חשבונות
                  </span>
                </span>
                <span className="share-bar share-income" aria-hidden="true">
                  <span style={{ width: `${d.opens === 0 ? 0 : Math.max(2, (d.opens / max) * 100)}%` }} />
                </span>
              </button>
              {isOpen ? (
                d.accounts ? (
                  <ul className="day-accounts">
                    {d.accounts.map((a) => (
                      <li key={a.uid} className="row-between">
                        <span className="day-email">{a.email || a.uid}</span>
                        <span>{a.opens} פתיחות</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted small">הפירוט לפי חשבון זמין אחרי פריסה מחדש של פונקציות השרת.</p>
                )
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
export function ClientVersions({ data }: { data: AdminOverview }) {
  return (
    <div className="stack">
      {data.platforms ? (
        <>
          <dl className="detail-list">
            {Object.entries(data.platforms)
              .sort((a, b) => b[1] - a[1])
              .map(([k, n]) => (
                <div key={k}>
                  <dt>{platformLabel(k)}</dt>
                  <dd>{n}</dd>
                </div>
              ))}
          </dl>
          {data.versions && Object.keys(data.versions).length > 0 ? (
            <>
              <h3 className="section-title">גרסאות בשימוש</h3>
              <dl className="detail-list">
                {Object.entries(data.versions)
                  .sort((a, b) => b[0].localeCompare(a[0], 'en', { numeric: true }))
                  .map(([k, n]) => {
                    const [plat, ...ver] = k.split(' ');
                    return (
                      <div key={k}>
                        <dt dir="auto">{`${platformLabel(plat)} ${ver.join(' ')}`.trim()}</dt>
                        <dd>{n}</dd>
                      </div>
                    );
                  })}
              </dl>
            </>
          ) : null}
          <p className="muted small">
            לפי הפתיחה האחרונה של כל חשבון. חשבון שלא פתח את האפליקציה מאז העדכון מופיע כ"לא ידוע".
          </p>
        </>
      ) : (
        <p className="muted small">הנתונים יופיעו אחרי פריסה מחדש של פונקציות השרת.</p>
      )}
    </div>
  );
}
export function WeeklySignups({ data }: { data: AdminOverview }) {
  const max = Math.max(1, ...(data.signups ?? []).map((x) => x.count));
  return (
    <div className="stack">
      {data.signups ? (
        <ul className="share-list" aria-label="הרשמות לפי שבוע">
          {data.signups.map((w) => {
            return (
              <li key={w.weekStart}>
                <span className="row-between">
                  <span>{`שבוע מ-${w.weekStart.slice(8)}/${w.weekStart.slice(5, 7)}`}</span>
                  <span>{w.count} הרשמות</span>
                </span>
                <span className="share-bar share-income" aria-hidden="true">
                  <span style={{ width: `${w.count === 0 ? 0 : Math.max(2, (w.count / max) * 100)}%` }} />
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted small">הנתונים יופיעו אחרי פריסה מחדש של פונקציות השרת.</p>
      )}
    </div>
  );
}
