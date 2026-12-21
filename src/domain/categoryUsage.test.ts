import {it,expect} from 'vitest';
import {rankCategories} from './categoryUsage';
import {businessSpace} from './spaces';
import type {Category,Transaction} from './types';

it('counts occurrences independently of amount, type and other businesses',()=>{
  const space=businessSpace('shop');
  const cats=['a','b','c'].map((id,sortOrder)=>({id,sortOrder,type:'expense',scope:'business',businessId:'shop'} as Category));
  const rows=['a','b','b','c','c','c'].map(categoryId=>({categoryId,type:'expense',businessId:categoryId==='c'?'other':'shop',amountAgorot:categoryId==='b'?1:100000} as Transaction));
  expect(rankCategories(cats,rows,space).map(c=>c.id)).toEqual(['b','a','c']);
  expect(rankCategories(cats,rows.map(t=>({...t,type:'income'})),space)).toEqual(cats);
});
