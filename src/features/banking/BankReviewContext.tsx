import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { privateStorage } from '../../services/devicePrivacy';
import { isLocalAccount } from '../../services/localAccount';
import { useReadyAuth } from '../auth/AuthContext';
import { todayIso } from '../../domain/dates';
import { bankMovementId, ingestBankMovements, type BankMovement, type BankReviewRow } from '../../domain/bankReview';

const Context = createContext<{
  enabled: boolean;
  rows: BankReviewRow[];
  change: (fn: (rows: BankReviewRow[]) => BankReviewRow[]) => boolean;
  loadDemo: () => void;
  error: boolean;
}>({ enabled: false, rows: [], change: () => false, loadDemo: () => {}, error: false });

export const useBankReview = () => useContext(Context);

export function bankDemoEnabled(user: { uid: string }): boolean {
  return import.meta.env.VITE_BANK_REVIEW_DEMO === 'true' && isLocalAccount(user);
}

export function BankReviewProvider({ children }: { children: ReactNode }) {
  const { user } = useReadyAuth();
  const enabled = bankDemoEnabled(user);
  const key = 'ff.bankReview.demo.v1.' + user.uid;
  function read(): BankReviewRow[] {
    const raw: unknown = JSON.parse(privateStorage.getItem(key) ?? '[]');
    if (!Array.isArray(raw) || raw.some(r => r?.source?.provider !== 'demo')) throw new Error('Invalid demo data');
    return raw as BankReviewRow[];
  }
  const [error, setError] = useState(false);
  const [rows, setRows] = useState<BankReviewRow[]>(() => {
    if (!enabled) return [];
    try { return read(); } catch { return []; }
  });
  useEffect(() => {
    if (!enabled) return;
    function refresh() {
      try {
        const raw: unknown = JSON.parse(privateStorage.getItem(key) ?? '[]');
        if (!Array.isArray(raw) || raw.some(r => r?.source?.provider !== 'demo')) throw new Error('Invalid demo data');
        setRows(raw as BankReviewRow[]);
        setError(false);
      } catch { setError(true); }
    }
    refresh();
    const onStorage = (event: StorageEvent) => { if (event.key === key) refresh(); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [enabled, key]);
  function change(fn: (rows: BankReviewRow[]) => BankReviewRow[]) {
    if (!enabled) return false;
    try {
      const next = fn(read());
      privateStorage.setItem(key, JSON.stringify(next));
      setRows(next);
      setError(false);
      return true;
    } catch { setError(true); return false; }
  }
  function loadDemo() {
    const base = { provider: 'demo', connectionId: 'synthetic-bank', accountId: 'sample-account', date: todayIso(), currency: 'ILS', status: 'booked' } as const;
    const movements: BankMovement[] = [
      {...base, movementId:'sample-purchase', description:'חנות לדוגמה', signedAgorot:-25000, paymentMethod:'direct', kind:'purchase'},
      {...base, movementId:'sample-income', description:'משכורת לדוגמה', signedAgorot:850000, paymentMethod:'transfer', kind:'income'},
      {...base, movementId:'sample-credit', accountId:'sample-card', description:'תחבורה לדוגמה', signedAgorot:-18000, paymentMethod:'credit', kind:'purchase'},
      {...base, movementId:'sample-withdrawal', description:'משיכת מזומן לדוגמה', signedAgorot:-20000, paymentMethod:'cash', kind:'withdrawal'},
    ];
    change(existing => ingestBankMovements(existing, movements.filter(m => !existing.some(r => r.id === bankMovementId(m))), Date.now()));
  }
  return <Context.Provider value={{ enabled, rows, change, loadDemo, error }}>{children}</Context.Provider>;
}
