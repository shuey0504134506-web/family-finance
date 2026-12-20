import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useSpaces } from '../spaces/SpacesContext';
import { loadPolls, voteNotice, type PollResult } from '../../services/adminService';
import type { Content } from '../../../functions/notice-content.mjs';
import './noticeExtras.css';

export function NoticeExtras({ content, id, choice, onOpen }: {
  content: Content; id?: string; choice?: number; onOpen?: () => void;
}) {
  const { spaces, defaultSpace } = useSpaces();
  const key = useLocation().pathname.split('/')[1];
  const space = spaces.find(s => s.key === key) ?? defaultSpace;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<number>();
  const answer = choice ?? selected;
  async function submit(index: number) {
    if (!id || busy || answer !== undefined) return;
    setBusy(true);
    setFailed(false);
    try { setSelected((await voteNotice(id, index)).data.choice); }
    catch { setFailed(true); }
    finally { setBusy(false); }
  }
  const { buttons, poll } = content;
  return <div className="stack notice-extras">
    {buttons.map(({ label, target }, i) => {
      const external = target.startsWith('https://');
      const caption = <span>{label}{external && <small dir="ltr">{new URL(target).host} ↗</small>}</span>;
      const style = 'btn btn-' + (i ? 'outline' : 'primary');
      if (!id) return <span className={style} key={i}>{caption}</span>;
      if (external) return <a key={i} className={style} href={target} target="_blank" rel="noopener noreferrer" onClick={onOpen}>{caption}</a>;
      const to = target.startsWith('/') ? target : '/' + space.key + (target === 'home' ? '' : '/' + target);
      return <Link key={i} className={style} to={to} onClick={onOpen}>{caption}</Link>;
    })}
    {poll && <section className="stack">
      <strong>{poll.question}</strong>
      {answer === undefined ? <>
        <small>בחירה אחת לחשבון. לחיצה שולחת את התשובה.</small>
        {poll.options.map((option, i) => <button type="button" className="btn btn-outline" key={i}
          disabled={!id || busy} onClick={() => void submit(i)}>{option}</button>)}
      </> : <p role="status">תודה על ההשתתפות! הבחירה שלך - {poll.options[answer]}</p>}
      {failed && <span role="alert">לא ניתן לשלוח את התשובה. אפשר לנסות שוב.</span>}
    </section>}
  </div>;
}

export function PollResults() {
  const [rows, setRows] = useState<PollResult[]>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function refresh() {
    setBusy(true);
    setFailed(false);
    try { setRows((await loadPolls()).data); }
    catch { setFailed(true); }
    finally { setBusy(false); }
  }
  return <details className="notice-extras" onToggle={e => {
    if (e.currentTarget.open) void refresh();
  }}>
    <summary>תוצאות סקרים</summary>
    <button type="button" className="link-btn" disabled={busy} onClick={() => void refresh()}>{busy ? 'טוען…' : 'רענון'}</button>
    {failed && <p role="alert">טעינת התוצאות נכשלה</p>}
    {rows?.length === 0 && <p>עדיין אין סקרים</p>}
    {rows?.length === 50 && <small>מוצגים 50 הסקרים האחרונים</small>}
    {rows?.map(row => {
      const total = row.counts.reduce((sum, n) => sum + n, 0);
      return <article key={row.id} className="card stack">
        <small>{row.title} · {new Date(row.createdAt).toLocaleString()}</small>
        <strong>{row.question}</strong>
        <span>סה״כ הצבעות - {total}</span>
        {row.options.map((option, i) => <label key={i}>{option} · {row.counts[i]} ({Math.round(100 * row.counts[i] / (total || 1))}%)
          <progress max={total || 1} value={row.counts[i]} /></label>)}
      </article>;
    })}
  </details>;
}
