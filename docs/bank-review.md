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
No native/background banking refresh while the Windows app is closed; no web pilot (Android file pilot added below),
no live banking test, no public release. Complete the provider-specific reconciliation,
backup semantics, native UI tests, review licensing/terms and explicit consent before rollout.

## Phase 3: consent and launch requirements

- A separate unchecked confirmation is required before each local file connection or
  single import; no consent is remembered across connections or restarts. Revocation
  invalidates outstanding asynchronous reads/parses before persistence and releases
  the file capability. Bank-side permissions are independent; revoking this file
  connection does not revoke Caspion's bank access or delete previously saved records.
- The desktop privacy policy contains a local-pilot supplement (version 1); the web
  policy explains the current limitation. Existing global privacy-policy version and
  Firestore registration rules are unchanged; no mandatory blanket re-consent.
- Portable financial restore can carry approved transactions but not pending rows or
  decisions. If a bank ledger ID without its matching approval is detected, automatic
  ingestion and approval fail closed. Full portable inbox migration is still a gate.
- Caspion source is MIT licensed (LICENSE at d4fa768), but this is not authorization
  from any bank or card issuer. Its README disclaims risks involving credentials;
  ask the institution whether read-only credentials and automated access are permitted.
  Upstream uses keytar and AES-CTR for configuration encryption, not authenticated
  encryption; no upstream credential-security assertion or hosted scraper is approved.
  Install Caspion separately, select permitted read-only accounts, choose only local JSON
  export into a private OS folder, disable external exporters and configure its refresh.
  No vendor key, bank password or OTP is needed by Family Finance for the local import.
- For multi-device service, obtain a regulated provider's sandbox credentials, stated
  permitted uses and production contract, documented institution-hosted consent and
  revocation, supported institutions, scopes, data retention, webhook signing/refresh
  semantics, security review and legal review. Read-only; no payment authorization scope.
  Do not implement a fake OAuth endpoint or deploy a scraper with stored bank credentials.
  https://www.boi.org.il/roles/statistics/banking/online_banking/online_open_banking_data/
  https://www.gov.il/he/pages/guide_0002

### Candidate cloud provider: Open Finance (not connected)

Public docs describe server-only credentials and a bank-hosted approval step:
https://docs.open-finance.ai/docs/creating-your-first-connection
https://docs.open-finance.ai/docs/getting-started
https://docs.open-finance.ai/docs/providers

Request a sandbox organization with only `create:connections`, `read:connections`,
`read:accounts`, `read:transactions`, `read:providers` and narrowly scoped
revocation rights confirmed by provider; **no payment or mandate scopes**. Ask for
the current price, permitted customer-facing resale/use, regulator license and
whether Family Finance needs its own license, exact Israeli bank/card coverage
(including direct debit cards), transactions availability and update delays, sandbox
data, webhook authenticity/replay handling, consent expiration and deletion procedure.
Production must remain disabled until all requirements are verified.

For example, Isracard's developer portal confirms that its direct API, including
sandbox, requires an appropriate regulatory certificate, and customer consent is
performed on its own website/app:
https://www.isracard.co.il/developer-portal

## Phase 4: optional, embedded compatibility experiment (no second desktop app)

