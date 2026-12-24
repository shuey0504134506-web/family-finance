// Report modules resolved by each runtime build, including lazy chunks and
// platform aliases. Unlisted files require manual review before any removal.
import { execFileSync } from 'node:child_process';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as bundle } from 'esbuild';
import { build } from 'vite';

const root = fileURLToPath(new URL('../../', import.meta.url));
const tracked = execFileSync(
  'git',
  ['ls-files', '-z', '--', 'src', 'desktop/src', 'desktop/electron', 'functions', 'pilot'],
  { cwd: root, encoding: 'utf8' },
).split('\0');
const files = new Map(
  tracked
    .filter((path) => /\.(?:[cm]?js|tsx?|css)$/.test(path) && !/(?:\.test\.|\.d\.ts$)/.test(path))
    .map((path) => [path, []]),
);
function mark(target, path) {
  const key = relative(root, path.split('?')[0]).replaceAll('\\', '/');
  const targets = files.get(key);
  if (targets && !targets.includes(target)) targets.push(target);
}

for (const target of ['web', 'desktop', 'phone']) {
  const dir = target === 'web' ? root : resolve(root, 'desktop');
  process.env.VITE_TARGET = target;
  // Use the real configs. Only collect the graph, without writing a bundle or a service worker.
  await build({
    root: dir,
    configFile: resolve(dir, 'vite.config.ts'),
    logLevel: 'error',
    build: { write: false, minify: false, reportCompressedSize: false },
    plugins: [
      {
        name: 'report-runtime-dependencies',
        buildEnd(error) {
          if (error) return;
          for (const path of this.getModuleIds()) mark(target, path);
          // Vite inlines CSS @imports as watched dependencies.
          for (const path of this.getWatchFiles()) if (path.endsWith(".css")) mark(target, path);
        },
      },
    ],
  });
}
for (const [target, entryPoints] of Object.entries({
  electron: ['desktop/electron/main.ts', 'desktop/electron/preload.ts'],
  server: ['functions/index.js'],
  pilot: ['pilot/server.cjs'],
})) {
  const result = await bundle({
    absWorkingDir: root,
    entryPoints,
    bundle: true,
    metafile: true,
    write: false,
    platform: 'node',
    packages: 'external',
    outdir: 'dist',
  });
  for (const path of Object.keys(result.metafile.inputs)) mark(target, resolve(root, path));
}

for (const [path, targets] of files) console.log(path + '\t' + (targets.join(',') || 'review'));
