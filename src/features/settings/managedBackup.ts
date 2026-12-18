import { auth } from '../../firebase/config';
import { encryptBackup, type BackupRecipient } from '../../domain/backupEncryption';
import { isManagedBackupDue } from '../../domain/autoBackup';
import { exportAllData } from '../../services/accountService';
import { readAutoBackup } from './autoBackupStore';
import { withBackupLock } from './backupLock';
import { latestManagedBackup, saveManagedBackup } from './managedBackupDb';

export function createManagedBackup(uid: string, recipient: BackupRecipient, automatic: boolean) {
  return withBackupLock(uid, async () => {
    if (automatic) {
      const state = readAutoBackup(uid);
      const latest = await latestManagedBackup(uid, false);
      if (!isManagedBackupDue(state.enabled, latest, recipient.privateKey.salt, Date.now())) return;
    }
    const { backup } = await exportAllData(uid, { requireComplete: true, withAttachments: true });
    const encrypted = await encryptBackup(JSON.stringify(backup), recipient);
    if (auth.currentUser?.uid !== uid) throw new Error('Account changed');
    const current = readAutoBackup(uid);
    if (!current.enabled || current.recipient?.publicKey.n !== recipient.publicKey.n) return;
    const at = Date.now();
    await saveManagedBackup({ uid, at, id: recipient.privateKey.salt + ':' + crypto.randomUUID(), encrypted });
    window.dispatchEvent(new Event('ff-auto-backup'));
    return at;
  }, automatic);
}
