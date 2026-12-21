// Compare the same synthetic inputs in two local checkouts. No Firebase or app startup.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {build} from 'esbuild';

async function load(root) {
  const bundle = await build({
    entryPoints: [resolve(root, 'src/domain/cashForecast.ts')],
    write: false, bundle: true, platform: 'node', format: 'esm',
  });
  return import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
}

function fixture(count, seed) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    const day = (i * 37 + seed * 13) % 1096;
    const date = new Date(Date.UTC(2026, 11, 31 - day)).toISOString().slice(0, 10);
    const categoryId = 'c' + i % 13;
    rows.push({
      id: String(i), date, categoryId, categoryName: categoryId, note: '',
      type: i % 9 === 0 ? 'income' : 'expense', counterparty: 'Demo ' + (i % (41 + seed)),
      amountAgorot: (100 + i % 17) * 100, currency: i % 11 ? 'ILS' : 'USD',
    });
  }
  return rows;
}

const base = await load(process.argv[2] ?? '../baseline');
const trial = await load('.');
const run = (mod, rows) => mod.forecastCashFlow(rows, [], '2026-12-14');
const rows = fixture(6000, 1);
const expected = run(base, rows);
if (process.argv.includes('--before')) {
  console.log('baseline entries', expected.length);
} else {
  for (let seed = 1; seed <= 12; seed++) {
    const sample = fixture(175 * seed, seed);
    assert.deepEqual(run(trial,sample),run(base,sample));
  }
}
const times = {main: [], trial: []};
for (let i = 0; i < 15; i++) {
  for (const key of i % 2 ? ['main','trial'] : ['trial','main']) {
    const start = performance.now();
    const result = run(key === 'main' ? base : trial,rows);
    const elapsed = performance.now() - start;
    assert.deepEqual(result,expected);
    if (i >= 2) times[key].push(elapsed);
  }
}
for (const [key, samples] of Object.entries(times)) {
  console.log(key,'6000 rows median (ms)',samples.sort((a,b)=>a-b)[6].toFixed(2),'entries',expected.length);
}
