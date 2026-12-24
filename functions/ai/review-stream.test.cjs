'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readReviewStream } = require('./review-stream');

function feed(provider, events) {
  const bytes = new TextEncoder().encode(
    events.map((e) => 'data: ' + (typeof e === 'string' ? e : JSON.stringify(e))).join('\r\n'),
  );
  let offset = 0;
  const reader = {
    async read() {
      return offset < bytes.length ? { done: false, value: bytes.subarray(offset, ++offset) } : { done: true };
    },
  };
  const chunks = [];
  const state = { finishReason: '', lastUsage: null };
  const done = readReviewStream(reader, provider, chunks, state);
  return { done, state, chunks };
}

test('Google ignores thought parts and decodes Hebrew split at each byte including the final line', async () => {
  const { done, state, chunks } = feed('google', [
    'bad JSON',
    {
      candidates: [
        { finishReason: 'STOP', content: { parts: [{ thought: true, text: 'private' }, { text: 'תקין' }] } },
      ],
      usageMetadata: { promptTokenCount: 8 },
    },
  ]);
  await done;
  assert.deepEqual(chunks, ['תקין']);
  assert.deepEqual(state, { finishReason: 'STOP', lastUsage: { promptTokenCount: 8 } });
});
test('Anthropic accumulates usage and skips non-text deltas', async () => {
  const { done, state, chunks } = feed('anthropic', [
    { message: { usage: { input_tokens: 7 } } },
    { delta: { type: 'thinking_delta', text: 'private' } },
    { delta: { type: 'text_delta', text: 'answer' } },
    { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 4 } },
    '[DONE]',
  ]);
  await done;
  assert.deepEqual(chunks, ['answer']);
  assert.deepEqual(state, {
    finishReason: 'end_turn',
    lastUsage: { promptTokenCount: 7, candidatesTokenCount: 4 },
  });
});
test('an interrupted Groq stream preserves earlier usage and reports only the normalized finish reason', async () => {
  const { done, state, chunks } = feed('groq', [
    {
      choices: [{ delta: { content: 'part' }, finish_reason: 'unexpected' }],
      x_groq: { usage: { prompt_tokens: 10, prompt_tokens_details: { cached_tokens: 3 } } },
    },
    { type: 'error' },
  ]);
  await assert.rejects(done, /Provider stream error/);
  assert.deepEqual(chunks, ['part']);
  assert.deepEqual(state, {
    finishReason: 'unknown',
    lastUsage: { promptTokenCount: 10, cachedContentTokenCount: 3 },
  });
});
