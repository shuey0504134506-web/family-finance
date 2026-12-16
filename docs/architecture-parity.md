# Family Finance architecture experiment

Baseline: `1792863dbcbda4fe43d483b5590ce4f12a21e866`. This branch is an internal
rewrite experiment, not a release or a replacement for main. Preserve layout,
copy, routing, API and storage contracts, offline behavior, and money results.
Use synthetic data and an isolated build; never point the preview at production
Firebase, AI, telephony, analytics, or release credentials.

## What the initial source survey found

The baseline contains 427 JS/TS/Java/Kotlin files across the web, Functions,
desktop renderer and Android main code trees (including colocated tests).
This is a structural survey, not a line-by-line review or security clearance.

| Area | Evidence | First verification |
| --- | --- | --- |
| Transaction reads | The monthly and historical queries duplicated projection of pending/server-confirmed status. Cache ownership, lifecycle, and Firestore details shared one block. | Same rows and statuses, same ordering and date boundaries; one upstream listener per account/scope/query. |
| Transaction editor | `src/features/transactions/TransactionFormScreen.tsx` combines form rendering, custom categories and payment methods, attachments, standing orders, and saving. | Capture add, edit and cancel against identical data; then extract form rules from I/O, keeping the same screens. |
| Shared-session sign-out | `src/services/authService.ts` awaits pending writes before sign-out; a timeout exits before clearing the session. | Test success and timeout with synthetic accounts. Decide an explicit secure-exit policy separately; do not hide a policy change in a parity rewrite. |
| Functions | `functions/index.js` combines admin, summaries, provider routing, usage, and entry point wiring. `statsFor` does four aggregate queries per user. | Pin endpoint options and authorization before extracting modules; profile reads before modifying batching. |
| Delivery fixtures | The old help preview could no longer compile after the Auth initializer changed. | Build both versions with the same in-memory fixture and no calls to production. |
| Web startup | Local production-mode build reports an approximately 1.44 MB entry chunk (0.41 MB gzip) and lazy imports that are also static imports. | Measure cold/warm screen readiness and network/download cost on the same device and fixtures; do not infer latency from bytes alone. |

## Landed first slice

The transaction service now owns Firestore queries and data projection. The
snapshot registry only owns listener lifetimes, retained values, and cleanup.
Public service signatures, queries, 60-second grace period, storage shape and
UI source are unchanged. Monthly ties still sort newest-first; the historical
feed retains upstream order. New lifecycle checks cover synchronous failure,
stale notifications, retry and idempotent release. The same transaction
contract test was run on both baseline and candidate. The fixture-only Firebase
adapters were refreshed without wiring the experiment to production.

## Acceptance before replacing further parts

1. Capture baseline results with synthetic records: balances in integer
   minor units, date/month boundaries, pending-write indicators, offline edits,
   restore with receipts and retries, and account separation.
2. Capture screenshots and complete actions at 240 px and normal mobile and
   desktop widths. Keep Hebrew RTL and English LTR, navigation, keyboard and
   accessibility working. Run paired tests, not just screenshots.
3. Build modules behind current entry points; one independently reversible
   change at a time. Changing business rules, retention, auth or database
   schemas is not implicit approval and needs its own reviewed change.
4. Before any production proposal, verify real Android and Windows installs,
   signed artifacts, native backup/restore, and actual device input. Measure
   representative cold/warm timings before claiming a performance gain.
   Use a private build-only preview first. No production releases, DNS updates,
   database writes, or workflow dispatches from this experiment.
