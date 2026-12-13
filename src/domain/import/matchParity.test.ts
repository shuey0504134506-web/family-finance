import { describe, expect, it } from 'vitest';
import { findMatches, matchScore, LIKELY_THRESHOLD, POSSIBLE_THRESHOLD, type ExistingTx, type Match } from './match';

type Row = Parameters<typeof findMatches>[0][number];

// Reference implementation: the original exhaustive matching algorithm, including
// insertion order for equal scores. Keep it in tests only to guard equivalence.
function exhaustive(rows: readonly Row[], existing: readonly ExistingTx[]): Match[] {
  const result: Match[] = rows.map(() => ({ level: 'none', probability: 0 }));
  const byId = new Map(existing.map(e => [e.id, e]));
  const taken = new Set<string>();
  rows.forEach((r, i) => {
    const e = byId.get(r.id);
    if (e) {
      result[i] = { level: 'exact', probability: 1, existing: e };
      taken.add(e.id);
    }
  });
  const candidates: { i: number; e: ExistingTx; score: number }[] = [];
  rows.forEach((r, i) => {
    if (result[i].level === 'exact') return;
    for (const e of existing) {
      if (taken.has(e.id)) continue;
      const score = matchScore(r, e);
      if (score >= POSSIBLE_THRESHOLD) candidates.push({ i, e, score });
    }
  });
  candidates.sort((a, b) => b.score - a.score);
  const done = new Set<number>();
  for (const c of candidates) {
    if (done.has(c.i) || taken.has(c.e.id)) continue;
    done.add(c.i);
    taken.add(c.e.id);
    result[c.i] = { level: c.score >= LIKELY_THRESHOLD ? 'likely' : 'possible', probability: Math.min(.99, c.score), existing: c.e };
  }
  return result;
}

const existing = (id: string, date: string, changes: Partial<ExistingTx> = {}): ExistingTx =>
  ({ id, date, type: 'expense', amountAgorot: 10000, counterparty: 'שופרסל', paymentMethod: 'credit', ...changes });
const incoming = (id: string, date: string, changes: Partial<Row> = {}): Row =>
  ({ id, date, type: 'expense', amountAgorot: 10000, name: 'שופרסל', payment: 'credit', ...changes });

describe('indexed matching is equivalent to the original scan', () => {
  it('preserves equal-score input order across different date buckets', () => {
    const rows = [incoming('r1','2026-01-01'), incoming('r2','2026-01-01')];
    const list = [existing('later','2026-01-02'), existing('earlier','2025-12-31')];
    expect(findMatches(rows, list)).toEqual(exhaustive(rows, list));
    expect(findMatches(rows, list).map(m => m.existing?.id)).toEqual(['later', 'earlier']);
  });
  it('preserves exact ids even if dates or amounts are invalid, and excludes invalid fuzzy dates', () => {
    const rows = [incoming('exact','bad'), incoming('bad','bad'), incoming('r','2026-10-05')];
    const list = [existing('exact','bad',{amountAgorot:1}), existing('bad-date','bad'), existing('other','2026-10-05')];
    expect(findMatches(rows,list)).toEqual(exhaustive(rows,list));
    expect(findMatches(rows,list).map(m=>m.level)).toEqual(['exact','none','likely']);
  });
  it('preserves 10-day boundary, UTC normalization, and leap-year date handling', () => {
    const rows = [incoming('a','2024-02-29'),incoming('b','2026-02-30'),incoming('c','2026-01-01')];
    const list = [existing('one','2024-03-10'),existing('two','2026-03-02'),existing('three','2025-12-21')];
    expect(findMatches(rows,list)).toEqual(exhaustive(rows,list));
    expect(findMatches(rows,list).map(m=>m.level)).toEqual(['likely','likely','none']);
  });
  it('matches the original for varied deterministic datasets, including duplicate ids and exact rows', () => {
    let state = 127;
    const next = (n:number) => { state = (Math.imul(state,1664525)+1013904223)>>>0; return state%n; };
    const date = (n:number) => new Date(Date.UTC(2024,0,1+n)).toISOString().slice(0,10);
    const names = ['שופרסל','רמי לוי','דלק','', 'שופרסל דיל'];
    const methods = ['cash','credit','direct','transfer'] as const;
    for(let run=0;run<25;run++){
      const list = Array.from({length:160},(_,i)=>existing('e'+(i%157),date(next(400)), {
        type: next(3)===0?'income':'expense',amountAgorot:10000+next(1000),counterparty:names[next(names.length)],paymentMethod:methods[next(methods.length)],
      }));
      const rows = Array.from({length:55},(_,i)=>incoming(i<4?'e'+next(160):'r'+i,date(next(400)),{
        type:next(3)===0?'income':'expense',amountAgorot:10000+next(1000),name:names[next(names.length)],payment:methods[next(methods.length)],
      }));
      expect(findMatches(rows,list)).toEqual(exhaustive(rows,list));
    }
  });
  it('matches the original on a large fictional ledger', () => {
    const day=(n:number)=>new Date(Date.UTC(2018,0,1+n)).toISOString().slice(0,10);
    const list=Array.from({length:10000},(_,i)=>existing('e'+i,day(i%2900),{type:i%9===0?'income':'expense',amountAgorot:1000+i%101,counterparty:'Merchant '+i%31,paymentMethod:'direct'}));
    const rows=Array.from({length:500},(_,i)=>incoming('r'+i,day(2600+i%250),{amountAgorot:1000+i%101,name:'Merchant '+i%31,payment:'direct'}));
    expect(findMatches(rows,list)).toEqual(exhaustive(rows,list));
  });
});
