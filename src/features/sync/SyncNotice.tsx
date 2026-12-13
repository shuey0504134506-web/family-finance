import { privateStorage } from '../../services/devicePrivacy';
import { todayIso } from '../../domain/dates';
import { createContext, useCallback, useContext, useMemo, useState, useEffect, type ReactNode } from 'react';

type Kind = 'system' | 'backup' | 'standing' | 'install' | 'inbox';
export type SystemNotice = { kind: Kind; id: string; body: string; date: number };
export function recordNotice(list: SystemNotice[], body: string, date: number, kind: Kind = 'system'): SystemNotice[] {
  const recent = list.filter(n => date - n.date < 30 * 86400000);
  if (recent.some(n => n.kind === kind && n.body === body && todayIso(new Date(n.date)) === todayIso(new Date(date)))) return recent;
  return [{ id: 'system-' + crypto.randomUUID(), body, date, kind }, ...recent].slice(0, 100);
}
interface SyncNoticeValue {
  notices: SystemNotice[];
  record: (body: string, kind?: Kind) => void;
  /** מדווח על כישלון סנכרון. ההודעה נשארת עד שהמשתמש סוגר אותה. */
  reportFailure: (message: string, kind?: Kind) => void;
}

const SyncNoticeContext = createContext<SyncNoticeValue | null>(null);

/**
 * הודעה גלובלית על פעולה שלא הצליחה להישמר בשרת. כתיבה בלי אינטרנט נשמרת במכשיר
 * ומסונכרנת בהמשך, אבל אם השרת דוחה אותה (למשל בגלל חוקי אבטחה), המשתמש חייב לדעת.
 */
export function SyncNoticeProvider({ uid, children }: { uid: string; children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  const key = 'ff.system-notices.' + uid;
  const [notices, setNotices] = useState<SystemNotice[]>(() => {
    try {
      const saved = JSON.parse(privateStorage.getItem(key) ?? '[]');
      return saved.filter((n: SystemNotice) => typeof n.body === 'string' && n.id.startsWith('system-') && Number.isFinite(n.date) && Date.now() - n.date < 30 * 86400000);
    } catch { return []; }
  });
  useEffect(() => {
    try { privateStorage.setItem(key, JSON.stringify(notices)); } catch { /* Still available in memory. */ }
  }, [key, notices]);
  const record = useCallback((body: string, kind?: Kind) => {
    const date = Date.now();
    setNotices(prev => recordNotice(prev, body, date, kind));
  }, []);
  const reportFailure = useCallback((text: string, kind?: Kind) => { record(text, kind); setMessage(text); }, [record]);
  const value = useMemo(() => ({ reportFailure, record, notices }), [reportFailure, record, notices]);

  return (
    <SyncNoticeContext.Provider value={value}>
      {children}
      {message && (
        <div className="sync-failure" role="alert">
          <span>{message}</span>
          <button type="button" className="link-btn" onClick={() => setMessage(null)}>
            הבנתי
          </button>
        </div>
      )}
    </SyncNoticeContext.Provider>
  );
}

export function useSyncNotice(): SyncNoticeValue {
  const value = useContext(SyncNoticeContext);
  if (!value) throw new Error('useSyncNotice must be used inside SyncNoticeProvider');
  return value;
}
