import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { installerUrl, isNewerVersion } from '../domain/releases';
import { findUpdate, installed, type UpdateInfo } from './appUpdate';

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

function store(info: UpdateInfo, date: number): void {
  inMemory = JSON.stringify({ kind: info.kind, version: info.version, changes: info.changes, changesEn: info.changesEn, date });
  try { localStorage.setItem(KEY, inMemory); } catch { /* Retain it for the current session. */ }
  listeners.forEach(listener => listener());
}

export function saveDeferredUpdate(info: UpdateInfo): void {
  store(info, Date.now());
}

/** The old format contained only the version and date. Both formats reconstruct the official URL. */
export function parseDeferredUpdate(saved: string, current: { kind: UpdateInfo['kind']; version: string }) {
  try {
    const item = JSON.parse(saved) as { kind?: unknown; version?: unknown; date?: unknown; changes?: unknown; changesEn?: unknown } | null;
    if (!item || item.kind !== current.kind || typeof item.version !== 'string' ||
        !/^\d+\.\d+\.\d+$/.test(item.version) || typeof item.date !== 'number' || !Number.isFinite(item.date) ||
        !isNewerVersion(item.version, current.version)) return null;
    const clean = (input: unknown) => Array.isArray(input)
      ? input.filter((line): line is string => typeof line === 'string' && !!line.trim()).slice(0, 12).map(line => line.slice(0, 500)) : [];
    const changes = clean(item.changes);
    const changesEn = clean(item.changesEn);
    return {
      info: { kind: current.kind, current: current.version, version: item.version, url: installerUrl(current.kind, item.version), changes, ...(changesEn.length ? { changesEn } : {}) } satisfies UpdateInfo,
      date: item.date,
      legacy: !Array.isArray(item.changes),
    };
  } catch {
    return null;
  }
}

export function useDeferredUpdate() {
  const saved = useSyncExternalStore(subscribe, snapshot, () => null);
  const [current, setCurrent] = useState<Awaited<ReturnType<typeof installed>>>(null);
  useEffect(() => {
    let active = true;
    if (saved) void installed().then(value => { if (active) setCurrent(value); });
    return () => { active = false; };
  }, [saved]);

  const item = useMemo(() => saved && current ? parseDeferredUpdate(saved, current) : null, [saved, current]);
  useEffect(() => {
    if (!item?.legacy) return undefined;
    let active = true;
    const load = async () => {
      const latest = await findUpdate();
      if (active && latest?.version === item.info.version && snapshot() === saved) store(latest, item.date);
    };
    void load();
    window.addEventListener('online', load);
    return () => {
      active = false;
      window.removeEventListener('online', load);
    };
  }, [saved, item]);
  return item;
}
