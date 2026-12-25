import { describe, expect, it } from 'vitest';
import { LocalDb, parentOf, type DocData } from '../db/localDb';
import { SyncEngine, type Cloud, type Remote, type Target } from './engine';
import { groupDigest, type OutboxGroup } from '../db/outbox';
import { applyAtomicGroup } from './atomicCommit';

class FakeCloud implements Cloud {
  docs = new Map<string, DocData>();
  down = false;
  denied = new Set<string>();
  writes: string[] = [];
  private watchers: { t: Target; cb: (l: Remote[]) => void }[] = [];
  private list(t: Target): Remote[] {
    return [...this.docs].filter(([p, d]) => (t.kind === 'doc' ? p === t.path : parentOf(p) === t.path && (!t.where || d[t.where.field] === t.where.value))).map(([path, data]) => ({ path, data: structuredClone(data) }));
  }
  deniedRead = new Set<string>();
  async read(t: Target) { this.check(); if (this.deniedRead.has(t.path)) throw Object.assign(new Error('x'), { code: 'permission-denied' }); return this.list(t); }
  async write(p: string, d: DocData) { this.check(); if (this.denied.has(p)) throw Object.assign(new Error('x'), { code: 'permission-denied' }); this.writes.push(p); this.docs.set(p, structuredClone(d)); this.fire(); }
  async remove(p: string) { this.check(); this.docs.delete(p); this.fire(); }
  async commitGroup(uid: string, group: OutboxGroup) {
    this.check();
    const staged = new Map<string, DocData | null>();
    // Mirror receipt+all-or-nothing transaction; no real provider calls.
    await applyAtomicGroup({
      read: async p => this.docs.get(p) ?? null,
      write: (p,d) => { if(this.denied.has(p)) throw Object.assign(Error('denied'),{code:'permission-denied'}); staged.set(p,structuredClone(d)); },
      remove: p => { if(this.denied.has(p)) throw Object.assign(Error('denied'),{code:'permission-denied'}); staged.set(p,null); },
      receipt: (p,digest) => { staged.set(p,{digest}); },
    },uid,group,await groupDigest(group),()=>undefined);
    for(const [p,d] of staged){ if(d===null)this.docs.delete(p);else this.docs.set(p,d); if(!p.includes('/desktopSyncReceipts/'))this.writes.push(p); }
    this.fire();
  }
  watch(t: Target, cb: (l: Remote[]) => void) { const w = { t, cb }; this.watchers.push(w); return () => { this.watchers = this.watchers.filter((x) => x !== w); }; }
  fire() { for (const w of this.watchers) w.cb(this.list(w.t)); }
  private check() { if (this.down) throw Object.assign(new Error('net'), { code: 'unavailable' }); }
}

const U = 'u1';
const tx = `users/${U}/householdTransactions`;
const make = (cloud: FakeCloud, db = new LocalDb(undefined, true)) => ({ db, eng: new SyncEngine(db, cloud, U, null, () => undefined, 5) });

