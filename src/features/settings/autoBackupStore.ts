import { DEFAULT_AUTO_BACKUP, parseAutoBackupState, type AutoBackupState } from '../../domain/autoBackup';
import type { BackupRecipient } from '../../domain/backupEncryption';

export type ManagedBackupState = AutoBackupState & { needsSetup?: boolean; recipient?: BackupRecipient };
const key = (uid: string) => `ff.autoBackup.v2.${uid}`;

export function readAutoBackup(uid: string): ManagedBackupState {
  try {
    const saved = JSON.parse(localStorage.getItem(key(uid)) ?? 'null');
    if (saved?.enabled === true && saved.recipient?.publicKey?.kty === 'RSA' && saved.recipient?.privateKey?.salt) {
      return { enabled: true, lastAt: null, recipient: saved.recipient };
    }
    if (saved?.enabled === false) return DEFAULT_AUTO_BACKUP;
    if (saved?.enabled === true || parseAutoBackupState(localStorage.getItem(`ff.autoBackup.v1.${uid}`)).enabled) {
      return { ...DEFAULT_AUTO_BACKUP, needsSetup: true };
    }
  } catch {
    // Without persistent settings there is no enabled schedule.
  }
  return DEFAULT_AUTO_BACKUP;
}

export function writeAutoBackup(uid: string, recipient: BackupRecipient | null): void {
  if (recipient) localStorage.setItem(key(uid), JSON.stringify({ enabled: true, recipient }));
  else localStorage.setItem(key(uid), JSON.stringify({ enabled: false }));
  window.dispatchEvent(new Event('ff-auto-backup'));
}
