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
