import { describe, expect, it } from 'vitest';
import { Session, WrongPassword, type Storage } from './session';

const memory = (): Storage & { files: Map<string, string> } => {
  const files = new Map<string, string>();
  return { files, read: async (n) => files.get(n) ?? null, write: async (n, t) => void files.set(n, t), remove: async (n) => void files.delete(n) };
};
const opts = { iterations: 1000, debounceMs: 5 };
const Q = [0, 1, 2].map((i) => ({ kind: 'custom' as const, text: `שאלה ${i} לבדיקה` }));

describe('Session', () => {
  it('חשבון אופליין: נוצר, נשמר מוצפן, ונפתח מחדש עם הנתונים', async () => {
    const st = memory();
    const s = new Session(st, opts);
    const a = await s.createOffline({ email: 'a@b.c', displayName: 'דנה' }, 'סיסמה-ארוכה');
    expect(a.meta.kind).toBe('offline');
    expect(a.db.get(`approvals/${a.meta.uid}`)?.data.status).toBe('approved');
    a.db.set(`users/${a.meta.uid}/householdTransactions/t1`, { counterparty: 'שופרסל', amount: 41200 });
    await a.flush();
    const disk = [...st.files.values()].join('');
    expect(disk).not.toContain('שופרסל');
    expect(a.db.pendingPaths()).toEqual([]);
    await a.lock();

    const b = await new Session(st, opts).unlock(a.meta.id, 'סיסמה-ארוכה');
    expect(b.db.get(`users/${a.meta.uid}/householdTransactions/t1`)?.data.amount).toBe(41200);
    await expect(new Session(st, opts).unlock(a.meta.id, 'לא נכון')).rejects.toBeInstanceOf(WrongPassword);
  });

  it('שינוי נשמר אוטומטית אחרי debounce בלי flush ידני', async () => {
    const st = memory();
    const s = new Session(st, opts);
    const a = await s.createOffline({ email: '', displayName: 'x' }, 'pw-pw-pw-pw');
    a.db.set('users/q/settings/main', { v: 1 });
    await new Promise((r) => setTimeout(r, 60));
    const b = await new Session(st, opts).unlock(a.meta.id, 'pw-pw-pw-pw');
    expect(b.db.get('users/q/settings/main')?.data.v).toBe(1);
  });

  it('retries a failed vault write and retains the latest data', async () => {
    const st = memory();
    const s = new Session(st, opts);
    const a = await s.createOffline({ email: '', displayName: 'test' }, 'test-password');
    const original = st.write;
    let fail = true;
    st.write = async (n, t) => { if (fail) { fail = false; throw new Error('ENOSPC'); } await original(n, t); };
    a.db.set('users/test/settings/main', { v: 1 });
    await expect(a.flush()).rejects.toThrow('ENOSPC');
    a.db.set('users/test/settings/main', { v: 2 });
    await a.flush();
    await a.lock();
    const reopened = await s.unlock(a.meta.id, 'test-password');
    expect(reopened.db.get('users/test/settings/main')?.data.v).toBe(2);
  });

  it('חשבון מקוון עוקב אחרי outbox וזה נשמר בקובץ', async () => {
    const st = memory();
    const s = new Session(st, opts);
    const a = await s.createOnline({ uid: 'U1', email: 'e@e.e', displayName: 'ד' }, 'pw-pw-pw-pw');
    a.db.set('users/U1/settings/main', { v: 1 });
    await a.flush();
    const b = await new Session(st, opts).unlock('U1', 'pw-pw-pw-pw');
    expect(b.db.pendingPaths()).toEqual([['users/U1/settings/main', 'set']]);
  });

  it('שחזור סיסמה בשלוש תשובות', async () => {
    const st = memory();
    const s = new Session(st, opts);
    const a = await s.createOffline({ email: '', displayName: 'x' }, 'old-old-old');
    a.db.set('users/q/settings/main', { v: 7 });
    await a.setRecovery(Q, ['פיצה', 'רקס', 'חיפה']);
    await a.lock();
    const s2 = new Session(st, opts);
    expect((await s2.recoveryQuestions(a.meta.id))?.map((q) => q.text)).toEqual(Q.map((q) => q.text));
    await expect(s2.recover(a.meta.id, ['פיצה', 'רקס', 'עכו'], 'new-new-new')).rejects.toBeInstanceOf(WrongPassword);
    const r = await s2.recover(a.meta.id, ['פיצה ', 'רקס', 'חיפה'], 'new-new-new');
    expect(r.db.get('users/q/settings/main')?.data.v).toBe(7);
    await r.lock();
    await expect(s2.unlock(a.meta.id, 'old-old-old')).rejects.toBeInstanceOf(WrongPassword);
    expect((await s2.unlock(a.meta.id, 'new-new-new')).meta.id).toBe(a.meta.id);
  });

  it('החלפת סיסמה, רשימת חשבונות ומחיקה', async () => {
    const st = memory();
    const s = new Session(st, opts);
    const a = await s.createOffline({ email: '', displayName: 'x' }, 'aaaa-aaaa-aa');
    const b = await s.createOffline({ email: '', displayName: 'y' }, 'bbbb-bbbb-bb');
    expect(await s.list()).toHaveLength(2);
    await a.changePassword('cccc-cccc-cc');
    await expect(s.unlock(a.meta.id, 'aaaa-aaaa-aa')).rejects.toBeInstanceOf(WrongPassword);
    await s.unlock(a.meta.id, 'cccc-cccc-cc');
    await s.remove(b.meta.id);
    expect((await s.list()).map((m) => m.id)).toEqual([a.meta.id]);
  });
});

