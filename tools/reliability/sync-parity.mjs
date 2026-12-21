// Run with the path to a clean main checkout. Measures only local document selection.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {build} from 'esbuild';

async function load(root) {
  const bundle = await build({
    entryPoints: [resolve(root, 'desktop/src/db/localDb.ts')],
    write: false, bundle: true, platform: 'node', format: 'esm',
  });
  return import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
}
const main = await load(process.argv[2] ?? '../baseline');
const trial = await load('.');
const docs = {};
const tasks = 'users/u/tasks';
for (let i = 0; i < 20000; i++) docs['users/u/householdTransactions/' + i] = {i};
for (let i = 0; i < 50; i++) {
  docs[tasks + '/' + i] = {i};
  docs[tasks + '/' + i + '/history/1'] = {i};
  docs['users/other/tasks/' + i] = {i};
}
const baseline = new main.LocalDb({docs, outbox:{}});
const candidate = new trial.LocalDb({docs, outbox:{}});
const select = [
  path => baseline.paths(path + '/').filter(p => main.parentOf(p) === path),
  path => candidate.collectionPaths(path),
];
for (const path of [tasks, tasks + '/0/history', 'users/other/tasks', 'users/u/householdTransactions', 'users/u/empty']) {
  assert.deepEqual(select[0](path), select[1](path));
}
const times = [[], []];
for (let round = 0; round < 15; round++) {
  for (const index of round % 2 ? [1,0] : [0,1]) {
    const start = performance.now();
    let count = 0;
    for (let i = 0; i < 100; i++) count += select[index](tasks).length;
    const elapsed = performance.now() - start;
    assert.equal(count, 5000);
    if (round >= 2) times[index].push(elapsed);
  }
}
console.log('Median ms per 100 task selections (main, trial)', times.map(t => t.sort((a,b)=>a-b)[6]));
