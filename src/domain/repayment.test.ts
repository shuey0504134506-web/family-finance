import {it,expect} from 'vitest';
import {dueRows,parseSchedule,validSchedule} from './repayment';
import {cheque,dated} from './cheque';
import type {Debt} from './debt';
import type {Transaction} from './types';
const header=['תאריך','קרן','ריבית','סה״כ'];
const grid=[header,['31/01/2027','100','12.50','112.50'],['28/02/2027','105','7.50','112.50']];
it('splits fixed monthly instalments and skips posted or settled instalments',()=>{
  const schedule=parseSchedule(grid,20500);
  const d={amountAgorot:20500,direction:'owe',schedule,payments:[]} as unknown as Debt;
  expect(dueRows(d,'2027-01-30')).toHaveLength(0);
  expect(dueRows(d,'2027-01-31')).toEqual([{date:'2027-01-31',principal:10000,interest:1250}]);
  d.payments.push({id:'plan-2027-01-31',date:'2027-01-31',amountAgorot:10000});
  expect(dueRows(d,'2027-02-28')).toEqual([schedule[1]]);
  d.payments.push({id:'early',date:'2027-02-01',amountAgorot:10500});
  expect(dueRows(d,'2027-02-28')).toHaveLength(0);
});
it('accepts zero interest and changing monthly totals',()=>{
  expect(parseSchedule([header,['2027-01-01','100','0','100'],['2027-02-01','150','1','151']],25000)).toHaveLength(2);
});
it('rejects ambiguous balances and invalid dates',()=>{
  expect(()=>parseSchedule(grid,20501)).toThrow();
  expect(()=>parseSchedule([...grid,grid[1]],30500)).toThrow();
  expect(()=>parseSchedule([header,['31/02/2027','100','0','100']],10000)).toThrow();
  expect(()=>parseSchedule([header,['28/02/2027','100','0','101']],10000)).toThrow();
  expect(validSchedule([],0)).toBe(false);
});
it.each(['expense','income'])('moves %s cheque across calendar years without changing the source',type=>{
  const t={type,date:'2026-12-21',paymentMethod:'check',id:'demo'} as Transaction;
  const c=cheque('business',t,'2027-01-02');
  expect(c.transaction).toMatchObject({yearMonth:'2027-01',year:2027,month:1,id:'demo',type});
  expect(dated(c.transaction,'2027-02-11')).toMatchObject({yearMonth:'2027-02',month:2});
  expect(t.date).toBe('2026-12-21');
  expect(()=>dated(t,'2027-02-29')).toThrow();
});
