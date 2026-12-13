# Bank and credit-card review — phase 1

This is a **synthetic, read-only UI and domain prototype**, not an actual banking integration.
No bank login, provider token, cloud collection, payment initiation, financial writes, or AI calls
are introduced. The feature is hidden unless `VITE_BANK_REVIEW_DEMO=true` and the renderer user
is a local-only account. The standard web renderer has no local-only account creation at present.

## Try the desktop/Android offline renderer

Build locally with `cd desktop && VITE_BANK_REVIEW_DEMO=true npm run build:renderer`.
Use a disposable offline account and open Settings → Connect banks and credit cards →
Receive sample transactions. The existing notifications center has the sample bank notice,
and its link opens the review page, using the existing AI results/transaction row styles.
Edit and select rows, go back with Later, reopen, dismiss, or approve selected valid rows.
Approval only closes the sample review items; it does not insert financial transactions.
The sample has a withdrawal requiring reconciliation, intentionally blocked from automatic approval.
Repeat sample pulls do not re-add previously processed records.

The demo storage is per local account, using privateStorage (memory on a shared device).
It is not a production queue, does not sync between devices, and cannot guarantee simultaneous
multi-tab writes. Only synthetic records are used; never import actual financial data into it.

## Next phase — provider and production gates

- Caspion is a local desktop scraper/exporter, not an official banking API:
  https://github.com/brafdlog/caspion. Validate its actual exporter schema on synthetic fixtures;
  if using an automated connector, keep any credentials on the user's device in OS secure storage.
  Do not collect bank passwords in this app, Firebase or a hosted scraper.
- For cloud sync, evaluate the read-only, consent-based Open Finance platform API:
  https://docs.open-finance.ai/. Obtain written commercial and regulatory authorization,
  pricing, sandbox credentials, refresh frequency and verified update/webhook semantics.
  Do not assume provider licensing is sufficient for our own service. Never enable payment initiation.
- Keep separate consent and provider secrets in managed server-side infrastructure, minimal
  scopes, revocation, explicit account ownership validation, encryption, retention/deletion,
  and privacy policy updates. Do not send bank data to AI or show identifiable details in lock-screen notifications.
- Add authoritative user-scoped storage with least-privilege rules and account-bound sync.
  In one atomic transaction, claim a pending provider identity, validate the edited draft,
  check existing manually entered transactions, create the ledger row and persist the decision.
  Include cross-account denial and concurrent approvals tests; never rely solely on local storage.
- Provider identities must be stable across refreshes and reconnects. Account/provider identifiers
  must be opaque, not bank account or card numbers. Handle provisional-to-booked changes,
  reversals, refunds, installment timing, missing records and incomplete provider snapshots
  as reconciliation cases. Do not delete approved ledger records or overwrite user edits on sync.
- Reconcile card monthly settlements vs individual card transactions, internal transfers and cash withdrawals.
  These are not necessarily income/expenses. Do not auto-classify them or count them twice.
- Use notifications host and existing transaction styling, allow per-row category/space/payment/date/name/amount editing, bulk approval, and Later.
  Keep waiting items until explicit decision, regardless of notification read status.
- Test sandbox on web, installed Windows and Android 12+ and verify offline/retry/revocation.
  Production rollout needs explicit approval and no real user data in testing.

## Phase 2: local Windows Caspion pilot (not production)

Source contract verified from Caspion commit `d4fa768`:
`packages/main/src/backend/export/outputVendors/json/json.ts`, `commonTypes.ts`, and
`transactions/transactions.ts`. The exporter writes one cumulative array of enriched
transactions. The supplied "hash" is concatenated plaintext, not cryptographic.
The importer creates SHA-256 pseudonymous IDs scoped by local account; never saves raw
account numbers, source hashes, identifiers, raw records or memos. Descriptions with
long digit sequences are masked. Missing/unknown charge currencies are reported as
skipped rather than guessed. ISO timestamps are converted to the Israeli calendar day.

Use a **disposable local-only account**, build the Windows renderer with
`VITE_CASPION_PILOT=true npm --prefix desktop run build:renderer`, and build the Electron
main/preload with `npm --prefix desktop run build:electron`. In Settings → Connect banks
and credit cards, import a synthetic JSON file. In Electron, select the Caspion export
via the native file dialog. The app reads only that file every 60 seconds during the
current unlocked session, with a revocable opaque grant. No path is accepted from the
renderer, no bank credentials are collected, no program is executed and nothing is
uploaded. Choose the file again after restart or account switch. Configure export
and periodic scraping separately in Caspion; upstream supports periodic scraping
and a CLI. Its output file itself is plaintext; keep it in an appropriately protected
local folder. It is not an encrypted bank connection. Never scrape from Firebase.

The queue is stored in the existing **encrypted local vault** and does not participate
in cloud sync. Explicitly approved eligible rows and their decisions are written
together using a local database batch; stable ledger IDs stop exact replay. Similar
existing transactions (same amount/currency/type within four days, across both scopes),
including source values before edit, block approval conservatively. No override for
potential duplicates yet. Unknown booked movements require explicit user classification.
Transfers, withdrawals, card settlement, pending items, installments and changed
references remain held for further reconciliation, not forced into ledger expense/income.
A rejected/failed poll preserves prior rows, and never implicitly deletes ledger records.

Limits: Caspion's source hash can change and can collapse identical transactions upstream.
The optional provider reference is used to hold detected corrections, not guaranteed unique.
The local vault preserves the inbox on normal reopen, but the app's portable financial
backup currently does not include review decisions; restore/re-import needs reconciliation.
No native/background banking refresh while the Windows app is closed; no Android/web pilot,
no live banking test, no public release. Complete the provider-specific reconciliation,
backup semantics, native UI tests, review licensing/terms and explicit consent before rollout.
