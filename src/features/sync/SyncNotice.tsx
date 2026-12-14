import { privateStorage } from '../../services/devicePrivacy';
import { todayIso } from '../../domain/dates';
import { createContext, useCallback, useContext, useMemo, useState, useEffect, type ReactNode } from 'react';

type Kind = 'system' | 'backup' | 'standing' | 'install' | 'inbox';
export type SystemNotice = { popup?: boolean; kind: Kind; id: string; body: string; date: number };
export function recordNotice(list: SystemNotice[], body: string, date: number, kind: Kind = 'system', popup = false): SystemNotice[] {
  const recent = list.filter(n => date - n.date < 60 * 86400000);
  if (recent.some(n => n.kind === kind && n.body === body && todayIso(new Date(n.date)) === todayIso(new Date(date)))) return recent;
  return [{ id: 'system-' + crypto.randomUUID(), body, date, kind, popup }, ...recent.filter(n => !popup || n.kind !== kind || n.body !== body)].slice(0, 100);
}
interface SyncNoticeValue {
  notices: SystemNotice[];
  record: (body: string, kind?: Kind) => void;
  /** מדווח על כישלון סנכרון. ההתראה מוצגת דרך מרכז ההתראות. */
  reportFailure: (message: string, kind?: Kind) => void;
}

const SyncNoticeContext = createContext<SyncNoticeValue | null>(null);

/**
 * הודעה גלובלית על פעולה שלא הצליחה להישמר בשרת. כתיבה בלי אינטרנט נשמרת במכשיר
 * ומסונכרנת בהמשך, אבל אם השרת דוחה אותה (למשל בגלל חוקי אבטחה), המשתמש חייב לדעת.
 */
export function SyncNoticeProvider({ uid, children }: { uid: string; children: ReactNode }) {
  const key = 'ff.system-notices.' + uid;
  const [notices, setNotices] = useState<SystemNotice[]>(() => {
    try {
      const saved = JSON.parse(privateStorage.getItem(key) ?? '[]');
      return saved.filter((n: SystemNotice) => typeof n.body === 'string' && n.id.startsWith('system-') && Number.isFinite(n.date) && Date.now() - n.date < 60 * 86400000);
    } catch { return []; }
  });
  useEffect(() => {
    try { privateStorage.setItem(key, JSON.stringify(notices)); } catch { /* Still available in memory. */ }
  }, [key, notices]);
  const record = useCallback((body: string, kind?: Kind) => {
    const date = Date.now();
    setNotices(prev => recordNotice(prev, body, date, kind));
  }, []);
  const reportFailure = useCallback((body: string, kind: Kind = 'system') => {
    const date = Date.now();
    setNotices(prev => recordNotice(prev, body, date, kind, true));
  }, []);
  const value = useMemo(() => ({ reportFailure, record, notices }), [reportFailure, record, notices]);

  return (
    <SyncNoticeContext.Provider value={value}>
      {children}
    </SyncNoticeContext.Provider>
  );
}

export function useSyncNotice(): SyncNoticeValue {
  const value = useContext(SyncNoticeContext);
  if (!value) throw new Error('useSyncNotice must be used inside SyncNoticeProvider');
  return value;
}
