import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculateQuestion} from './calculator.mjs';
test('local Hebrew and English calculations',()=>{
  for(const [q,a] of [['כמה זה 200 פלוס 300','500'],['what is 0.1 + 0.2','0.3'],['10 אחוז מ 500','50'],['1,200 - 300','900'],['12 כפול 4','48'],['200 / 4','50']]) assert.equal(calculateQuestion(q),a,q);
});
test('reject non-arithmetic and malformed input',()=>{
  for(const q of ['מה הוצאתי 200 + 300','1+2; alert(1)','2**3','2026-11-28','1,2+3','1+2+3','9'.repeat(200)]) assert.equal(calculateQuestion(q),null,q);
  assert.match(calculateQuestion('1/0'),/אפס/);
  assert.equal(calculateQuestion('1 / 3'),'≈ 0.33333333');
  assert.equal(calculateQuestion('999999999999.99 + 0.01'),'1,000,000,000,000');
});
