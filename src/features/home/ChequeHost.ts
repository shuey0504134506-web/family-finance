import { useEffect } from 'react';

import { useCheques, useMode } from '../../hooks/useCheques';
import { settle } from '../../services/cheques';
import { isLocalAccount } from '../../services/localAccount';
import { useReadyAuth } from '../auth/AuthContext';
import { useSyncNotice } from '../sync/SyncNotice';
import { todayIso } from '../../domain/dates';

export function ChequeHost() {
  const { user } = useReadyAuth();
  const { reportFailure } = useSyncNotice();
  const automatic = useMode(user.uid);
  const list = useCheques(user.uid);
  useEffect(() => {
    if (automatic !== 'automatic' || !list?.rows.length) return;
    let stopped = false;
    const run = async () => {
      for (const c of list.rows) {
        if (stopped || document.hidden) return;
        if (c.kind === 'cheque' && c.transaction.date <= todayIso())
          try {
            await settle(user.uid, isLocalAccount(user), c, 'automatic', c.transaction.date);
          } catch {
            if (!stopped) reportFailure('לא הצלחנו לרשום צ׳ק שהגיע מועדו. בדקו את התנועות העתידיות.');
          }
      }
    };
    void run();
    const timer = setInterval(run, 60000);
    document.addEventListener('visibilitychange', run);
    window.addEventListener('online', run);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
      window.removeEventListener('online', run);
    };
  }, [automatic, list, user, reportFailure]);
  return null;
}
