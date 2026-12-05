# Reliability review — 2026-12-06

Base: `09f710edc23547c8c8f2dce983be3cb9b9761237` (main at review start).
Open PR #28 concerns download/installation and is not merged here. Existing main includes PRs #31 (forecasts), #33 (AI drafts/batch), #34 (AI/localization), #35 (sync/admin), #36 (local password) and #38 (permission screens). Reviewed branch histories and existing changes before editing; no overlapping open PR was identified.

No production deployment, main merge, live account, real financial records, or provider configuration changes. In particular, an intentionally deleted expense is not treated as a persistence failure.

## Evidence and limits

| Area | Before / what changed | Evidence | Still open |
| --- | --- | --- | --- |
| Android automatic backup | Reused name / old MediaStore row removed before writing. Unique names, pending row, sync and confirm, delete failed new row only. Last confirmed location/time; browser download marked attempted. | Unit regression for unique path failed on baseline; mock write error and fallback tests pass. Java reviewed, not executed. | Actual Android 12/newer, storage-full, install/update, restore; old versions accumulate, manual cleanup after verification. Install HTML and Android docs updated, PDF not regenerated. |
| Windows vault | Rejected chain blocked later writes; close did not await completion. Retryable queue and close IPC handshake. Local deletion requires local password, differentiated from cloud password. | Baseline vault retry, local removal and reconnect tests failed; pass now. Electron builds; Chromium renderer persists synthetic changes on reload. | Real Windows close, filesystem failures and upgrade installer; OS termination cannot be guaranteed. |
| Sync | Desktop idle before acknowledgment and manual reconnect gap. Require last sync before label, reconnect manually. Web Firestore pending metadata support already present; now require non-cache snapshot and matching pending revision before showing the sync confirmation, to avoid false confirmation on rollback. | Controller and transaction confirmation unit tests, code review. | Live test-server acknowledgment/rejection + offline/online on web/mobile/Windows, no real accounts. |
| Import | Preview did not allow row editing; notes not reliably parsed, duplicate or invalid data risk. Editable date/name, conservative labeled merchant extraction, preserve note, rejected rows with reasons, suspected duplicates unchecked; reject exact existing IDs. | Baseline invalid date/reimport regression failed; tests pass. Synthetic CSV in renderer, edited merchant/date and retained note verified after reload. | Original bank XLSX structure subsequently inspected; synthetic regression below. Real native picker and other formats remain open. |
| Search and back | Wide shell back override and duplicate history entry. Reuse existing search entry, keep query/filter/scroll; transient highlight bound to target; preserve focus CSS. | Chromium renderer search-open-result-reopen-back and app back; highlight disappears. | Exact live web reproduction, Android back hardware, filter/scroll and form return on all platforms, keyboard focus audit. |
| Debts | Generic delete names. Identify each record by name/date and show debt in confirm; Android back handles open modal. | Code review and compile. | Screen reader, cancel/confirm and device back manual validation. |
| AI entry | Existing batch support and explicit save retained. Editing description preserves prior manual drafts and shows new interpretation for explicit keep/replace; goods debt can omit amount/payment (existing schema convention). Recording fallback/explicit send, no auto upload. | Unit tests and code review. | Browser speech and microphone real tests, conflict UX per-field, live synthetic provider calls. |
| AI providers | Main has routing/fallback; add quota/permission tests separate from transient 503. | 38 AI tests with mocks. | Actual provider test environment and credentials not available; no production key/config changes. |
| Language/auth/help | Main already has pre-login switch; stop desktop remount; reset failure no fake success; bilingual help search; local-login route. | Chromium renderer language switch retains email; Hebrew and English help find budget, with LTR confirmed. | Full LTR path, all translated images, errors, native display/widget/shortcuts and reset mail against test server. |
| Platform UI | Native file picker cancellation/errors differentiated; smaller min window; quick entry shows target space; recent activity before foldable comparisons. Net business transfer handling preserved. | Code review, production builds. | Native title/picker, 125/150% & half screen, touch/RTL/LTR, complete navigation and accessibility audit. |

## Reproduction commands and results

- `npm run check` — TypeScript, ESLint, 526 Vitest tests in 74 files, web production build: passed.
- `cd desktop && npm run typecheck && npm test && npm run build` — 66 tests in 7 files, Electron/renderer build: passed.
- `node --test functions/ai/*.test.cjs` — 38 passed.
- `cd desktop && VITE_TARGET=phone npm run build:renderer` — offline Android web bundle built (not an APK).
- `python tools/reliability/smoke.py --chromium /path/to/chromium` — passed in local Chromium, requires Python Playwright and desktop renderer build. Network requests other than local synthetic assets blocked; no production account. This is not an installed Electron/Android device test.
- Before-fix evidence: three desktop regressions, backup filename regression and import validation/reimport regression failed on baseline (five total). After changes these are included in passing suites.
- Bundle-size warnings remain in Vite builds. No Android SDK/ADB available; environment is Linux, so Windows installation/upgrade and Android hardware tests remain unverified. No CI results claimed.


## Follow-up verification (before publication)

- GitHub Actions [AI platform verification #87](https://github.com/shuey0504134506-web/family-finance/actions/runs/47583877729): all steps passed, including the web build, WebKit localization smoke, Firestore rules emulator, desktop build/tests, provider/security tests and dependency audits.
- Extended local Chromium smoke passed: retained search filter after reopening, edit-form return to same list, goods-debt creation without amount/payment, distinct accessible delete names, cancel preserves both debts and explicit confirm removes only intended one, backup JSON download and non-destructive restore (original transaction retained, new synthetic transaction added).
- These are renderer and emulator/rules tests, not hardware accessibility or native installation tests. 

- Original bank XLSX header and structured card-note format inspected privately; no personal rows included in repository or tests. Added a synthetic regression for the generic debit description, extracting a business from the card-note suffix, preserving both note columns and the former import identity. Unknown merchant remains for human review. The new regression failed before the parser fix and passed after it.
