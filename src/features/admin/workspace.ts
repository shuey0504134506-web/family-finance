import { httpsCallable, getFunctions } from 'firebase/functions';
import { app } from '../../firebase/config';
import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';

export type Row = { id: string; updatedAt: number; text: string };
export async function workspace<T>(area: string, action: string, args: object = {}) {
  const call = httpsCallable<unknown, T>(getFunctions(app, 'europe-west1'), 'adminWorkspace', { timeout: 300000 });
  return (await call({ area, action, ...args })).data;
}
export function useRows<T extends Row>(area: string) {
  const [rows, set] = useState<T[]>([]);
  const [more, show] = useState(false);
  const [error, fail] = useState('');
  const [loading, wait] = useState(false);
  const version = useRef(0);
  const load = useCallback(
    async (last?: Row) => {
      const current = ++version.current;
      wait(true);
      fail('');
      try {
        const next = await workspace<T[]>(
          area,
          'list',
          last ? { cursor: { updatedAt: last.updatedAt, id: last.id } } : {},
        );
        if (version.current !== current) return;
        set((old) => (last ? [...old, ...next.filter((n) => !old.some((o) => o.id === n.id))] : next));
        show(next.length === 6);
      } catch {
        if (current === version.current) fail('הטעינה נכשלה. נסו לרענן.');
      } finally {
        if (current === version.current) wait(false);
      }
    },
    [area],
  );
  useEffect(() => {
    void load();
  }, [load]);
  return { rows, load, more, error, loading };
}
export function useHold() {
  const timer = useRef<number>();
  const cancel = () => window.clearTimeout(timer.current);
  useEffect(() => cancel, []);
  return (action: () => void) => ({
    onPointerDown: (e: PointerEvent) => {
      if (!e.isPrimary || e.button !== 0 || (e.target as Element).closest('button,input,a')) return;
      cancel();
      timer.current = window.setTimeout(action, 550);
    },
    onPointerMove: (e: PointerEvent) => {
      if (Math.abs(e.movementX) + Math.abs(e.movementY) > 5) cancel();
    },
    onPointerUp: cancel,
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });
}
