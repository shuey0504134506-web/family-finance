import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Modal } from '../../components/Modal';
import { snooze } from './snooze';
import './notifications.css';

// All automatic prompts share one slot, including those mounted outside the router.
const queue = new Set<symbol>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(update => update());
const first = () => queue.values().next().value;
function subscribe(update: () => void) {
  listeners.add(update);
  return () => { listeners.delete(update); };
}

export function NotificationDialog({ title, uid, ids, onClose, onLater, busy, children }: {
  title: string; uid: string; ids: string[]; onClose: () => void; onLater: () => void;
  busy?: boolean; children: ReactNode;
}) {
  const [token] = useState(() => Symbol());
  const current = useSyncExternalStore(subscribe, first, first);
  useEffect(() => {
    queue.add(token);
    notify();
    return () => { queue.delete(token); notify(); };
  }, [token]);
  if (current !== token) return null;
  return <Modal title={title} onClose={() => { if (!busy) onClose(); }} animated>
    {dismiss => <div className="stack">
      {children}
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => {
        snooze(uid, ids);
        onLater();
      }}>הזכירו לי בעוד חודש</button>
      <button type="button" className="link-btn" disabled={busy} onClick={dismiss}>סגירה</button>
    </div>}
  </Modal>;
}
