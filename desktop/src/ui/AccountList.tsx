import { type AccountMeta } from '../core/session';
import { IS_PHONE } from './target';
import { type View, ph } from './entryActions';

export function AccountList({
  accounts,
  online,
  go,
}: {
  accounts: AccountMeta[];
  online: boolean;
  go: (v: View) => void;
}) {
  return (
    <>
      <header className="auth-header">
        <h1>{accounts.length ? 'ברוכים השבים' : 'ברוכים הבאים'}</h1>
        <p className="muted">
          {accounts.length
            ? 'בחרו חשבון כדי להיכנס.'
            : IS_PHONE
              ? 'חשבון לא מקוון נשמר על הטלפון בלבד, מוצפן בסיסמה, בלי שרת ובלי סנכרון.'
              : 'אפשר ליצור חשבון מנותק (הכול נשאר במחשב), או להתחבר לחשבון מקוון.'}
        </p>
      </header>
      {accounts.length > 0 && (
        <ul className="account-list" aria-label={ph('חשבונות במחשב הזה')}>
          {accounts.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                className="card account-row"
                onClick={() => go({ name: 'unlock', account: a })}
              >
                <span className="account-avatar" aria-hidden="true">
                  {(a.displayName || a.email || '?').slice(0, 1)}
                </span>
                <span className="account-text">
                  <strong>{a.displayName || a.email}</strong>
                  <span className="muted small">
                    {a.kind === 'offline' ? 'חשבון מנותק · לא מסונכרן' : a.email}
                  </span>
                </span>
                <span className={`badge ${a.kind === 'offline' ? 'badge-offline' : 'badge-online'}`}>
                  {a.kind === 'offline' ? 'מנותק' : 'מקוון'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="auth-actions">
        {!IS_PHONE && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => go({ name: 'signup-online' })}
            disabled={!online}
          >
            יצירת חשבון מקוון
          </button>
        )}
        {!IS_PHONE && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => go({ name: 'online-login' })}
            disabled={!online}
          >
            כניסה לחשבון מקוון קיים
          </button>
        )}
        <button type="button" className="btn btn-primary" onClick={() => go({ name: 'signup-offline' })}>
          {IS_PHONE ? 'יצירת חשבון לא מקוון' : 'יצירת חשבון מנותק (ללא סנכרון)'}
        </button>
        {IS_PHONE && (
          <a className="btn btn-secondary phone-exit" href="../index.html">
            חזרה לכניסה עם חשבון מקוון
          </a>
        )}
      </div>
      {!IS_PHONE && !online && (
        <p className="muted small" role="status">
          אין חיבור לאינטרנט. כניסה ראשונה ויצירת חשבון מקוון דורשות חיבור. חשבונות שכבר נמצאים במחשב נפתחים גם בלי
          חיבור.
        </p>
      )}
    </>
  );
}
