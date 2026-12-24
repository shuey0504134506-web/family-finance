import { useState } from 'react';
import { sendMessageToAdmin } from '../../services/messageService';
import { type Notice } from './notificationContext';

export function NotificationReply({ notice, uid, email }: { notice: Notice; uid: string; email: string | null }) {
  const [draft, setDraft] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'queued' | 'error'>('idle');
  async function send() {
    setState('sending');
    try {
      setState(
        await sendMessageToAdmin(
          uid,
          email,
          `תגובה להודעה "${notice.title}" (${notice.id.slice(6)})\n\n${draft.trim()}`,
          setState,
        ),
      );
    } catch {
      setState('error');
    }
  }
  if (state === 'sent' || state === 'queued')
    return <p role="status">{state === 'sent' ? 'התגובה נשלחה' : 'התגובה ממתינה לחיבור'}</p>;
  return (
    <div className="stack">
      <textarea
        className="input"
        aria-label="תגובה למנהל"
        value={draft}
        disabled={state === 'sending'}
        maxLength={1500}
        onChange={(e) => setDraft(e.target.value)}
      />
      <button
        type="button"
        className="btn btn-primary reply-submit"
        disabled={!draft.trim() || state === 'sending'}
        onClick={() => void send()}
      >
        שליחה
      </button>
      {state === 'error' && <p role="alert">לא ניתן לשלוח את התגובה. יש לנסות שוב.</p>}
    </div>
  );
}
