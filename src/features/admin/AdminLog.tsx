import { useEffect, useState } from 'react';
import { loadAdminLog, type AdminLogEntry } from '../../services/adminService';
import { logLine } from './adminTools';

import { dateTime } from './adminDates';

export function useAdminLog(openId: string | null) {
  const [log, setLog] = useState<AdminLogEntry[] | null>(null);
  const [logError, setLogError] = useState(false);
  const loadLogNow = () => {
    setLogError(false);
    loadAdminLog()
      .then(setLog)
      .catch(() => setLogError(true));
  };
  useEffect(() => {
    if (openId === 'log' && log === null) loadLogNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);

  return { log, logError, loadLogNow };
}
export function AdminLog({ model }: { model: ReturnType<typeof useAdminLog> }) {
  const { log, logError, loadLogNow } = model;
  return (
    <div className="stack">
      {logError ? (
        <p className="form-error" role="alert">
          לא הצלחנו לטעון את היומן.
        </p>
      ) : null}
      {log && log.length === 0 ? <p className="muted">עוד לא נרשמו פעולות.</p> : null}
      <ul className="tx-list admin-list" aria-label="יומן פעולות">
        {(log ?? []).map((e) => (
          <li key={e.id} className="txc">
            <div dir="auto">{logLine(e)}</div>
            <div className="txc-note">{dateTime(e.at)}</div>
          </li>
        ))}
      </ul>
      <button type="button" className="btn btn-secondary" onClick={loadLogNow}>
        רענון היומן
      </button>
    </div>
  );
}
