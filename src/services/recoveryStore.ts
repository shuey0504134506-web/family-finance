import { isLocalAccount } from './localAccount';
import { collection, doc, getDoc, getDocFromServer, getDocs, setDoc } from 'firebase/firestore';
import { auth, db } from '../firebase/config';
import { unwrapRecovery, wrapRecovery, type RecoveryBox } from '../domain/recoverySession';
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
