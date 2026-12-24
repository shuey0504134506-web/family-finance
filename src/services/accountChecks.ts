import { awaitPendingWritesDeadline } from './pendingWritesDeadline';
import { waitForPendingWrites } from 'firebase/firestore';
import { auth, db } from '../firebase/config';
import { isLocalAccount } from './localAccount';

/** שגיאה עם קוד, כדי ש-describeError יציג הודעה בעברית. */
export function appError(code: string): Error {
  return Object.assign(new Error(code), { code });
}

export function requireOnline(): void {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw appError('app/offline');
}

export function activeBackupAccount(uid: string): boolean {
  const user = auth.currentUser;
  if (!user || user.uid !== uid) throw appError('auth/user-mismatch');
  return isLocalAccount(user);
}

export async function waitForBackupSync(): Promise<void> {
  requireOnline();
  await awaitPendingWritesDeadline(
    () => waitForPendingWrites(db),
    () => appError('app/backup-incomplete'),
  );
}
