// Local verification, never deploys or contacts production accounts.
// --tests-only omits all builds. --extended adds emulator and registry audits.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('..', import.meta.url));
const npm = process.env.npm_execpath;
if (!npm) throw new Error('Run this script using npm run verify:all');
const options = new Set(process.argv.slice(2));
const extended = options.has('--extended');
const testsOnly = options.has('--tests-only');
if ([...options].some(option => option !== '--extended' && option !== '--tests-only')) {
  throw new Error('Usage: npm run verify:all -- [--tests-only | --extended]');
}
if (extended && testsOnly) {
  throw new Error('Choose --tests-only or --extended, not both.');
}

const testFiles = (dir) => readdirSync(new URL(`../${dir}/`, import.meta.url))
  .filter(name => /\.test\.(cjs|mjs)$/.test(name)).sort().map(name => `${dir}/${name}`);
const serverTests = ['functions', 'functions/ai', 'pilot'].flatMap(testFiles);
const steps = testsOnly ? [
  ['Web typecheck', [npm, 'run', 'typecheck']],
  ['Web lint', [npm, 'run', 'lint']],
  ['Web tests', [npm, 'run', 'test']],
] : [
  ['Web typecheck, lint, tests and build', [npm, 'run', 'check']],
];
steps.push(
  ['Windows typecheck', [npm, '--prefix', 'desktop', 'run', 'typecheck']],
  ['Windows tests', [npm, '--prefix', 'desktop', 'run', 'test']],
);
if (!testsOnly) {
  steps.push(
    ['Windows build', [npm, '--prefix', 'desktop', 'run', 'build']],
    ['Android offline web bundle', [npm, '--prefix', 'desktop', 'run', 'build:renderer'], { VITE_TARGET: 'phone' }],
  );
}
steps.push(
  ['Functions syntax', ['--check', 'functions/index.js']],
  ['Functions, AI and local phone tests', ['--test', ...serverTests]],
);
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
if (testsOnly) console.log('SKIPPED  Web and renderer builds (tests-only mode).');
if (!extended) console.log('SKIPPED  Firestore emulator and registry audits; use --extended when network access is available.');
process.exitCode = results.every(result => result.ok) ? 0 : 1;
