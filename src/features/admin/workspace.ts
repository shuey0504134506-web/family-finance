import { workspace, type Row, type ListArea } from '../../services/adminWorkspace';
import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';

export function useRows<T extends Row>(area: ListArea) {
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

export function useWorkspaceAction(failure: string) {
  const [status, tell] = useState('');
  const [busy, wait] = useState(false);
  const running = useRef(false);
  async function run(task: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    wait(true);
    tell('');
    try {
      await task();
    } catch {
      tell(failure);
    } finally {
      running.current = false;
      wait(false);
    }
  }
  return { busy, status, tell, run };
}
