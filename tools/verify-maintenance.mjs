// Local verification, never deploys or contacts production accounts.
// --extended also attempts Firestore emulator and registry-based dependency audits.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('..', import.meta.url));
const npm = process.env.npm_execpath;
if (!npm) throw new Error('Run this script using npm run verify:all');
const extended = process.argv.includes('--extended');
const tests = readdirSync(new URL('../functions/ai/', import.meta.url))
  .filter(name => /\.test\.(cjs|mjs)$/.test(name)).map(name => 'functions/ai/' + name);
const steps = [
  ['Web typecheck, lint, tests and build', [npm, 'run', 'check']],
  ['Windows typecheck', [npm, '--prefix', 'desktop', 'run', 'typecheck']],
  ['Windows tests', [npm, '--prefix', 'desktop', 'run', 'test']],
  ['Windows build', [npm, '--prefix', 'desktop', 'run', 'build']],
  ['Android offline web bundle', [npm, '--prefix', 'desktop', 'run', 'build:renderer'], { VITE_TARGET: 'phone' }],
  ['Functions syntax', ['--check', 'functions/index.js']],
  ['Functions security and AI tests', ['--test', 'functions/security.test.cjs', ...tests]],
];
if (extended) {
  steps.push(
    ['Firestore rules emulator', [npm, 'run', 'test:rules'], { npm_config_fetch_retries: '0', npm_config_fetch_timeout: '20000' }],
    ...['.', 'functions', 'desktop'].map(prefix => [`Dependency audit: ${prefix}`, [npm, '--prefix', prefix, 'audit', '--omit=dev', '--audit-level=high'], { npm_config_fetch_retries: '0', npm_config_fetch_timeout: '20000' }]),
  );
}
const results = [];
for (const [name, args, env = {}] of steps) {
  console.log(`\n=== ${name} ===`);
  const result = spawnSync(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: 'inherit', timeout: 300000 });
  results.push({ name, ok: result.status === 0, reason: result.error?.message ?? (result.status === null ? result.signal : `exit ${result.status}`) });
}
console.log('\n=== Verification summary ===');
for (const result of results) console.log(`${result.ok ? 'PASS' : 'FAIL'}  ${result.name}${result.ok ? '' : ' (' + result.reason + ')'}`);
if (!extended) console.log('SKIPPED  Firestore emulator and registry audits; use --extended when network access is available.');
process.exitCode = results.every(result => result.ok) ? 0 : 1;