describe('SyncEngine', () => {
  it('preserves a local edit made while an earlier cloud write is in flight', async () => {
    const c = new FakeCloud();
    const { db, eng } = make(c);
    const path = `${tx}/race`;
    const write = c.commitGroup.bind(c);
    c.commitGroup = async (uid, group) => { if (group.writes[0]?.value?.v === 1) db.set(path, { v: 2 }); await write(uid,group); };
    db.set(path, { v: 1 });
    await eng.syncNow();
    expect(db.get(path)?.data.v).toBe(2);
    expect(db.pendingPaths()).toEqual([[path, 'set']]);
    await eng.syncNow();
    expect(c.docs.get(path)).toEqual({ v: 2 });
    expect(db.pendingPaths()).toEqual([]);
  });
  it('does not continue cloud writes after the session is stopped', async () => {
    const c = new FakeCloud();
    const { db, eng } = make(c);
    const write = c.commitGroup.bind(c);
    c.commitGroup = async (uid,group) => { await write(uid,group); eng.stop(); };
    db.set(`${tx}/one`, { v: 1 });
    db.set(`${tx}/two`, { v: 2 });
    await eng.syncNow();
    expect(c.docs.has(`${tx}/two`)).toBe(false);
    expect(db.pendingPaths()).toContainEqual([`${tx}/two`, 'set']);
  });
  it('מושך הרשאת AI והיסטוריה לחשבון מקוון בלבד ומסנכרן שיחה', async () => {
    const c = new FakeCloud();
    c.docs.set(`aiAccess/${U}`, { enabled: true });
    const { db, eng } = make(c);
    await eng.syncNow();
    expect(db.get(`aiAccess/${U}`)?.data.enabled).toBe(true);
    db.set(`users/${U}/aiChats/test`, { title: 'test' });
    await eng.syncNow();
    expect(c.docs.get(`users/${U}/aiChats/test`)).toEqual({ title: 'test' });
    c.docs.delete(`aiAccess/${U}`);
    await eng.syncNow();
    expect(db.get(`aiAccess/${U}`)).toBeNull();
  });
  it('דוחף כתיבות ומחיקות ממתינות ומנקה את התור', async () => {
    const c = new FakeCloud();
    c.docs.set(`${tx}/old`, { v: 0 });
    const { db, eng } = make(c);
    db.applyRemote(`${tx}/old`, { v: 0 });
    db.set(`${tx}/new`, { v: 1 });
    db.delete(`${tx}/old`);
    await eng.syncNow();
    expect(c.docs.get(`${tx}/new`)).toEqual({ v: 1 });
    expect(c.docs.has(`${tx}/old`)).toBe(false);
    expect(db.pendingPaths()).toEqual([]);
  });
  it('יעד שהכללים אוסרים לקרוא אינו עוצר את משיכת שאר הנתונים', async () => {
    const c = new FakeCloud();
    c.deniedRead.add(`approvals/${U}`);
    c.deniedRead.add(`users/${U}`);
    c.docs.set(`${tx}/fromPhone`, { v: 7 });
    const { db, eng } = make(c);
    await eng.syncNow();
    expect(db.get(`${tx}/fromPhone`)?.data).toEqual({ v: 7 });
  });
  it('מושך מהענן, כולל מחיקה שנעשתה במכשיר אחר', async () => {
    const c = new FakeCloud();
    c.docs.set(`${tx}/a`, { v: 1 });
    const { db, eng } = make(c);
    await eng.syncNow();
    expect(db.get(`${tx}/a`)?.data).toEqual({ v: 1 });
    c.docs.delete(`${tx}/a`);
    await eng.syncNow();
    expect(db.get(`${tx}/a`)).toBeNull();
  });
  it('כתיבה מקומית שלא עלתה לא נמחקת ולא נדרסת במשיכה', async () => {
    const c = new FakeCloud();
    c.docs.set(`${tx}/a`, { v: 'cloud' });
    const { db, eng } = make(c);
    await eng.syncNow();
    c.down = true;
    db.update(`${tx}/a`, { v: 'local' });
    db.set(`${tx}/b`, { v: 'only-local' });
    await eng.syncNow();
    expect(db.get(`${tx}/a`)?.data.v).toBe('local');
    expect(db.pendingPaths()).toHaveLength(2);
    c.down = false;
    await eng.syncNow();
    expect(c.docs.get(`${tx}/a`)).toEqual({ v: 'local' });
    expect(c.docs.get(`${tx}/b`)).toEqual({ v: 'only-local' });
    expect(db.pendingPaths()).toEqual([]);
  });
  it('אופליין: אין שגיאה, הסטטוס offline, ושום דבר לא אובד', async () => {
    const c = new FakeCloud();
    const { db, eng } = make(c);
    c.down = true;
    db.set(`${tx}/a`, { v: 1 });
    const seen: string[] = [];
    eng.onStatus((s) => seen.push(s.kind));
    await eng.syncNow();
    expect(seen.at(-1)).toBe('offline');
    expect(db.get(`${tx}/a`)).not.toBeNull();
  });
  it('rejecting one group does not publish later dependent groups', async () => {
    const c = new FakeCloud();
    c.denied.add(`${tx}/bad`);
    const { db, eng } = make(c);
    db.set(`${tx}/bad`, { v: 1 });
    db.set(`${tx}/good`, { v: 1 });
    const seen: string[] = [];
    eng.onStatus((s) => seen.push(s.kind));
    await eng.syncNow();
    expect(c.docs.has(`${tx}/good`)).toBe(false);
    expect(db.pendingPaths().map(([p]) => p)).toEqual([`${tx}/bad`,`${tx}/good`]);
    expect(seen.at(-1)).toBe('error');
  });
  it('הודעות: נמשכות רק של המשתמש, ולא נמחקות הודעות של אחרים שלא אצלנו', async () => {
    const c = new FakeCloud();
    c.docs.set('messages/m1', { uid: U, text: 'hi' });
    c.docs.set('messages/m2', { uid: 'other', text: 'no' });
    const { db, eng } = make(c);
    await eng.syncNow();
    expect(db.get('messages/m1')).not.toBeNull();
    expect(db.get('messages/m2')).toBeNull();
  });
  it('האזנה בזמן אמת מעדכנת, וסנכרון ראשון מסמן hydrated', async () => {
    const c = new FakeCloud();
    const db = new LocalDb(undefined, true);
    db.hydrated = false;
    const { eng } = make(c, db);
    eng.start();
    await new Promise((r) => setTimeout(r, 30));
    expect(db.hydrated).toBe(true);
    c.docs.set(`${tx}/rt`, { v: 9 });
    c.fire();
    expect(db.get(`${tx}/rt`)?.data).toEqual({ v: 9 });
    db.set(`${tx}/loc`, { v: 1 });
    await new Promise((r) => setTimeout(r, 60));
    expect(c.docs.get(`${tx}/loc`)).toEqual({ v: 1 });
    eng.stop();
  });
});

