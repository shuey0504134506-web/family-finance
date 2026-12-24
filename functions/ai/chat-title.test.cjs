const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createTitleStream } = require('./chat-title');
test('extracts a split Hebrew title without displaying it in the answer', () => {
  let answer = ''; const stream = createTitleStream(true, s => answer += s);
  for (const part of ['[[TI','TLE]]הוצאות שבת','[[/TITLE]]\n','הוצאת 420 ₪.']) stream.push(part);
  assert.equal(stream.finish(),'הוצאות שבת'); assert.equal(answer,'הוצאת 420 ₪.');
});
test('English title remains English and plain responses are not lost', () => {
  let answer = ''; const stream = createTitleStream(true, s => answer += s);
  stream.push('[[TITLE]]Groceries[[/TITLE]]\nYou spent ');stream.push('420.');
  assert.equal(stream.finish(),'Groceries');assert.equal(answer,'You spent 420.');
  let plain = '';const fallback = createTitleStream(true,s=>plain+=s);fallback.push('Nothing');fallback.push(' was found.');assert.equal(fallback.finish(),undefined);assert.equal(plain,'Nothing was found.');
});
test('existing conversation does not request or parse a title', () => {
  let answer = '';const stream = createTitleStream(false,s=>answer+=s);stream.push('Hello');assert.equal(stream.finish(),undefined);assert.equal(answer,'Hello');
});

test('title framing survives every split within the opening and closing markers', () => {
  const raw = ' [[TITLE]]  הוצאות   חודשיות  [[/TITLE]]\nהנה הפירוט';
  const close = raw.indexOf('[[/TITLE]]');
  for (let cut = 1; cut < close + '[[/TITLE]]'.length; cut += 1) {
    const emitted = [];
    const stream = createTitleStream(true, chunk => emitted.push(chunk));
    stream.push(raw.slice(0, cut));
    stream.push(raw.slice(cut));
    assert.equal(stream.finish(), 'הוצאות חודשיות', `split at ${cut}`);
    assert.equal(emitted.join(''), 'הנה הפירוט', `split at ${cut}`);
  }
});

test('finish flushes a partial plain prefix but does not expose an unfinished title', () => {
  const emitted = [];
  const partial = createTitleStream(true, chunk => emitted.push(chunk));
  partial.push('  [[TI');
  assert.equal(partial.finish(), undefined);
  assert.deepEqual(emitted, ['  [[TI']);
  const incomplete = createTitleStream(true, chunk => emitted.push(chunk));
  incomplete.push('[[TITLE]]טיוטה');
  assert.equal(incomplete.finish(), undefined);
  assert.deepEqual(emitted, ['  [[TI']);
});

test('an unclosed header longer than the original bound falls back to plain text', () => {
  const emitted = [];
  const stream = createTitleStream(true, chunk => emitted.push(chunk));
  const header = '[[TITLE]]' + 'x'.repeat(191);
  assert.equal(header.length, 200);
  stream.push(header);
  assert.deepEqual(emitted, []);
  stream.push('x');
  assert.equal(stream.finish(), undefined);
  assert.deepEqual(emitted, [header + 'x']);
});
