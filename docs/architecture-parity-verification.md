# Family Finance experiment: end-of-night verification, 17 December 2026

Candidate source: `c9f6d5b822769d548d836c424f6643846df4dd4b` (the documentation-only verification commit does not alter the candidate code).
Browser comparison baseline: `21a448f1a6275fa7892f4ecf86491d25aa0cca9e`, an earlier experiment revision with the same synthetic fixture and transaction paths, not the public release.

| Check | Evidence | Limit |
| --- | --- | --- |
| App code | Typecheck, lint and 618 unit/component tests passed. | Does not certify every screen or security rule. |
| Windows code | Typecheck and 67 tests passed, including an encrypted snapshot written through a simulated disk adapter. | No installed Windows upgrade or native backup/restore. |
| Browser | Both synthetic Vite builds passed. At 240, 390 and 1200 px, add/edit/cancel, receipt retention and removal, new standing order, and custom payment workflows matched. | Chromium only; fixture blocked every non-local request. |
| Server, AI and phone | 123 tests passed with existing local and mocked inputs. | No provider credentials, live calls, rule deployment, or production ledger. |

Run the app checks with `npm run typecheck`, `npm run lint`, and `npm test`.
Run Windows checks with `npm --prefix desktop run typecheck` and `npm --prefix desktop run test`.
Run server checks with `node --test functions/*.test.cjs functions/ai/*.test.cjs functions/ai/*.test.mjs pilot/*.test.cjs`.

For the browser row, build each pinned revision with the same isolated
`tools/helpcap/vite.config.ts` fixture and demo environment values, then run
`python tools/reliability/transaction_parity.py BASE CANDIDATE --receipts --standing --payments`.
Use a local Chromium executable if Playwright has no bundled browser.

## Next acceptance gates

1. Reconcile concurrent changes in the phone path before editing that part of the experiment. Review account cleanup and shared-session sign-out separately from this behavior-preserving rewrite.
2. Test Firestore access rules in an isolated emulator and test encrypted restore (including receipts), upgrades, keyboard, file picker and Back on installed Android and Windows. Do not infer native results from Chromium.
3. Continue the remaining file-by-file review across settings, cloud, native, and build areas; collect cold and warm timings before promising any speedup.
4. No publishing or merging was performed. Keep any future preview private and build-only; use the release safety checks before proposing deployment.

## Daytime visual checkpoint: main versus experiment

| Build | Exact runtime source |
| --- | --- |
| Main reference | `832aa34fdeda06304a7dbb85ce4fa971bbdfad1f` |
| Experiment | `775687a9ef6118e80e696f3ef7b2723271c30813` |

Build fresh detached worktrees with identical `tools/helpcap` inputs from the
experiment commit (overlay only that test fixture on the main worktree).
Use the synthetic demo environment and the same Vite and Chromium versions.
Main application files are not edited. Then run:

```sh
python tools/reliability/visual_parity.py MAIN_BUILD TRIAL_BUILD NEW_OUTPUT_DIR \
  --chromium /path/to/chromium
```

Playwright captures Home, the attached-receipt part of the transaction form,
and Settings, in Hebrew RTL and English LTR at 240, 390 and 1200 px. It uses clean
contexts, fixed date, light mode, one device scale, and local fixtures with
off-origin requests blocked. The report compares exact pixels, and deliberately
returns a nonzero status for a mismatch. Run the same build on both sides as a
control before attributing pixel-level differences to source. This is Chromium
evidence, not logged-in production evidence or native-device/keyboard testing.

The Settings difference is real at all six language/width combinations: main
renders the telephone entry setting for non-local accounts; the experiment
still gates it on the fake account reporting an enabled Groq provider. This is a
main-branch phone change, not a Settings refactor regression. Reconcile the phone
changes before claiming Settings parity; do not copy a changed permission or
provider policy as part of a visual fix.