describe('reconnection and indexed collection reconciliation', () => {
  it('sends a persisted offline edit once across overlapping reconnects', async () => {
    const cloud = new FakeCloud();
    const original = new LocalDb(undefined, true);
    const path = tx + '/offline';
    original.set(path, { amount: 123 });
    const { db, eng } = make(cloud, new LocalDb(original.state, true));
    eng.setOnline(false);
    eng.start();
    eng.start();
    expect(db.pendingCount).toBe(1);
    eng.setOnline(true);
    eng.setOnline(true);
    await Promise.all([eng.syncNow(), eng.syncNow()]);
    expect(cloud.writes).toEqual([path]);
    expect(db.pendingCount).toBe(0);
    expect(db.get(path)?.data).toEqual({ amount: 123 });
    eng.stop();
  });

  it('removes only missing direct children within the current account and query', async () => {
    const keep = [tx + '/a/items/b', 'users/u2/householdTransactions/a', 'messages/other'];
    const docs = Object.fromEntries([...keep, tx + '/a', 'messages/self'].map(path => [path, { uid: path === 'messages/other' ? 'u2' : U }]));
    const {db, eng} = make(new FakeCloud(), new LocalDb({docs, outbox:{}}, true));
    await eng.syncNow();
    expect(Object.keys(db.state.docs)).toEqual(keep);
    expect(db.collectionPaths(tx)).toEqual([]);
    expect(db.pendingCount).toBe(0);
  });
});

it('syncs account photos, background presets and explicit removal on Windows', async () => {
  const cloud = new FakeCloud();
  const { db, eng } = make(cloud);
  const photo = `users/${U}/appearance/photo`;
  const background = `users/${U}/appearance/background`;
  cloud.docs.set(photo, { value: 'data:image/jpeg;base64,/9j/2Q==' });
  cloud.docs.set(background, { value: 'preset:lake' });
  await eng.syncNow();
  expect(db.get(photo)?.data).toEqual(cloud.docs.get(photo));
  expect(db.get(background)?.data.value).toBe('preset:lake');
  db.set(photo, { value: null });
  await eng.syncNow();
  expect(cloud.docs.get(photo)).toEqual({ value: null });
});

it('remote conflict leaves all writes in a multi-doc group pending and blocks dependent groups', async () => {
  const cloud=new FakeCloud(), {db,eng}=make(cloud);
  const p=tx+'/a', q=tx+'/b', category='users/u1/categories/c';
  cloud.docs.set(p,{v:1}); cloud.docs.set(category,{active:true});
  await eng.syncNow();
  db.batch([()=>db.delete(p),()=>db.set(q,{v:1})],[{path:category,known:true,value:{active:true}}]);
  db.set(q,{v:3});
  cloud.docs.set(category,{active:false});
  await eng.syncNow();
  expect(cloud.docs.get(p)).toEqual({v:1});
  expect(cloud.docs.has(q)).toBe(false);
  expect(db.get(q)?.data).toEqual({v:3});
  expect(db.pendingGroupCount).toBe(2);
  expect(eng.status).toMatchObject({kind:'error',conflict:'changed'});
});

