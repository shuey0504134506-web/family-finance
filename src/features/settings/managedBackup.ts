import { auth } from '../../firebase/config';
import { encryptBackup, type BackupRecipient } from '../../domain/backupEncryption';
import { isBackupDue } from '../../domain/autoBackup';
import { exportAllData } from '../../services/accountService';
import { readAutoBackup } from './autoBackupStore';

interface ManagedBackup {
  id: string;
  uid: string;
  at: number;
  encrypted: string;
}

async function openBackupDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('ff.encrypted-backups', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('backups', { keyPath: 'id' }).createIndex('accountAndTime', ['uid', 'at', 'id']);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

const accountKeys = (uid: string) => IDBKeyRange.bound([uid, 0], [uid, []]);

export async function latestManagedBackup(uid: string, includeFile: boolean): Promise<{ at: number; recipientSalt?: string; encrypted?: string } | null> {
  const db = await openBackupDb();
  try {
    return await new Promise((resolve, reject) => {
      const index = db.transaction('backups').objectStore('backups').index('accountAndTime');
      const request = includeFile
        ? index.openCursor(accountKeys(uid), 'prev')
        : index.openKeyCursor(accountKeys(uid), 'prev');
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return resolve(null);
        const [, at] = cursor.key as [string, number, string];
        // New IDs include the public salt so scheduled checks can skip loading large receipts.
        const id = cursor.primaryKey as string;
        const finish = (file?: ManagedBackup) => {
          let recipientSalt = id.includes(':') ? id.split(':')[0] : undefined;
          if (!recipientSalt && file) {
            // Earlier v2 files have only a UUID. Their envelope already contains this salt.
            try { recipientSalt = JSON.parse(file.encrypted).privateKey?.salt; } catch { /* retry */ }
          }
          resolve({ at, recipientSalt, ...(includeFile && file ? { encrypted: file.encrypted } : {}) });
        };
        if ('value' in cursor) finish(cursor.value as ManagedBackup);
        else if (id.includes(':')) finish();
        else {
          const legacy = index.objectStore.get(id);
          legacy.onsuccess = () => finish(legacy.result);
          legacy.onerror = () => reject(legacy.error);
        }
      };
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

async function saveManagedBackup(backup: ManagedBackup): Promise<void> {
  const db = await openBackupDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('backups', 'readwrite');
      const store = tx.objectStore('backups');
      store.add(backup);
      let kept = 0;
      const request = store.index('accountAndTime').openKeyCursor(accountKeys(backup.uid), 'prev');
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (++kept > 3) store.delete(cursor.primaryKey);
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('Backup was not saved'));
    });
  } finally {
    db.close();
  }
}

const active = new Set<string>();

/** Serialize backup work per account. Scheduling requires cross-tab coordination. */
export async function withBackupLock<T>(uid: string, job: () => Promise<T>, automatic = false): Promise<T | undefined> {
  if (active.has(uid)) return;
  const locks = navigator.locks;
  if (automatic && !locks) throw new Error('Cross-tab backup lock unavailable');
  active.add(uid);
  try {
    return locks
      ? await locks.request(`ff.backup.${uid}`, { ifAvailable: true }, lock => lock ? job() : undefined)
      : await job();
  } finally {
    active.delete(uid);
  }
}

export function createManagedBackup(uid: string, recipient: BackupRecipient, automatic: boolean) {
  return withBackupLock(uid, async () => {
    if (automatic) {
      const state = readAutoBackup(uid);
      const latest = await latestManagedBackup(uid, false);
      if (!isBackupDue({ ...state, lastAt: latest?.recipientSalt === recipient.privateKey.salt ? latest.at : null }, Date.now())) return;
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
