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
    let setupWarned = false;
    function check() {
      if (isSharedDevice() || document.visibilityState !== 'visible') return;
      const state = readAutoBackup(user.uid);
      if (state.needsSetup && !setupWarned) {
        setupWarned = true;
        reportFailure('להמשך הגיבוי השבועי יש להגדיר פעם אחת סיסמת שחזור חדשה בהגדרות הגיבוי.', 'backup');
      }
      if (!state.enabled || !state.recipient) return;
      void createManagedBackup(user.uid, state.recipient, true).then(at => {
        if (at) warned = false;
      }).catch(() => {
        if (active && !warned) {
          warned = true;
          reportFailure('הגיבוי האוטומטי לא נשמר. העותק התקין האחרון נשמר במכשיר.', 'backup');
        }
      });
    }
    check();
    const timer = window.setInterval(check, 15 * 60 * 1000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
    };
  }, [user.uid, reportFailure]);

  return null;
}
