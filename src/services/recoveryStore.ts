import { isLocalAccount } from './localAccount';
import { collection, doc, getDoc, getDocFromServer, getDocs, getDocsFromServer, runTransaction, setDoc } from 'firebase/firestore';
import { auth, db } from '../firebase/config';
import { rewrapRecoveryBoxes, unwrapRecovery, wrapRecovery, type RecoveryBox } from '../domain/recoverySession';
import { isSharedDevice } from './devicePrivacy';

function check(uid: string) {
  if (auth.currentUser?.uid !== uid || isSharedDevice()) throw Error('Account unavailable');
}
function boxId(salt: string) {
  if (!/^[A-Za-z0-9+/]{22}==$/.test(salt)) throw Error('Invalid salt');
  return salt.slice(0,22).replaceAll('/', '_').replaceAll('+', '-');
}
export async function saveRecovery(uid: string, salt: string, password: string) {
  const id = boxId(salt);
  const box = await wrapRecovery(uid, id, password);
  check(uid);
  const ref = doc(db, 'users', uid, 'backupSecrets', id);
  if (!auth.currentUser) throw Error('Missing user');
  const local = isLocalAccount(auth.currentUser);
  if (!local && !navigator.onLine) throw Error('Offline');
  const write = async () => {
    await setDoc(ref, box);
    if (local) return;
    // The native adapter queues writes locally. Wait for the synced document before exporting.
    for (let attempt = 0; attempt < 32; attempt++) {
      check(uid);
      const snap = await getDocFromServer(ref);
      if (!snap.metadata.hasPendingWrites && !snap.metadata.fromCache && snap.data()?.ciphertext === box.ciphertext) return;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    throw Error('Unconfirmed recovery record');
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([write(), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(Error('Backup setup timeout')), 12000);
    })]);
  } finally { clearTimeout(timer); }
  check(uid);
}
export async function readRecovery(uid: string, salt: string) {
  check(uid);
  const id = boxId(salt);
  const snap = await getDoc(doc(db, 'users', uid, 'backupSecrets', id));
  check(uid);
  if (!snap.exists()) throw Error('Missing recovery password');
  return unwrapRecovery(uid, id, snap.data() as RecoveryBox);
}
export async function listRecovery(uid: string) {
  check(uid);
  const docs = await getDocs(collection(db, 'users', uid, 'backupSecrets'));
  check(uid);
  return docs.docs.map(d => ({ id: d.id, box: d.data() as RecoveryBox })).sort((a,b) => b.box.createdAt - a.box.createdAt);
}

/** Read and encrypt replacements before changing auth. Persist only after auth succeeds. */
export async function prepareRecoveryPasswordChange(uid: string, currentPassword: string, newPassword: string, local: boolean) {
  const snapshot = await (local ? getDocs : getDocsFromServer)(collection(db, 'users', uid, 'backupSecrets'));
  if (!local && (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites)) throw Error('Unconfirmed recovery records');
  const rows = await rewrapRecoveryBoxes(uid, currentPassword, newPassword,
    snapshot.docs.map(d => ({ id: d.id, box: d.data() as RecoveryBox })));
  return async () => {
    let incomplete = false;
    // Limit each Firestore transaction and read before writing. A concurrent
    // deletion or replacement must win over a stale password-change snapshot.
    for (let start = 0; start < rows.length; start += 100) {
      const group = rows.slice(start, start + 100);
      try {
        const updated = await runTransaction(db, async transaction => {
          if (auth.currentUser?.uid !== uid) throw Error('Account changed');
          const entries = await Promise.all(group.map(async row => ({
            row, snapshot: await transaction.get(doc(db, 'users', uid, 'backupSecrets', row.id)),
          })));
          let count = 0;
          for (const { row, snapshot } of entries) {
            const existing = snapshot.data();
            if (!existing) { count++; continue; }
            if (row.replacement && existing.iv === row.box.iv && existing.ciphertext === row.box.ciphertext
              && existing.createdAt === row.box.createdAt) {
              transaction.set(snapshot.ref, row.replacement);
              count++;
            }
          }
          return count;
        });
        incomplete ||= updated !== group.length;
      } catch {
        incomplete = true;
      }
    }
    return !incomplete;
  };
}
