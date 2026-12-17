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
Run server checks with `node --test functions/security.test.cjs functions/ai/*.test.cjs functions/ai/*.test.mjs pilot/*.test.cjs`.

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
