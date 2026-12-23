// Exercise both engine versions with the exact same serialized installed-client queue.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { build } from 'esbuild';

async function client(root) {
  const bundle = await build({
    stdin: {
      contents:
        "export {LocalDb,parentOf} from './db/localDb';export {SyncEngine,targetsFor} from './sync/engine';",
      resolveDir: resolve(root, 'desktop/src'),
      loader: 'ts',
    },
    write: false,
    bundle: true,
    platform: 'node',
    format: 'esm',
  });
  return import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
}

const installed = await client(process.argv[2] ?? '../baseline');
const candidate = await client('.');
const uid = 'synthetic';
const owner = 'users/' + uid + '/';
const records = [
  ['householdTransactions/home', { amountAgorot: 12345, date: '2026-12-01' }],
  ['businessTransactions/first', { amountAgorot: 200, date: '2026-12-02' }],
  ['businessTransactions/second', { amountAgorot: 300, businessId: 'b2', date: '2026-12-02' }],
  ['appearance/photo', { value: null }],
  ['appearance/background', { value: 'preset:lake' }],
  ['backupSecrets/envelope', { version: 1, data: 'synthetic' }],
  ['tasks/one', { title: 'בדיקה' }],
];
const old = new installed.LocalDb(undefined, true);
for (const [path, data] of records) old.set(owner + path, data);
old.set(owner + 'tasks/deleted', { title: 'old' });
old.delete(owner + 'tasks/deleted');
assert.equal(old.pendingPaths().length, records.length + 1);
const snapshot = JSON.stringify(old.state);
assert.deepEqual(candidate.targetsFor(uid), installed.targetsFor(uid));

async function reconnect(api) {
  const remote = new Map([
    [owner + 'tasks/deleted', { title: 'old' }],
    [owner + 'tasks/one', { title: 'stale' }],
  ]);
  const writes = [];
  let offline = true;
  function connected() {
    if (offline) throw Object.assign(Error('offline'), { code: 'unavailable' });
  }
  const cloud = {
    async write(path, data) {
      connected();
      writes.push(path);
      remote.set(path, structuredClone(data));
    },
    async remove(path) {
      connected();
      writes.push(path);
      remote.delete(path);
    },
    async read(t) {
      connected();
      return [...remote]
        .filter(([p, d]) =>
          t.kind === 'doc'
            ? p === t.path
            : api.parentOf(p) === t.path && (!t.where || d[t.where.field] === t.where.value),
        )
        .map(([path, data]) => ({ path, data: structuredClone(data) }));
    },
  };
  const db = new api.LocalDb(JSON.parse(snapshot), true);
  const engine = new api.SyncEngine(db, cloud, uid, null);
  await engine.syncNow();
  assert.deepEqual(db.pendingPaths(), old.pendingPaths());
  assert.deepEqual(writes, []);
  offline = false;
  await Promise.all([engine.syncNow(), engine.syncNow()]);
  await engine.syncNow();
  engine.stop();
  assert.deepEqual(
    writes.sort(),
    old
      .pendingPaths()
      .map(([p]) => p)
      .sort(),
  );
  assert.deepEqual(db.pendingPaths(), []);
  const rollback = new installed.LocalDb(JSON.parse(JSON.stringify(db.state)), true);
  for (const [path, data] of records) {
    assert.deepEqual(rollback.get(owner + path)?.data, data);
    assert.deepEqual(remote.get(owner + path), data);
  }
  assert.equal(remote.has(owner + 'tasks/deleted'), false);
  assert.deepEqual(rollback.pendingPaths(), []);
  return db.state;
}
assert.deepEqual(await reconnect(candidate), await reconnect(installed));
console.log('Installed queue, offline retry, concurrent reconnect, history and rollback match.');
