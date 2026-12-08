import { DEFAULT_AUTO_BACKUP, type AutoBackupState } from '../../domain/autoBackup';
import type { BackupRecipient } from '../../domain/backupEncryption';

export type ManagedBackupState = AutoBackupState & { recipient?: BackupRecipient };
const key = (uid: string) => `ff.autoBackup.v2.${uid}`;

export function readAutoBackup(uid: string): ManagedBackupState {
  try {
    const saved = JSON.parse(localStorage.getItem(key(uid)) ?? 'null');
    if (saved?.enabled === true && saved.recipient?.publicKey?.kty === 'RSA' && saved.recipient?.privateKey?.salt) {
      return { enabled: true, lastAt: null, recipient: saved.recipient };
    }
  } catch {
    // Without persistent settings there is no enabled schedule.
  }
  return DEFAULT_AUTO_BACKUP;
}

export function writeAutoBackup(uid: string, recipient: BackupRecipient | null): void {
  if (recipient) localStorage.setItem(key(uid), JSON.stringify({ enabled: true, recipient }));
  else localStorage.removeItem(key(uid));
  window.dispatchEvent(new Event('ff-auto-backup'));
}
