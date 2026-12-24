#!/usr/bin/env bash
# Package only tracked runtime sources, never local credentials or installed modules.
set -euo pipefail
archive=${1:?Provide a destination for the verification archive}
test -f dist/index.html
git ls-files -z -- 'functions/*.js' 'functions/*.mjs' functions/package.json functions/package-lock.json \
  ':!functions/*.test.mjs' ':!functions/*.test.js' |
  tar --create --gzip --file="$archive" --null --files-from=- dist
check=$(mktemp -d)
trap 'rm -rf "$check"' EXIT
tar -xzf "$archive" -C "$check"
# Resolve dependencies exactly as the CI checkout does, but load project code from the archive.
NODE_PATH="$PWD/functions/node_modules" node - "$check" <<'JS'
const path = require('node:path');
const assert = require('node:assert/strict');
const source = require('./functions');
const packaged = require(path.join(process.argv[2], 'functions'));
for (const key of ['phoneExpense', 'phoneTicket']) assert.ok(packaged[key]?.__endpoint, key);
assert.deepEqual(Object.keys(packaged).sort(), Object.keys(source).sort());
JS
sha256sum "$archive"
