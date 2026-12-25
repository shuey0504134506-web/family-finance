import { hasRecoverySession } from '../../../src/domain/recoverySession';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Storage } from '../core/session';
import type { DocData } from '../db/localDb';
import { auth_probe } from './probe';
import { Controller } from './controller';
import { createProfile } from './createRecords';
import { verifyAdminEmail } from '../shims/auth';
import { readRecovery, saveRecovery } from '../../../src/services/recoveryStore';
import { changePassword, deleteAccountAndData } from '../../../src/services/accountService';
import { deleteBusinessAndData } from '../../../src/services/businessService';

vi.mock('firebase/auth', () => import('../shims/auth'));
vi.mock('firebase/firestore', () => import('../shims/firestore'));
vi.mock('../../../src/firebase/config', () => import('../shims/config'));
import { functionsBackend } from '../shims/functionsBackend';
import { derivedCandidates } from '../core/recovery';
import type { CloudAuth, CloudUser } from '../sync/firebaseCloud';
import type { Cloud, Remote, Target } from '../sync/engine';
import { parentOf } from '../db/localDb';
import { applyAtomicGroup } from '../sync/atomicCommit';
import { groupDigest } from '../db/outbox';

const memory = (): Storage => { const f = new Map<string, string>(); return { read: async (n) => f.get(n) ?? null, write: async (n, t) => void f.set(n, t), remove: async (n) => void f.delete(n) }; };

class FakeCloudAuth implements CloudAuth {
  configured = true;
  users = new Map<string, { uid: string; password: string; name: string }>();
  docs = new Map<string, DocData>();
  signedIn: string | null = null;
  async signIn(email: string, password: string): Promise<CloudUser> {
    const u = this.users.get(email);
    if (!u || u.password !== password) throw Object.assign(new Error('x'), { code: 'auth/invalid-credential' });
    this.signedIn = email;
    return { uid: u.uid, email, displayName: u.name };
  }
  async signUp(email: string, password: string, name: string): Promise<CloudUser> { this.users.set(email, { uid: `uid-${email}`, password, name }); this.signedIn = email; return { uid: `uid-${email}`, email, displayName: name }; }
  async signOut() { this.signedIn = null; }
  async reauth() {}
  async changePassword(p: string) { this.users.get(this.signedIn!)!.password = p; }
  async resetEmail() {}
  async changeEmail() {}
  async deleteAccount() {}
  async verifyEmail(uid: string, send: boolean): Promise<'sent' | 'pending'> {
    if (!this.signedIn || this.users.get(this.signedIn)?.uid !== uid) throw new Error('auth/user-changed');
    return send ? 'sent' : 'pending';
  }
  async call() { return {}; }
  store(): Cloud {
    const docs = this.docs;
    return {
      async read(t: Target): Promise<Remote[]> { return [...docs].filter(([p, d]) => (t.kind === 'doc' ? p === t.path : parentOf(p) === t.path && (!t.where || d[t.where.field] === t.where.value))).map(([path, data]) => ({ path, data })); },
      async write(p, d) { docs.set(p, d); },
      async remove(p) { docs.delete(p); },
      async commitGroup(uid,group) {
        const staged=new Map<string,DocData|null>();
        await applyAtomicGroup({read:async path=>docs.get(path)??null,write:(path,value)=>{staged.set(path,value)},remove:path=>{staged.set(path,null)},receipt:(path,digest)=>{staged.set(path,{digest})}},uid,group,await groupDigest(group),()=>undefined);
        for(const [path,value] of staged) if(value===null)docs.delete(path);else docs.set(path,value);
      },
      watch: () => () => undefined,
    };
  }
}

let created: string[];
const make = (cloud = new FakeCloudAuth(), online = true) => {
  created = [];
  const c = new Controller(memory(), cloud, async (uid) => { created.push(uid); c.db!.set(`users/${uid}`, { firstName: 'דנה' }); }, { iterations: 1000, debounceMs: 5 }, () => online);
  return { c, cloud };
};
const input = { email: 'd@d.d', firstName: 'דנה', lastName: 'כהן', privacyAccepted: true };

