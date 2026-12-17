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
