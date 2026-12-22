import { expect, it } from 'vitest';
import { shoppingPreview } from './shopping';

it('keeps units, excludes pantry items and collapses repeated rows', () => {
  expect(shoppingPreview([{ name: 'week', rows: [
    ['מוצר','כמות','יחידה','יש לי'], ['חלב',2,'ליטר',false], [' חלב ',2,'ליטר','לא'],
    ['קמח',1,'ק"ג','כן'], ['אורז',1,'',true], ['שמן',0],
  ] }])).toEqual({ lines: ['חלב — 2 ליטר'], skipped: 4, ignored: 0 });
});

it('separates bank sheets from shopping sheets', () => {
  const bank = { name: 'bank', rows: [['תאריך','מוצר','סכום'], ['1/1/26','חלב','10']] };
  expect(shoppingPreview([bank])).toBeNull();
  expect(shoppingPreview([bank, { name: 'list', rows: [['פריט'],['לחם']] }]))
    .toEqual({ lines: ['לחם'], skipped: 0, ignored: 1 });
});

it('accepts one product per line without headers', () => {
  expect(shoppingPreview([{name: 'simple', rows: [['לחם'], ['חלב'], ['לחם']]}])?.lines).toEqual(['לחם','חלב']);
});