This is an isolated feasibility test, **not** a live banking connection. The lab
uses the actual BaseScraper lifecycle of israeli-bank-scrapers-core 6.13.0 (same
version and integrity as Caspion d4fa768's lockfile) with a synthetic DOM adapter.
Only fixed in-memory data is available. No URL, credentials, user HTML, bank session,
payments, file selection or network service. No Caspion installation or handoff file.
The user selects a simulated bank or card after a one-time opt-in. Review rows are
demo-only and in memory. As elsewhere in the app, notification flags may persist.
The previous Windows file pilot is independent and still requires Caspion for its
input file. Do not enable either pilot in a production release.

Build from the repository root after the usual root and desktop dependencies:
```sh
npm ci --prefix tools/caspion-lab --ignore-scripts
LAB_CHROME=/absolute/path/to/a/test/chrome node tools/caspion-lab/probe.mjs
VITE_EMBEDDED_BANK_LAB=true VITE_TARGET=phone npm --prefix desktop run build:renderer
VITE_EMBEDDED_BANK_LAB=true npm --prefix desktop run build:renderer
# In another terminal run: python -m http.server 8137 --bind 127.0.0.1 -d desktop
LAB_CHROME=/absolute/path/to/a/test/chrome node tools/caspion-lab/ui-check.mjs
```
Keep VITE_CASPION_PILOT unset. Use only a disposable offline account. Settings →
Connect banks and credit cards. The lab package is not needed for ordinary builds.

Results: the full factory bundles for Node. The browser-backed BaseScraperWithBrowser
also read an offline Chromium fixture on a Linux test host. Shipping a compatible
browser/runtime inside the Windows installer remains unverified. The unmodified
factory fails browser bundling on Node-only modules, including child_process and fs.
Puppeteer's browser entry offers connect but no launch. The portable BaseScraper
subset works in both lab renderers. UI checks on Chromium (240 and 1280 pixels)
cover fresh opt-in, notifications, Later/reopen, edit, partial demo approval,
duplicate suppression and horizontal overflow. Not an Android device, Windows
installer, background execution or real-bank verification. Do not expose browser
debugging ports, collect bank passwords, or treat a local grant as bank consent.

## Phase 6 — Leumi/MAX offline replay and provider registry

The phase 5 notification listener, bridge, permission and self-notification experiment
have been removed. No notification access is needed. The only notifications used
are the in-app review messages. This replaces the generic phase 4 fixture: the lab
calls the pinned Leumi and MAX scrapers' initialize, fetchData and terminate methods.
Authentication is NOT invoked. Only hardcoded synthetic responses are provided.
There is no live provider transport, background service or bank login. The lab
does not save financial records. Use only a disposable offline account.

The registry in src/domain/caspionProviders.ts identifies Caspion exports, including
the institution kind and display name. Check it against the installed engine using
Node 22.18+ after the lab dependency install:
```sh
node --experimental-strip-types tools/caspion-lab/check-providers.mjs
```
A recognized ID does not confer access or promise support. To add a replay,
register the concrete driver and a local response adapter in the allowlist in
embedded.mjs; add institution-specific regression cases (signs, currencies,
pending vs. posted, installments and settlements). Do not auto-enable a new
provider after a dependency upgrade. Before any live implementation, validate
a permitted authentication and read-only transport, provider terms, consent,
revocation, sandbox results and recovery. No user credentials in the renderer.

One-off reads require fresh consent. Repeated checks need separate consent, use
only the listed fixtures and run sequentially; 60 seconds after a round completes
another can begin. Hidden document, logout, failure or Stop cancels the session.
Old responses are ignored and a partial batch is not committed. There is no
notification-listener dependency or claim of immediate transaction availability.

After the normal web and phase 4 lab renderer builds, in a clean disposable checkout:
```sh
mkdir -p dist/offline
cp -r desktop/dist-phone/. dist/offline/
npx cap sync android
(cd android && ./gradlew -PbankLab=true :app:assembleDebug)
```
The separate .banklab APK removes network, microphone, installer and storage
permissions. Do not distribute or use personal data. Rebuild ordinary web and
phone bundles before normal packaging.

### Separate file pilot (disabled by default)

The optional local Caspion JSON file pilot also supports a one-time file picker
in the offline Android renderer. It requires an existing export from Caspion,
not a direct connection. Only Windows supports the watch grant. Never mix the
file pilot (which can write approved entries in the encrypted local ledger) and
the synthetic lab; the renderer build rejects enabling both. To test the file
path in Chromium with an in-memory synthetic file:
```sh
VITE_TARGET=phone VITE_CASPION_PILOT=true npm --prefix desktop run build:renderer
# Serve desktop/dist-phone alone at 127.0.0.1:8138 in another terminal
LAB_CHROME=/absolute/path/to/a/test/chrome node tools/caspion-lab/ui-check.mjs --phone-file
```
This does not validate a physical Android file picker, a live bank account, or
a production rollout. The encryption and portable-backup limitations above apply.
