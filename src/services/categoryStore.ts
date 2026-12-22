import { auth } from '../firebase/config';
import { moveStore } from './moveStore';

// The desktop build substitutes moveStore for local accounts and online transactions.
// Never retain a database handle across operations or account changes.
export async function categoryStore(uid: string, local: boolean) {
  function check() {
    if (auth.currentUser?.uid !== uid) throw Error('account changed');
  }
  check();
  const { sdk, db } = await moveStore(local);
  check();

  function ref(table: string, id: string) {
    if (!id || id.includes('/')) throw Error('invalid key');
    return sdk.doc(db, 'users', uid, table, id);
  }

  async function read(table: string, categoryId?: string) {
    check();
    const all = sdk.collection(db, 'users', uid, table);
    const query = categoryId ? sdk.query(all, sdk.where('categoryId', '==', categoryId)) : all;
    const snapshot = await sdk.getDocsFromServer(query);
    check();
    return snapshot;
  }

  async function list(table: string, categoryId?: string) {
    const snapshot = await read(table, categoryId);
    if (!local && snapshot.metadata.hasPendingWrites) throw Error('pending');
    return snapshot.docs.map((row) => row.id);
  }

  return { sdk, db, check, ref, read, list };
}