Chromium 158.0.8127.0 captured all 18 pairs without an uncaught page error.
The report independently confirms the phone row is present on main and absent
on the experiment in 6/6 Settings checks. An identical-build control also
produced screenshot differences, including background rendering, so raw
Home and receipt pixel mismatches are not a verified regression or proof of
parity. Keep the JSON report and paired captures for diagnosis, not as a golden
baseline. The pass changed only test tooling and this record.

## Daytime Home readiness baseline

Main `832aa34fdeda06304a7dbb85ce4fa971bbdfad1f` and experiment
`34e31e8c06cbb8a684e0f597f28a8b550ed1526e` were built with the same synthetic
help fixture and compared in Chromium 158.0.8127.0. The checkpoint is the
expected synthetic monthly balance visible in a Home that is no longer busy.
Cold means navigation in a fresh browser context; warm means returning from
Settings in the same document. Seven pairs per width used alternating build
order. No external requests or service workers were allowed.

| Width | Cold main / experiment | Warm main / experiment |
| --- | --- | --- |
| 240 px | 220 / 207 ms | 16 / 17 ms |
| 390 px | 173 / 170 ms | 9 / 9 ms |
| 1200 px | 204 / 224 ms | 13 / 17 ms |

Values are medians. The sample ranges overlapped at every width in both modes,
so this comparison does not establish a speedup or regression. Measurements
include local startup and the readiness polling interval, not Firebase/network
latency, a real low-end device, or AI response time. The test verifies the
presence of the balance, not that all historical/background data has arrived.

Repeat with the same synthetic build setup as the visual checkpoint:

```sh
python tools/reliability/home_readiness.py MAIN_BUILD TRIAL_BUILD \
  --chromium /path/to/chromium --output NEW_REPORT.json
```

The JSON includes every timing and the range per mode. The pass adds a
reusable measurement with no change to app runtime or published versions.

## Local checks and release boundaries

Use `npm run verify:all -- --tests-only` after installing locked dependencies
for the app, Windows and Functions. This mode runs type checks, lint and local
tests, including announcement attachments and mocked phone flows. It does not
build an app, run a dependency audit, launch the Firestore emulator, dispatch
an Actions workflow, or publish anything. Run the Firestore emulator as a
separate gate with the synthetic project if rules evidence is needed.

A source review at experiment `d401f49be6cf8decef22ad85b661f1e89c1fe933` and
main `d5d4a2d57596c5845b2f1c883c567e510c58a943` found identical definitions
for all ten GitHub workflows. None of their push filters matches
`experiment/architecture-parity`. GitHub Pages pushes are limited to main;
the other push workflows target named development branches. Android and Windows
build workflows produce workflow artifacts on manual runs. Installation
artifact publishing, Hosting, Functions and Rules have separate manual
workflows. A successful local check or a downloadable workflow artifact does
not approve release, and Hosting success does not verify a Functions or
Rules deployment. No jobs were dispatched in this review.

## Installed-app acceptance (not yet run)

Use isolated Android and Windows test profiles, with fictitious records only.
Do not point a trial client at the production ledger, provider services, or
phone system. Before any installation, record platform and OS, artifact SHA,
source revision, predecessor version and whether the test is a clean install
or an in-place upgrade. Use the project's release safety checks before
preparing an installer; nothing in this checklist authorizes publishing.