it('flushLatest persists intervening edits and sync metadata before it resolves', async () => {
  const store = memory();
  const session = new Session(store, { ...opts, debounceMs: 60_000 });
  const account = await session.createOnline({
    uid: 'synthetic-replay', email: 'test@example.invalid', displayName: 'Synthetic',
  }, 'synthetic-password');
  const key = 'users/synthetic-replay/settings/main';
  const originalWrite = store.write;
  let startWrite!: () => void;
  let releaseWrite!: () => void;
  const started = new Promise<void>(resolve => { startWrite = resolve; });
  const released = new Promise<void>(resolve => { releaseWrite = resolve; });
  let writes = 0;
  store.write = async (name, text) => {
    if (++writes === 1) {
      startWrite();
      await released;
    }
    await originalWrite(name, text);
  };
  account.db.set(key, { v: 1 });
  const close = account.flushLatest();
  await started;
  account.lastSync = 123;
  account.db.set(key, { v: 2 });
  releaseWrite();
  await close;
  expect(writes).toBe(2);

  const reopened = await session.unlock(account.meta.id, 'synthetic-password');
  expect(reopened.db.get(key)?.data.v).toBe(2);
  expect(reopened.db.pendingPaths()).toEqual([[key, 'set']]);
  expect(reopened.lastSync).toBe(123);
});

it('freezes edits during lock and keeps the key usable after a failed write', async () => {
  const st = memory();
  const session = new Session(st, opts);
  const account = await session.createOffline({ email: '', displayName: 'x' }, 'test');
  const write = st.write;
  st.write = async () => { throw Error('disk full'); };
  const closing = account.lock();
  expect(() => account.db.set('a/b', { n: 1 })).toThrow('locked');
  await expect(closing).rejects.toThrow('disk full');
  st.write = write;
  account.db.set('a/b', { n: 2 });
  await Promise.all([account.lock(), account.lock()]);
  expect(() => account.db.delete('a/b')).toThrow('locked');
  expect((await session.unlock(account.meta.id, 'test')).db.get('a/b')?.data.n).toBe(2);
});

it('encrypted recovery copy retains the immutable pending groups without plaintext ledger', async () => {
  const original = memory();
  const session = new Session(original, {iterations:1000,debounceMs:1});
  const u = await session.createOnline({uid:'recover',email:'recover@example.com',displayName:'Recovery'},'password-123');
  const path='users/recover/debts/d';
  u.db.set(path,{note:'unique-private-debt-marker',amountAgorot:123});
  const pending=u.db.nextGroup()!;
  const copy=await u.exportEncryptedVault();
  expect(copy).not.toContain('unique-private-debt-marker');
  const recovered=memory();
  await recovered.write('vault-recover.json',copy);
  const opened=await new Session(recovered,{iterations:1000}).unlock('recover','password-123');
  expect(opened.db.nextGroup()).toEqual(pending);
  expect(opened.db.get(path)?.data).toEqual({note:'unique-private-debt-marker',amountAgorot:123});
  await u.lock();
  await expect(u.exportEncryptedVault()).rejects.toThrow();
});

it('refuses to create a vault over existing ciphertext even when the index was lost', async () => {
  const st = memory();
  const s = new Session(st, opts);
  const user = { uid: 'synthetic-existing', email: 'example@example.invalid', displayName: 'Example' };
  const a = await s.createOnline(user, 'old-password');
  const name = `vault-${user.uid}.json`;
  const path = `users/${user.uid}/householdTransactions/unsynced`;
  a.db.set(path, { amountAgorot: 4299 });
  await a.lock();
  const previous = await st.read(name);
  await st.remove('accounts.json');
  await expect(s.createOnline(user, 'new-password')).rejects
    .toMatchObject({ code: 'app/local-password-required' });
  expect(await st.read(name)).toBe(previous);
  const opened = await s.unlock(user.uid, 'old-password');
  expect(opened.db.get(path)?.data.amountAgorot).toBe(4299);
  expect(opened.db.pendingCount).toBe(1);
  await opened.lock();
});

it('rejects a vault stored under a different account identifier', async () => {
  const st = memory();
  const s = new Session(st, opts);
  const a = await s.createOnline({ uid: 'source', email: 'source@example.invalid', displayName: 'Source' }, 'same-password');
  await a.lock();
  const raw = (await st.read('vault-source.json'))!;
  await st.write('vault-destination.json', raw);
  await expect(s.unlock('destination', 'same-password')).rejects.toThrow('Vault account mismatch');
  expect(await st.read('vault-destination.json')).toBe(raw);
});

it('allows only one competing creation for the same local vault', async () => {
  const st = memory();
  const s = new Session(st, opts);
  const user = { uid: 'same-uid', email: 'example@example.invalid', displayName: 'Example' };
  const results = await Promise.allSettled([
    s.createOnline(user, 'first-password'),
    s.createOnline(user, 'second-password'),
  ]);
  expect(results[0]?.status).toBe('fulfilled');
  expect(results[1]?.status).toBe('rejected');
  expect(await s.list()).toHaveLength(1);
  await expect(s.unlock(user.uid, 'second-password')).rejects.toBeInstanceOf(WrongPassword);
  const opened = await s.unlock(user.uid, 'first-password');
  expect(opened.meta.uid).toBe(user.uid);
  await opened.lock();
});
