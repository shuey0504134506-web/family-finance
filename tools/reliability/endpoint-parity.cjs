'use strict';
// Load each Firebase module in its own process. Never invoke a deployed function.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

function manifest(root) {
  const script = `
    const api = require('./functions');
    const rows = Object.keys(api).sort().map(name => {
      const fn = api[name];
      if (!fn.__endpoint) throw Error('Unexpected server export: ' + name);
      return [name, fn.__endpoint, fn.__trigger];
    });
    process.stdout.write(JSON.stringify(rows));
  `;
  return JSON.parse(
    execFileSync(process.execPath, ['-e', script], { cwd: path.resolve(root), encoding: 'utf8' }),
  );
}

const reference = manifest(process.argv[2] || '../baseline');
const trial = manifest('.');
const preparation = 'adminPrepareNoticeBroadcast';
const additions = trial.filter(([name]) => !reference.some(([other]) => name === other));
if (additions.length) {
  // The trial requires a read-only audience preview before structured broadcast.
  assert.deepEqual(
    additions.map(([name]) => name),
    [preparation],
  );
  const [, options] = additions[0];
  assert.deepEqual(options.callableTrigger, {});
  assert.deepEqual(options.region, ['europe-west1']);
  console.log('Trial-only callable:', preparation);
}
for (const row of reference) {
  assert.deepStrictEqual(
    trial.find(([name]) => name === row[0]),
    row,
    row[0],
  );
}
console.log(reference.length, 'Firebase endpoint names, triggers and runtime options match');
