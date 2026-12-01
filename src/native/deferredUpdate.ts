import { useEffect, useState, useSyncExternalStore } from 'react';
import { isNewerVersion } from '../domain/releases';
import { installed, type UpdateInfo } from './appUpdate';

const KEY = 'ff.update.deferred';
const listeners = new Set<() => void>();
let inMemory: string | null = null;

function snapshot(): string | null {
  if (inMemory !== null) return inMemory;
  try { return localStorage.getItem(KEY); } catch { return null; }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function saveDeferredUpdate(info: UpdateInfo): void {
  inMemory = JSON.stringify({ kind: info.kind, version: info.version, date: Date.now() });
  try { localStorage.setItem(KEY, inMemory); } catch { /* Retain it for the current session. */ }
  listeners.forEach(listener => listener());
}

export function useDeferredUpdate() {
  const saved = useSyncExternalStore(subscribe, snapshot);
  const [current, setCurrent] = useState<Awaited<ReturnType<typeof installed>>>(null);
  useEffect(() => {
    let active = true;
    if (saved) void installed().then(value => { if (active) setCurrent(value); });
    return () => { active = false; };
  }, [saved]);

  if (!saved || !current) return null;
  try {
    const item = JSON.parse(saved) as { kind?: unknown; version?: unknown; date?: unknown };
    if (item.kind !== current.kind || typeof item.version !== 'string' ||
        !/^\d+(\.\d+)+$/.test(item.version) || typeof item.date !== 'number' ||
        !isNewerVersion(item.version, current.version)) return null;
    return { kind: current.kind, version: item.version, date: item.date };
  } catch {
    return null;
  }
}
