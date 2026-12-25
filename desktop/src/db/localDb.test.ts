import { describe, expect, it } from 'vitest';
import { IncrementValue, LocalDb } from './localDb';

const col = 'users/u1/householdTransactions';
const q = (extra: object = {}) => ({ collection: col, wheres: [], orders: [], ...extra });

describe('LocalDb', () => {
  it('set/get/delete', () => {
    const db = new LocalDb();
    db.set(`${col}/a`, { amount: 5, note: 'x' });
    expect(db.get(`${col}/a`)?.data).toEqual({ amount: 5, note: 'x' });
    db.delete(`${col}/a`);
    expect(db.get(`${col}/a`)).toBeNull();
  });
  it('merge ממזג עמוק ו-increment מצטבר', () => {
    const db = new LocalDb();
    const p = 'users/u1/usage/main';
    db.set(p, { days: { '2026-10-16': new IncrementValue(1) }, updatedAt: 1 }, true);
    db.set(p, { days: { '2026-10-16': new IncrementValue(1), '2026-10-17': new IncrementValue(1) } }, true);
    expect(db.get(p)?.data).toEqual({ days: { '2026-10-16': 2, '2026-10-17': 1 }, updatedAt: 1 });
  });
  it('update תומך בנתיב מנוקד וזורק על מסמך חסר', () => {
    const db = new LocalDb();
    expect(() => db.update(`${col}/zz`, { a: 1 })).toThrow();
    db.set(`${col}/a`, { m: { x: 1 } });
    db.update(`${col}/a`, { 'm.y': 2 });
    expect(db.get(`${col}/a`)?.data).toEqual({ m: { x: 1, y: 2 } });
  });
  it('שאילתות: סינון, מיון, limit, ורק תת-אוסף ישיר', () => {
    const db = new LocalDb();
    db.set(`${col}/a`, { date: '2026-10-01' });
    db.set(`${col}/b`, { date: '2026-10-05' });
    db.set(`${col}/c`, { date: '2026-10-09' });
    db.set(`users/u1/businessTransactions/d`, { date: '2026-10-07' });
    const ids = (r: { id: string }[]) => r.map((x) => x.id);
    expect(ids(db.list(q({ wheres: [{ field: 'date', op: '>=', value: '2026-10-05' }] })))).toEqual(['b', 'c']);
    expect(ids(db.list(q({ orders: [{ field: 'date', dir: 'desc' }], max: 2 })))).toEqual(['c', 'b']);
    expect(ids(db.list(q({ wheres: [{ field: 'date', op: '<=', value: '2026-10-05' }], orders: [{ field: 'date', dir: 'asc' }], max: 1 })))).toEqual(['a']);
  });
  it('batch הוא אטומי', () => {
    const db = new LocalDb();
    db.set(`${col}/a`, { v: 1 });
    expect(() => db.batch([() => db.set(`${col}/b`, { v: 2 }), () => db.update(`${col}/missing`, { v: 3 })])).toThrow();
    expect(db.get(`${col}/b`)).toBeNull();
    expect(db.get(`${col}/a`)).not.toBeNull();
  });
  it('listeners ו-onChange נקראים פעם אחת לכל batch', () => {
    const db = new LocalDb();
    let calls = 0;
    let saves = 0;
    db.subscribe(() => calls++);
    db.onChange = () => saves++;
    db.batch([() => db.set(`${col}/a`, { v: 1 }), () => db.set(`${col}/b`, { v: 1 })]);
    expect([calls, saves]).toEqual([1, 1]);
  });
  it('outbox רק בחשבון מסונכרן, ושינוי מרוחק לא דורס כתיבה ממתינה', () => {
    const offline = new LocalDb();
    offline.set(`${col}/a`, { v: 1 });
    expect(offline.pendingPaths()).toEqual([]);
    const db = new LocalDb(undefined, true);
    db.set(`${col}/a`, { v: 1 });
    db.applyRemote(`${col}/a`, { v: 99 });
    expect(db.get(`${col}/a`)?.data).toEqual({ v: 1 });
    db.ackGroup(db.nextGroup()!.id);
    db.applyRemote(`${col}/a`, { v: 99 });
    expect(db.get(`${col}/a`)?.data).toEqual({ v: 99 });
  });
  it('ack לא מנקה אם נכתב שוב בינתיים (set אחרי delete)', () => {
    const db = new LocalDb(undefined, true);
    db.set(`${col}/a`, { v: 1 });
    const id = db.nextGroup()!.id;
    db.delete(`${col}/a`);
    db.ackGroup(id);
    expect(db.pendingPaths()).toEqual([[`${col}/a`, 'delete']]);
  });
  it('keeps newer writes even when the same operation was already in flight', () => {
    const db = new LocalDb(undefined, true);
    const p = `${col}/a`;
    db.set(p, { v: 1 });
    const first = db.nextGroup()!.id;
    db.set(p, { v: 2 });
    db.ackGroup(first);
    expect(db.pendingPaths()).toEqual([[p, 'set']]);
    expect(db.get(p)?.data.v).toBe(2);
    db.ackGroup(db.nextGroup()!.id);
    expect(db.pendingPaths()).toEqual([]);
  });
  it('state הולך הלוך-חזור דרך JSON', () => {
    const db = new LocalDb(undefined, true);
    db.set(`${col}/a`, { v: 1, s: 'שלום' });
    const copy = new LocalDb(JSON.parse(JSON.stringify(db.state)), true);
    expect(copy.get(`${col}/a`)?.data).toEqual({ v: 1, s: 'שלום' });
    expect(copy.pendingPaths()).toHaveLength(1);
  });
});

