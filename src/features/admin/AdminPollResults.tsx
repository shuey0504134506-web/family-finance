import { useRef, useState } from 'react';
import { useLang } from '../../i18n/useLang';
import { loadAdminPollResults, type AdminPollResult } from '../../services/adminPollResultsService';
import './adminPollResults.css';

export function AdminPollResults({ uid }: { uid: string }) {
  return <PollResultsPanel key={uid} uid={uid} />;
}

function PollResultsPanel({ uid }: { uid: string }) {
  const [rows, setRows] = useState<AdminPollResult[]>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const running = useRef(false);

  async function refresh() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setFailed(false);
    try {
      setRows(await loadAdminPollResults(uid));
    } catch {
      setFailed(true);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return <details className="admin-poll-results" onToggle={event => {
    if (event.currentTarget.open) void refresh();
  }}>
    <summary>תוצאות סקרים</summary>
    <div className="stack" aria-busy={busy}>
      <button type="button" className="link-btn" disabled={busy} onClick={() => void refresh()}>
        {busy ? 'טוען…' : 'רענון'}
      </button>
      {failed && <p role="alert">טעינת התוצאות נכשלה</p>}
      {rows?.length === 0 && <p>עדיין אין סקרים</p>}
      {rows?.length === 50 && <small>מוצגים 50 הסקרים האחרונים</small>}
      {rows?.map(row => <PollTotals key={row.id} row={row} />)}
    </div>
  </details>;
}

function PollTotals({ row }: { row: AdminPollResult }) {
  const lang = useLang();
  const total = row.counts.reduce((sum, count) => sum + count, 0);
  return <article className="card stack">
    <small>
      <span translate="no">{row.title}</span>
      {row.title ? ' · ' : ''}
      <time dateTime={new Date(row.createdAt).toISOString()}>{new Date(row.createdAt).toLocaleString(lang)}</time>
    </small>
    <strong translate="no">{row.question}</strong>
    <span>סה״כ הצבעות: {total}</span>
    {row.options.map((option, index) => {
      const count = row.counts[index];
      const percent = total ? Math.round(100 * (count / total)) : 0;
      return <label key={index}>
        <span translate="no">{option}</span>{' · '}{count} ({percent}%)
        <progress aria-label={option} translate="no" max={total || 1} value={count} />
      </label>;
    })}
  </article>;
}
