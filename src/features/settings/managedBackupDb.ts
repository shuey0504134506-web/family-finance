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

export async function saveManagedBackup(backup: ManagedBackup): Promise<void> {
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