| Scenario | Required evidence |
| --- | --- |
| In-place upgrade | Upgrade without uninstalling. Confirm local ledger, configured space, and attachments still exist; record version shown and artifact identity. |
| Backup and restore | Save one ₪12.34 expense at `FF-RESTORE-R3-001` and attach a synthetic receipt marked `FF-RECEIPT-R3-001`. Download the encrypted backup via the installed app. Keep a copy outside app storage. Restore the actual downloaded file into a fresh profile; open the linked receipt. Repeat import and confirm one expense and one attachment. |
| Interrupted backup | After a recovery-password change, interrupt the first replacement attempt. Verify the previous file remains usable with its original password; then retry, download the replacement and verify the new password with clean restore. Record scheduled and manual results separately. |
| Local and shared sessions | Check offline edits and reopening on a trusted test profile. For shared browser mode, check sign-out with pending writes and verify that the next test account never sees the previous account's records. Record behavior without silently choosing a new data-loss policy. |
| Keyboard, focus and Back | Test Hebrew RTL and English LTR at 240 px and a normal mobile width, using the on-device keyboard. Confirm Save stays reachable; cancel a receipt picker without dropping the current draft; Back dismisses dialogs before navigating. Record wide Windows layout and actual file-picker behavior separately. |

Keep a separate record for a blocked or failed scenario. A mock storage,
headless browser, or local renderer pass cannot substitute for these checks.

## Evening comparison against main

Exact runtime pins: main `d5d4a2d57596c5845b2f1c883c567e510c58a943` and
experiment `adbb559517bd123f1407a029de037c74cb8370b2`. Both built with the same
synthetic help fixture. The local Chromium 158.0.8127.0 run of
`transaction_parity.py --receipts --standing --payments` passed at 240, 390
and 1200 px. The checks covered add/edit/cancel, retaining a receipt after a
simulated read failure, explicitly removing it, a new standing order and its
first entry, and custom payment selection. The test blocks all off-origin
requests. This verifies the selected Hebrew browser workflows, not full
visual parity, production behavior, or any installed-client scenario above.

## Evening Firestore rules check

The exact experiment parent `75a1ed1db9ef41d839509206ef81f5be340cc67a`
passed 69 tests in the local `demo-family-finance` project. Adding a receipt
lifecycle test brought this to 70 passing tests using Java 21 and Firestore
emulator 1.22.0. Two synthetic accounts store receipts with the same entry ID;
replacing and removing one account's receipt leaves the other's unchanged.
The rules blob was unchanged and matched main `d5d4a2d57596c5845b2f1c883c567e510c58a943`.
No rules were changed or deployed; this does not replace native restore tests.

## 2026-12-24: deferred transaction routes and shared AI entry presentation

Compared with main `0bbfbfe44a2a12c79846759703ff6e136cfe6331`, using
experiment parent `159f7f3f3ca71784ade7a671333f4dfab84244a7`.
The transaction list, add/edit form and future screen now load on demand
with a local Suspense fallback. The two Home AI cards share their markup
without combining their permissions, activity state or navigation.
A definite server rejection for a changed broadcast audience clears the
pending attempt so the administrator must confirm the fresh audience;
an ambiguous response preserves the original operation ID.

- TypeScript, ESLint and web production build passed; 815 web tests passed.
- Windows TypeScript, 77 tests and Electron/renderer build passed; the
  phone-target desktop renderer built. No installed package was tested.
- Server suite: 225 passed, two skipped, zero failed. All 26 common Firebase
  endpoint names, triggers and runtime options match main; the trial also
  exposes the broadcast preflight callable.
- Chromium synthetic comparison at 240/390/1200 px: add, edit, cancel,
  receipt retention/removal, standing-order creation and custom payment
  selection all match main. At each width the two AI cards are visible,
  the form chunk and action composer are requested only when opened,
  and closing the composer preserves the manual draft.
- Vite-reported gzip size of the production entry JavaScript: main
  443.45 kB; experiment parent 429.78 kB; this candidate 415.26 kB
  (6.36% below main; 3.38% below parent). This is a chunk-size measurement,
  not network, cold-start or installed-device timing. PWA precaching and
  remaining large chunks still affect the total download.

Structured broadcast currently rejects audiences beyond the 500-account
bound; do not silently replace that safety limit with unconfirmed or
partially delivered batches. Installed Android and Windows upgrade,
encrypted-backup restore and live phone/provider acceptance remain
unverified. No production deployment or merge is part of this pass.