describe('Controller', () => {
  beforeEach(() => auth_probe.reset());

  it('keeps a local vault when the cloud password has changed', async () => {
    const { c, cloud } = make();
    await c.boot();
    await c.signUpOnline(input, 'old-password-123');
    await c.syncNow();
    const id = c.getState().me!.id;
    await c.logout();
    cloud.users.get(input.email)!.password = 'new-password-123';
    await expect(c.firstOnlineLogin(input.email, 'new-password-123')).rejects.toMatchObject({ code: 'app/local-password-required' });
    expect(c.getState().accounts.some(a => a.id === id)).toBe(true);
    await c.unlock(id, 'old-password-123');
    expect(c.db!.get(`users/${id}`)?.data.firstName).toBe('דנה');
    await c.logout();
  });

  it('requires the local password before deleting a locked account', async () => {
    const { c } = make(undefined, false);
    await c.boot();
    const u = await c.signUpOffline(input, 'local-password');
    await c.logout();
    await expect(c.removeLocal(u.meta.id, 'wrong')).rejects.toThrow();
    expect(c.getState().accounts).toHaveLength(1);
    await c.removeLocal(u.meta.id, 'local-password');
    expect(c.getState().accounts).toHaveLength(0);
  });

  it('keeps the active vault after a failed logout write and retries without losing it', async () => {
    const storage = memory();
    const cloud = new FakeCloudAuth();
    const c = new Controller(storage, cloud, async () => undefined, { iterations: 1000 }, () => false);
    await c.boot();
    const vault = await c.signUpOffline(input, 'synthetic-password');
    const uid = vault.meta.uid;
    const row = `users/${uid}/householdTransactions/synthetic-entry`;
    c.db!.set(row, { amountAgorot: 1234 });
    vi.spyOn(storage, 'write').mockRejectedValueOnce(new Error('synthetic disk failure'));
    const cloudSignOut = vi.spyOn(cloud, 'signOut');

    await expect(c.logout()).rejects.toThrow('synthetic disk failure');
    expect(c.getState()).toMatchObject({ phase: 'in', me: { uid }, saveFailed: true });
    expect(c.db?.get(row)?.data.amountAgorot).toBe(1234);
    expect(hasRecoverySession(uid)).toBe(true);
    expect(cloudSignOut).not.toHaveBeenCalled();

    await c.logout();
    expect(c.getState()).toMatchObject({ phase: 'picker', me: null });
    expect(c.db).toBeNull();
    expect(auth_probe.user()).toBeNull();
    expect(hasRecoverySession(uid)).toBe(false);
    await c.unlock(vault.meta.id, 'synthetic-password');
    expect(c.db?.get(row)?.data.amountAgorot).toBe(1234);
    await c.logout();
  });

  it('clears the local account even if the cloud sign-out call fails', async () => {
    const { c, cloud } = make(undefined, false);
    await c.boot();
    const vault = await c.signUpOffline(input, 'synthetic-password');
    vi.spyOn(cloud, 'signOut').mockRejectedValueOnce(new Error('synthetic offline cloud'));
    await c.logout();
    expect(c.getState()).toMatchObject({ phase: 'picker', me: null, recoveryQuestions: null });
    expect(c.db).toBeNull();
    expect(auth_probe.user()).toBeNull();
    expect(hasRecoverySession(vault.meta.uid)).toBe(false);
  });

  it('reconnects manually after a transient sign-in failure', async () => {
    const { c, cloud } = make();
    await c.boot();
    await c.signUpOnline(input, 'test-password');
    await c.syncNow();
    const id = c.getState().me!.id;
    await c.logout();
    const signIn = cloud.signIn.bind(cloud);
    vi.spyOn(cloud, 'signIn').mockRejectedValueOnce(new Error('network')).mockImplementation(signIn);
    await c.unlock(id, 'test-password');
    await c.syncNow();
    expect(cloud.signedIn).toBe(input.email);
    await c.logout();
  });

  it('requires privacy consent for cloud registration and creates a local account without it', async () => {
    const cloud = new FakeCloudAuth();
    const c = new Controller(memory(), cloud, createProfile, { iterations: 1000 }, () => false);
    await c.boot();
    const unaccepted = { ...input, businessName: '', accountMode: 'both', privacyAccepted: false };
    await expect(c.signUpOnline(unaccepted, 'סיסמה-ארוכה-1')).rejects.toThrow('מדיניות הפרטיות');
    const local = await c.signUpOffline(unaccepted, 'סיסמה-ארוכה-1');
    expect(auth_probe.user()?.uid).toBe(local.meta.uid);
    expect(local.db.get(`users/${local.meta.uid}`)?.data).toMatchObject({ firstName: input.firstName });
    expect(local.db.get(`users/${local.meta.uid}`)?.data).not.toHaveProperty('privacyPolicyVersion');
    expect(local.db.get(`approvals/${local.meta.uid}`)?.data.status).toBe('approved');
    expect(cloud.docs.size).toBe(0);
    expect(cloud.signedIn).toBeNull();
    await c.logout();
  });

  it('חשבון אופליין: הרשמה, יציאה, כניסה ללא רשת, ושום דבר לא נשלח לענן', async () => {
    const { c, cloud } = make(undefined, false);
    await c.boot();
    await c.signUpOffline(input, 'סיסמה-ארוכה-1');
    expect(c.getState().phase).toBe('in');
    expect(c.getState().sync).toEqual({ kind: 'local' });
    expect(auth_probe.user()?.offlineOnly).toBe(true);
    await expect(verifyAdminEmail(auth_probe.user()!.uid, true)).rejects.toThrow('auth/operation-not-supported');
    expect(() => functionsBackend.call('aiAsk', { question: 'test' })).toThrow('functions/unavailable');
    c.db!.set('users/x/householdTransactions/t1', { amount: 5 });
    const id = c.getState().me!.id;
    await c.logout();
    expect(auth_probe.user()).toBeNull();
    expect(cloud.docs.size).toBe(0);
    await c.unlock(id, 'סיסמה-ארוכה-1');
    expect(c.db!.get('users/x/householdTransactions/t1')?.data.amount).toBe(5);
    await c.logout();
    await expect(c.unlock(id, 'שגויה-שגויה')).rejects.toThrow();
    expect(cloud.signedIn).toBeNull();
  });

  it('deletes a local business and its data without a network connection', async () => {
    const { c, cloud } = make(undefined, false);
    const password = 'offline-password-123';
    await c.boot();
    await c.signUpOffline(input, password);
    const uid = auth_probe.user()!.uid;
    const base = `users/${uid}`;
    c.db!.set(`${base}/businesses/first`, { name: 'first' });
    c.db!.set(`${base}/businesses/other`, { name: 'other' });
    c.db!.set(`${base}/businessTransactions/t1`, { businessId: 'first' });
    c.db!.set(`${base}/standingOrders/o1`, { scope: 'business', businessId: 'first' });
    c.db!.set(`${base}/attachments/t1`, { images: ['fixture'] });
    c.db!.set(`${base}/householdTransactions/h1`, { amount: 1 });
    vi.stubGlobal('navigator', { onLine: false });
    try {
      await deleteBusinessAndData(uid, 'first', true);
      expect(c.db!.get(`${base}/businesses/first`)).toBeFalsy();
      expect(c.db!.get(`${base}/businessTransactions/t1`)).toBeFalsy();
      expect(c.db!.get(`${base}/attachments/t1`)).toBeFalsy();
      expect(c.db!.get(`${base}/standingOrders/o1`)).toBeFalsy();
      expect(c.db!.get(`${base}/businesses/other`)).toBeTruthy();
      expect(c.db!.get(`${base}/householdTransactions/h1`)).toBeTruthy();
      expect(cloud.docs.size).toBe(0);
    } finally {
      vi.unstubAllGlobals();
      await c.logout();
    }
  });

  it('verifies the password and removes the local vault while offline', async () => {
    const { c, cloud } = make(undefined, false);
    const password = 'offline-password-123';
    await c.boot();
    await c.signUpOffline(input, password);
    const user = auth_probe.user()!;
    vi.stubGlobal('navigator', { onLine: false });
    try {
      await expect(deleteAccountAndData(user, 'wrong-password')).rejects.toMatchObject({ code: 'auth/invalid-credential' });
      expect(auth_probe.user()?.uid).toBe(user.uid);
      await deleteAccountAndData(user, password);
      expect(c.getState().accounts).toEqual([]);
      expect(auth_probe.user()).toBeNull();
      expect(cloud.docs.size).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('changes the local vault password and keeps backup recovery available after signing in again', async () => {
    const { c, cloud } = make(undefined, false);
    const cloudChangePassword = vi.spyOn(cloud, 'changePassword');
    const oldPassword = 'offline-password-123';
    const newPassword = 'offline-password-456';
    await c.boot();
    const local = await c.signUpOffline(input, oldPassword);
    const user = auth_probe.user()!;
    const path = `users/${user.uid}/householdTransactions/test`;
    c.db!.set(path, { amount: 5 });
    const salt = btoa('synthetic-salt01');
    const backupPassword = 'synthetic-backup-password';
    vi.stubGlobal('navigator', { onLine: false });
    try {
      await saveRecovery(user.uid, salt, backupPassword);
      await expect(changePassword(user, 'wrong-password', newPassword)).rejects.toMatchObject({ code: 'auth/invalid-credential' });
      await expect(readRecovery(user.uid, salt)).resolves.toBe(backupPassword);
      await expect(changePassword(user, oldPassword, newPassword)).resolves.toBe(true);
      expect(cloudChangePassword).not.toHaveBeenCalled();
      await c.logout();
      await expect(c.unlock(local.meta.id, oldPassword)).rejects.toThrow();
      await c.unlock(local.meta.id, newPassword);
      expect(c.db!.get(path)?.data.amount).toBe(5);
      await expect(readRecovery(user.uid, salt)).resolves.toBe(backupPassword);
    } finally {
      vi.unstubAllGlobals();
      await c.logout();
    }
  });

  it('חשבון מקוון: הרשמה מסנכרנת לענן, וכניסה ראשונה במחשב אחר מורידה את הנתונים', async () => {
    const a = make();
    await a.c.boot();
    await a.c.signUpOnline(input, 'סיסמה-ארוכה-1');
    await expect(verifyAdminEmail('uid-d@d.d', true)).resolves.toBe('sent');
    await expect(verifyAdminEmail('uid-d@d.d', false)).resolves.toBe('pending');
    await expect(verifyAdminEmail('other-uid', true)).rejects.toThrow('auth/operation-not-supported');
    a.c.db!.set('users/uid-d@d.d/householdTransactions/t1', { amount: 7 });
    await a.c.syncNow();
    expect(a.cloud.docs.get('users/uid-d@d.d/householdTransactions/t1')).toEqual({ amount: 7 });
    expect(a.cloud.docs.get('users/uid-d@d.d')).toEqual({ firstName: 'דנה' });

    const b = make(a.cloud);
    await b.c.boot();
    await b.c.firstOnlineLogin('d@d.d', 'סיסמה-ארוכה-1');
    expect(b.c.db!.get('users/uid-d@d.d/householdTransactions/t1')?.data.amount).toBe(7);
    expect(b.c.db!.hydrated).toBe(true);
  });

  it('כניסה ראשונה בלי אינטרנט נכשלת בהודעה ברורה, והחשבון לא נוצר', async () => {
    const { c } = make(undefined, false);
    await c.boot();
    await expect(c.firstOnlineLogin('x@x.x', 'whatever-123')).rejects.toMatchObject({ code: 'app/offline' });
    await expect(c.signUpOnline(input, 'סיסמה-ארוכה-1')).rejects.toMatchObject({ code: 'app/offline' });
    expect(c.getState().phase).toBe('picker');
  });

  it('שחזור סיסמה בחשבון אופליין דרך הבקר', async () => {
    const { c } = make(undefined, false);
    await c.boot();
    await c.signUpOffline(input, 'סיסמה-ישנה-1');
    const id = c.getState().me!.id;
    await c.setRecovery([0, 1, 2].map((i) => ({ kind: 'custom' as const, text: `שאלה ${i}` })), ['א1', 'ב2', 'ג3']);
    await c.logout();
    expect(await c.recoveryQuestions(id)).toHaveLength(3);
    await expect(c.recover(id, ['א1', 'ב2', 'לא'], 'חדשה-חדשה-1')).rejects.toThrow();
    await c.recover(id, ['א1', 'ב2', 'ג3'], 'חדשה-חדשה-1');
    expect(c.getState().phase).toBe('in');
    await c.logout();
    await c.unlock(id, 'חדשה-חדשה-1');
    expect(c.getState().phase).toBe('in');
  });

  it('סיסמה שונתה בענן: הכספת נפתחת בישנה, ואחר כך מאמצים את החדשה', async () => {
    const a = make();
    await a.c.boot();
    await a.c.signUpOnline(input, 'ישנה-ישנה-12');
    await a.c.logout();
    a.cloud.users.get('d@d.d')!.password = 'חדשה-חדשה-12';
    await a.c.unlock('uid-d@d.d', 'ישנה-ישנה-12');
    await new Promise((r) => setTimeout(r, 20));
    expect(a.c.getState().needsPasswordSync).toBe(true);
    await a.c.adoptCloudPassword('חדשה-חדשה-12');
    expect(a.c.getState().needsPasswordSync).toBe(false);
    await a.c.logout();
    await a.c.unlock('uid-d@d.d', 'חדשה-חדשה-12');
    expect(a.c.getState().phase).toBe('in');
  });
});

describe('רענון שחזור בכניסה', () => {
  it('עריכת פעולה ישנה לא מנעילה את השחזור', async () => {
    const { c } = make(undefined, false);
    await c.boot();
    await c.signUpOffline(input, 'סיסמה-ארוכה-1');
    const uid = c.getState().me!.uid;
    const id = c.getState().me!.id;
    const tx = (n: string, type: string, amount: number, name: string, cat: string, day: string) => c.db!.set(`users/${uid}/householdTransactions/${n}`, { type, amountAgorot: amount, date: `2020-05-${day}`, counterparty: name, categoryName: cat });
    tx('a', 'income', 1000000, 'משכורת', 'משכורת', '01');
    tx('b', 'expense', 50000, 'שופרסל', 'מזון', '03');
    tx('c', 'expense', 450000, 'משכיר', 'דיור', '05');
    tx('d', 'expense', 30000, 'פז', 'רכב', '09');
    const cand = derivedCandidates(c.txByScope(), '2026-10').find((x) => x.question.template === 'top-expense-name')!;
    await c.setRecovery([cand.question, { kind: 'custom', text: 'האוכל האהוב עליך?' }, { kind: 'custom', text: 'שם הכלב הראשון?' }], [cand.answer, 'פיצה', 'רקס']);
    c.db!.update(`users/${uid}/householdTransactions/b`, { amountAgorot: 900000 });
    await c.logout();
    await c.unlock(id, 'סיסמה-ארוכה-1');
    await c.logout();
    await c.recover(id, ['שופרסל', 'פיצה', 'רקס'], 'חדשה-חדשה-1');
    expect(c.getState().phase).toBe('in');
  });
});

it('preserves unsynced local transactions when the account index is missing', async () => {
  const storage = memory();
  const cloud = new FakeCloudAuth();
  let online = true;
  const build = () => new Controller(storage, cloud, async () => undefined,
    { iterations: 1000, debounceMs: 5 }, () => online);
  const a = build();
  await a.boot();
  await a.signUpOnline(input, 'synthetic-password');
  await a.syncNow();
  const id = a.getState().me!.id;
  const path = `users/${id}/householdTransactions/unsynced`;
  online = false;
  a.setOnline(false);
  a.db!.set(path, { amountAgorot: 3199 });
  await a.logout();
  expect(cloud.docs.has(path)).toBe(false);
  await storage.remove('accounts.json');

  online = true;
  const b = build();
  await b.boot();
  expect(b.getState().accounts).toEqual([]);
  await b.firstOnlineLogin(input.email, 'synthetic-password');
  expect(b.db!.get(path)?.data.amountAgorot).toBe(3199);
  await b.logout();
  expect(b.getState().accounts.map(row => row.id)).toContain(id);
});

it('never replaces an orphaned vault when the cloud and local passwords differ', async () => {
  const storage = memory();
  const cloud = new FakeCloudAuth();
  let online = true;
  const build = () => new Controller(storage, cloud, async () => undefined,
    { iterations: 1000, debounceMs: 5 }, () => online);
  const a = build();
  await a.boot();
  await a.signUpOnline(input, 'old-local-password');
  await a.syncNow();
  const id = a.getState().me!.id;
  const path = `users/${id}/householdTransactions/unsynced`;
  online = false;
  a.setOnline(false);
  a.db!.set(path, { amountAgorot: 4999 });
  await a.logout();
  const original = await storage.read(`vault-${id}.json`);
  await storage.remove('accounts.json');
  cloud.users.get(input.email)!.password = 'new-cloud-password';

  online = true;
  const b = build();
  await b.boot();
  await expect(b.firstOnlineLogin(input.email, 'new-cloud-password')).rejects
    .toMatchObject({ code: 'app/local-password-required' });
  expect(await storage.read(`vault-${id}.json`)).toBe(original);
  expect(cloud.docs.has(path)).toBe(false);
  expect(cloud.signedIn).toBeNull();
  expect(b.getState().phase).toBe('picker');
  expect(b.getState().accounts.map(row => row.id)).toContain(id);
  await b.unlock(id, 'old-local-password');
  expect(b.db!.get(path)?.data.amountAgorot).toBe(4999);
  await b.logout();
});
