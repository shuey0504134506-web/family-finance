import { isSharedDevice } from '../../services/devicePrivacy';
import { useEffect } from 'react';
import { useReadyAuth } from '../auth/AuthContext';
import { useSyncNotice } from '../sync/SyncNotice';
import { readAutoBackup } from './autoBackupStore';
import { createManagedBackup } from './managedBackup';

export function AutoBackupHost() {
  const { user } = useReadyAuth();
  const { reportFailure } = useSyncNotice();

  useEffect(() => {
    let active = true;
    let warned = false;
    function check() {
      if (isSharedDevice() || document.visibilityState !== 'visible') return;
      const state = readAutoBackup(user.uid);
      if (!state.enabled || !state.recipient) return;
      void createManagedBackup(user.uid, state.recipient, true).then(at => {
        if (at) warned = false;
      }).catch(() => {
        if (active && !warned) {
          warned = true;
          reportFailure('הגיבוי האוטומטי לא נשמר. העותק התקין האחרון נשמר במכשיר.');
        }
      });
    }
    check();
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
    };
  }, [user.uid, reportFailure]);

  return null;
}
