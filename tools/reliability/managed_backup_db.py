"""Check managed-backup persistence in a fresh, loopback-only Chromium profile.

Uses opaque synthetic envelopes, not real backup files or an account. Run
after npm ci and Playwright setup; pass --chromium for a local executable.
"""

import argparse
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import sync_playwright

from transaction_parity import QuietServerHandler


WRITE = """async () => {
  const { latestManagedBackup, saveManagedBackup } = await import('/backup.js');
  const row = (uid, at, id, encrypted) => ({ uid, at, id, encrypted });
  const legacy = JSON.stringify({ privateKey: { salt: 'legacy-salt' } });
  await saveManagedBackup(row('demo-a', 1, 'legacy-id', legacy));
  await saveManagedBackup(row('demo-b', 500, 'other:one', 'other-envelope'));
  const legacyMetadata = await latestManagedBackup('demo-a', false);
  for (const version of [2, 3, 4]) {
    await saveManagedBackup(row('demo-a', version, 'demo:' + version, 'envelope-' + version));
  }
  let duplicateRejected = false;
  try {
    await saveManagedBackup(row('demo-a', 5, 'demo:4', 'not-saved'));
  } catch (error) {
    if (error.name !== 'ConstraintError') throw error;
    duplicateRejected = true;
  }
  return { duplicateRejected, legacyMetadata };
}"""

READ = """async () => {
  const { latestManagedBackup } = await import('/backup.js');
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('ff.encrypted-backups', 1);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  let keys;
  try {
    keys = await new Promise((resolve, reject) => {
      const request = db.transaction('backups').objectStore('backups').getAllKeys();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
  return {
    keys,
    metadata: await latestManagedBackup('demo-a', false),
    current: await latestManagedBackup('demo-a', true),
    other: await latestManagedBackup('demo-b', true),
    absent: await latestManagedBackup('demo-ab', true),
  };
}"""


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--chromium")
    args = parser.parse_args()
    repo = Path(__file__).resolve().parents[2]
    with TemporaryDirectory() as directory:
        public = Path(directory)
        subprocess.run([
            str(repo / "node_modules/.bin/esbuild"),
            "src/features/settings/managedBackupDb.ts",
            "--bundle", "--format=esm", f"--outfile={public / 'backup.js'}",
        ], cwd=repo, check=True)
        (public / "index.html").write_text("<!doctype html><title>Backup storage fixture</title>")
        with ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietServerHandler, directory=directory)) as server:
            Thread(target=server.serve_forever, daemon=True).start()
            origin = f"http://127.0.0.1:{server.server_port}"
            try:
                with sync_playwright() as playwright:
                    browser = playwright.chromium.launch(executable_path=args.chromium)
                    context = browser.new_context(service_workers="block")
                    context.route("**/*", lambda route: route.continue_()
                                  if route.request.url.startswith(origin + "/") else route.abort())
                    page = context.new_page()
                    page.goto(origin)
                    assert page.evaluate(WRITE) == {
                        "duplicateRejected": True,
                        "legacyMetadata": {"at": 1, "recipientSalt": "legacy-salt"},
                    }
                    page.reload()
                    assert page.evaluate(READ) == {
                        "keys": ["demo:2", "demo:3", "demo:4", "other:one"],
                        "metadata": {"at": 4, "recipientSalt": "demo"},
                        "current": {"at": 4, "recipientSalt": "demo", "encrypted": "envelope-4"},
                        "other": {"at": 500, "recipientSalt": "other", "encrypted": "other-envelope"},
                        "absent": None,
                    }
                    browser.close()
            finally:
                server.shutdown()
    print("Managed backup DB: legacy metadata, retention, aborted write, reload and account isolation passed")


if __name__ == "__main__":
    main()