it('stale desktop debt conflicts instead of erasing a mobile payment', async () => {
  const cloud=new FakeCloud(), {db,eng}=make(cloud);
  const path='users/u1/debts/d';
  const base={amountAgorot:100000,payments:[]};
  const phone={amountAgorot:100000,payments:[{id:'phone',amountAgorot:10000}]};
  const local={amountAgorot:100000,payments:[{id:'desktop',amountAgorot:20000}]};
  cloud.docs.set(path,base); await eng.syncNow(); db.set(path,local);
  cloud.docs.set(path,phone);
  await eng.syncNow();
  expect(cloud.docs.get(path)).toEqual(phone);
  expect(db.get(path)?.data).toEqual(local);
  expect(db.pendingGroupCount).toBe(1);
  expect(eng.status).toMatchObject({kind:'error',conflict:'changed'});
});

it('a lost remote acknowledgement retries the same persistent receipt, then writes a newer local edit', async () => {
  const cloud=new FakeCloud(), {db,eng}=make(cloud);
  const path=tx+'/lost';db.set(path,{v:1});
  const first=db.nextGroup()!;
  const commit=cloud.commitGroup.bind(cloud);
  cloud.commitGroup=async(uid,group)=>{await commit(uid,group);db.set(path,{v:2});throw Object.assign(Error('lost ack'),{code:'unavailable'});};
  await eng.syncNow();
  expect(db.pendingGroupCount).toBe(2);
  expect(cloud.docs.get(path)).toEqual({v:1});
  cloud.commitGroup=commit;
  const copy=new LocalDb(JSON.parse(JSON.stringify(db.state)),true);
  const reopened=make(cloud,copy);
  expect(copy.nextGroup()?.id).toBe(first.id);
  await reopened.eng.syncNow();
  expect(cloud.writes).toEqual([path,path]);
  expect(cloud.docs.get(path)).toEqual({v:2});
  expect(copy.pendingCount).toBe(0);
});

it('unknown legacy queue stays pending instead of guessing a remote base',async()=>{
  const path=tx+'/legacy';
  const cloud=new FakeCloud();cloud.docs.set(path,{v:99});
  const db=new LocalDb({docs:{[path]:{v:1}},outbox:{[path]:'set'}},true);
  const {eng}=make(cloud,db); await eng.syncNow();
  expect(cloud.docs.get(path)).toEqual({v:99});
  expect(db.get(path)?.data).toEqual({v:1});
  expect(eng.status).toMatchObject({kind:'error',conflict:'legacy'});
});

it('does not send a group before its encrypted persistence succeeds', async()=>{
  const cloud=new FakeCloud(), db=new LocalDb(undefined,true);
  db.set(tx+'/durability',{v:1});
  const eng=new SyncEngine(db,cloud,U,null,()=>undefined,5,async()=>{throw Error('disk full')});
  await eng.syncNow();
  expect(cloud.writes).toEqual([]);
  expect(db.pendingGroupCount).toBe(1);
  expect(eng.status.kind).toBe('error');
});

it('continues local editing behind a blocked group without sending dependent or newer writes',async()=>{
  const cloud=new FakeCloud(), {db,eng}=make(cloud);
  const a=tx+'/conflict',b=tx+'/later';
  cloud.docs.set(a,{v:1});await eng.syncNow();db.set(a,{v:2});cloud.docs.set(a,{v:3});
  await eng.syncNow();expect(eng.status).toMatchObject({kind:'error',conflict:'changed'});
  db.set(b,{v:4});
  const copy=new LocalDb(JSON.parse(JSON.stringify(db.state)),true), restarted=make(cloud,copy);
  await restarted.eng.syncNow();
  expect(cloud.docs.get(a)).toEqual({v:3});expect(cloud.docs.has(b)).toBe(false);
  expect(copy.get(a)?.data).toEqual({v:2});expect(copy.get(b)?.data).toEqual({v:4});
  expect(copy.pendingGroupCount).toBe(2);
});

it('normal vault upgrade with zero pending keeps sync functional',async()=>{
  const path=tx+'/existing', cloud=new FakeCloud();cloud.docs.set(path,{v:1});
  const db=new LocalDb({docs:{[path]:{v:1}},outbox:{}},true);
  const {eng}=make(cloud,db);
  expect(db.hasLegacyPending()).toBe(false);
  await eng.syncNow();db.set(path,{v:2});await eng.syncNow();
  expect(cloud.docs.get(path)).toEqual({v:2});expect(db.pendingCount).toBe(0);
});
