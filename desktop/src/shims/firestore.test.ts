import { beforeEach, describe, expect, it } from 'vitest';
import { LocalDb } from '../db/localDb';
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, increment, limit, onSnapshot, orderBy, query, runTransaction, setDoc, updateDoc, where, writeBatch } from './firestore';
import { setActiveDb } from './registry';

const db = {} as never;
beforeEach(() => setActiveDb(new LocalDb()));

describe('firestore shim', () => {
  it('doc/collection/setDoc/getDoc/getDocs', async () => {
    const c = collection(db, 'users', 'u', 'householdTransactions');
    await setDoc(doc(c, 'a'), { date: '2026-10-01', n: 1 });
    await setDoc(doc(db, 'users', 'u', 'householdTransactions', 'b'), { date: '2026-10-02', n: 2 });
    expect((await getDoc(doc(c, 'a'))).data()).toEqual({ date: '2026-10-01', n: 1 });
    expect((await getDoc(doc(c, 'zzz'))).exists()).toBe(false);
    const q = query(c, where('date', '>=', '2026-10-02'), orderBy('date', 'desc'), limit(5));
    const snap = await getDocs(q);
    expect(snap.docs.map((d) => d.id)).toEqual(['b']);
    expect(snap.docs[0]!.ref.path).toBe('users/u/householdTransactions/b');
    expect(snap.empty).toBe(false);
  });
  it('addDoc יוצר מזהה, updateDoc ו-deleteDoc', async () => {
    const c = collection(db, 'messages');
    const ref = await addDoc(c, { uid: 'u', text: 'x' });
    expect(ref.id).toHaveLength(15);
    await updateDoc(ref, { text: 'y' });
    expect((await getDoc(ref)).data()?.text).toBe('y');
    await deleteDoc(ref);
    expect((await getDoc(ref)).exists()).toBe(false);
  });
  it('writeBatch ו-increment עם merge', async () => {
    const u = doc(db, 'users', 'u', 'usage', 'main');
    const b = writeBatch(db);
    b.set(u, { days: { d1: increment(1) } }, { merge: true });
    b.set(doc(db, 'x', '1'), { v: 1 });
    await b.commit();
    await setDoc(u, { days: { d1: increment(2) } }, { merge: true });
    expect((await getDoc(u)).data()).toEqual({ days: { d1: 3 } });
  });
  it('onSnapshot עם ובלי options מקבל עדכונים ומפסיק אחרי unsubscribe', async () => {
    const ref = doc(db, 'users', 'u');
    const seen: (boolean)[] = [];
    const off = onSnapshot(ref, { includeMetadataChanges: true }, (s) => seen.push(s.exists()));
    const seenQ: number[] = [];
    const offQ = onSnapshot(collection(db, 'users'), (s) => seenQ.push(s.size));
    await Promise.resolve();
    await setDoc(ref, { a: 1 });
    off(); offQ();
    await setDoc(doc(db, 'users', 'v'), { a: 1 });
    expect(seen).toEqual([false, true]);
    expect(seenQ).toEqual([0, 1]);
  });
  it('מעבר למסד אחר מרענן את ההאזנות', async () => {
    const seen: number[] = [];
    const off = onSnapshot(collection(db, 'users'), (s) => seen.push(s.size));
    await Promise.resolve();
    const other = new LocalDb();
    other.set('users/z', { a: 1 });
    setActiveDb(other);
    off();
    expect(seen).toEqual([0, 1]);
  });
});

describe('local transaction attempts', () => {
  it('retries after a concurrent local update and applies only the latest staged write', async () => {
    const entry = doc(db, 'users', 'synthetic', 'householdTransactions', 'entry');
    await setDoc(entry, { amountAgorot: 1200 });
    let attempts = 0;

    const result = await runTransaction(db, async transaction => {
      attempts += 1;
      const existing = (await transaction.get(entry)).data()?.amountAgorot as number;
      if (attempts === 1) await updateDoc(entry, { amountAgorot: 1500 });
      transaction.set(entry, { amountAgorot: existing + 100 });
      return existing;
    });

    expect(attempts).toBe(2);
    expect(result).toBe(1500);
    expect((await getDoc(entry)).data()).toEqual({ amountAgorot: 1600 });
  });

  it('does not apply staged changes after the active local account changes', async () => {
    const original = new LocalDb();
    const next = new LocalDb();
    const entry = doc(db, 'users', 'synthetic', 'householdTransactions', 'entry');
    original.set(entry.path, { amountAgorot: 1200 });
    setActiveDb(original);

    await expect(runTransaction(db, async transaction => {
      expect((await transaction.get(entry)).exists()).toBe(true);
      transaction.set(entry, { amountAgorot: 1700 });
      setActiveDb(next);
    })).rejects.toMatchObject({ code: 'auth/user-mismatch' });

    expect(original.get(entry.path)?.data).toEqual({ amountAgorot: 1200 });
    expect(next.get(entry.path)).toBeNull();
  });

  it('applies staged writes and deletions together to local observers', async () => {
    const records = collection(db, 'users', 'synthetic', 'householdTransactions');
    const prior = doc(records, 'prior');
    const replacement = doc(records, 'replacement');
    await setDoc(prior, { amountAgorot: 1200 });
    const observed: string[][] = [];
    const unsubscribe = onSnapshot(records, snapshot => observed.push(snapshot.docs.map(record => record.id)));
    await Promise.resolve();

    await runTransaction(db, async transaction => {
      transaction.delete(prior);
      transaction.set(replacement, { amountAgorot: 1800 });
    });
    unsubscribe();

    expect(observed).toEqual([['prior'], ['replacement']]);
  });
});

it('awaits encrypted local persistence and retains the queued change on failure', async()=>{
 const local=new LocalDb(undefined,true);setActiveDb(local);
 const ref=doc(db,'users','synthetic','debts','debt');
 local.onDurableWrite=async()=>{throw Error('disk full')};
 await expect(setDoc(ref,{amountAgorot:100})).rejects.toThrow('disk full');
 expect(local.get(ref.path)?.data).toEqual({amountAgorot:100});
 expect(local.pendingGroupCount).toBe(1);
 let persisted=false;local.onDurableWrite=async()=>{persisted=true};
 await setDoc(ref,{amountAgorot:200});
 expect(persisted).toBe(true);expect(local.pendingGroupCount).toBe(2);
});

it('retains a transaction read-only prerequisite and pins batch to its original account',async()=>{
 const local=new LocalDb(undefined,true),other=new LocalDb(undefined,true);
 const prerequisite=doc(db,'users','synthetic','categories','category');
 const target=doc(db,'users','synthetic','debts','debt');
 local.applyRemote(prerequisite.path,{active:true});setActiveDb(local);
 await runTransaction(db,async tx=>{await tx.get(prerequisite);tx.set(target,{amountAgorot:100})});
 expect(local.nextGroup()?.reads).toEqual([{path:prerequisite.path,known:true,value:{active:true}},{path:target.path,known:true,value:null}]);
 const batch=writeBatch(db);batch.delete(target);setActiveDb(other);
 await expect(batch.commit()).rejects.toThrow('Account changed');
 expect(local.get(target.path)?.data).toEqual({amountAgorot:100});
 expect(other.pendingCount).toBe(0);
});
