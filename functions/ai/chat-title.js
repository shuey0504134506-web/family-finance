'use strict';

const PREFIX = '[[TITLE]]';
const END = '[[/TITLE]]';

function readTitleHeader(buffer) {
  const start = buffer.trimStart();
  if (PREFIX.startsWith(start)) return null;
  if (!start.startsWith(PREFIX)) return { answer: buffer };

  const end = start.indexOf(END, PREFIX.length);
  if (end < 0) return buffer.length > 200 ? { answer: buffer } : null;

  const name = start.slice(PREFIX.length, end).replace(/\s+/g, ' ').trim().slice(0, 55);
  const answer = start.slice(end + END.length).replace(/^\s+/, '');
  return { title: name || undefined, answer };
}

/** Strip the optional title emitted at the start of the same streamed answer. */
function createTitleStream(enabled, emit) {
  let pending = enabled === true;
  let buffer = '';
  let title;
  function push(chunk) {
    if (!pending) { emit(chunk); return; }
    buffer += chunk;
    const header = readTitleHeader(buffer);
    if (!header) return;
    title = header.title;
    pending = false;
    buffer = '';
    if (header.answer) emit(header.answer);
  }
  function finish() {
    if (pending && buffer && !buffer.trimStart().startsWith(PREFIX)) emit(buffer);
    pending = false; buffer = '';
    return title;
  }
  return { push, finish };
}

module.exports = { createTitleStream };