it('persists immutable groups and captures read-only prerequisites', () => {
  const db = new LocalDb(undefined, true);
  const p = col + '/prior', q = col + '/new', category = 'users/u1/categories/c';
  db.applyRemote(p, {v:1}); db.applyRemote(category, {active:true});
  db.batch([() => db.delete(p), () => db.set(q,{v:1})], [{path:category, known:true, value:{active:true}}]);
  const first = db.nextGroup()!;
  expect(first.reads).toEqual([{path:category,known:true,value:{active:true}}, {path:p,known:true,value:{v:1}}, {path:q,known:true,value:null}]);
  expect(first.writes).toEqual([{path:p,value:null},{path:q,value:{v:1}}]);
  db.set(q,{v:2});
  const reopened = new LocalDb(JSON.parse(JSON.stringify(db.state)),true);
  expect(reopened.nextGroup()).toEqual(first);
  reopened.ackGroup(first.id);
  expect(reopened.nextGroup()?.reads).toEqual([{path:q,known:true,value:{v:1}}]);
  expect(reopened.pendingPaths()).toEqual([[q,'set']]);
});

it('quarantines legacy queues even when an overlapping new edit is persisted', () => {
  const p=col+'/old';
  const db=new LocalDb({docs:{[p]:{v:1}},outbox:{[p]:'set'}},true);
  db.set(p,{v:2});
  const reopened=new LocalDb(JSON.parse(JSON.stringify(db.state)),true);
  expect(reopened.hasLegacyPending()).toBe(true);
  expect(reopened.pendingPaths()).toEqual([[p,'set']]);
  expect(reopened.get(p)?.data).toEqual({v:2});
});

it('does not leave local writes or queue entries after an oversized batch', () => {
  const db=new LocalDb(undefined,true);
  expect(()=>db.batch(Array.from({length:401},(_,i)=>()=>db.set(col+'/'+i,{v:i})))).toThrow();
  expect(db.state).toEqual({docs:{},outbox:{}});
});

it('bounds persistent queue size before mutation and preserves all older pending writes',()=>{
  const db=new LocalDb(undefined,true);
  for(let i=0;i<2000;i++)db.set(col+'/'+i,{v:i});
  expect(()=>db.set(col+'/overflow',{v:2000})).toThrow('Pending sync queue full');
  expect(db.get(col+'/overflow')).toBeNull();
  expect(db.pendingGroupCount).toBe(2000);
});
