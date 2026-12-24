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

## Whole-repository coverage

See the [feature parity ledger](architecture-parity-entrypoints.md) for pinned,
entry-point-level comparisons and open differences.

The rewrite covers every first-party area below, not just the transaction
screen. A row is complete only when reviewed and its acceptance checks pass.
The table tracks coverage, not a mandate to replace good code: generated icons,
media, dependencies, the Gradle wrapper, and other vendored files are not
rewritten. Lockfiles and build definitions change only for specific reviewed
reasons. The same applies to public schemas and release identities.

| Area | Source | Status and completion check |
| --- | --- | --- |
| Identity, isolation and recovery | `src/features/auth`, `src/firebase`, `src/services`, Firestore rules, `rules-tests` | Open; test access, shared-device sign-out, encrypted restore with receipts, retry, and account teardown with isolated fixtures. |
| Ledger, money and imports | `src/domain`, `src/data`, transaction feeds and forms, budget, history, FX and import | Started: shared feeds and category decisions. Compare totals, cents, date/month, offline state, no duplicate writes, and import results. |
| User-facing workflows | Remaining `src/features`, routes, components, hooks, i18n, styles and assets | Open; cover existing layouts, text, keyboard and navigation in RTL/LTR and all target widths. |
| Cloud and voice | `functions`, `pilot`, Firebase config/indexes, AI and phone entry screens | Open; keep endpoint signatures, permissions and quota semantics; verify via emulator and isolated phone data. |
| Android | `android`, `capacitor.config.json`, `src/native` | Open; installed-device acceptance for receipt, backup, offline, back button and update integrity; preserve package/signature. |
| Windows | `desktop`, Electron/renderer boundary, local storage and packaging | Open; installed-device acceptance for upgrade, offline, restore, session boundaries and existing compatibility. |
| Build, test and documentation | `.github/workflows`, `tools`, `demo`, `public`, `docs`, root configs and manifests | Started: synthetic help fixture and browser comparison. Inventory dead build paths, reproduce candidate builds without publishing, and distinguish examples from production. |

Second slice: transaction category display, precedence, reactivation, and name
validation now live in a pure domain module. The screen still owns user events,
writes, and feedback. Existing category order, management dialog, and storage
contract are preserved. `tools/reliability/transaction_parity.py` compares
untouched UI entry points using two independently built versions of the same
in-memory help fixture and blocks all off-origin requests.

Third slice: the attachment draft owns its own load and save lifecycle. A failed
or in-flight receipt read is not treated as an empty receipt list, so normal
transaction edits do not delete an unread receipt. Pending local image changes
belong to one account and one entry. Explicit removal is still saved when the
transaction is saved, not when the removal button is pressed. Existing
non-blocking Firestore behavior remains unchanged.

Run the browser comparison with `--receipts` and the same refreshed help fixture
on baseline and candidate to verify a synthetic PNG survives successful save,
an edit after a simulated read failure, and cancellation after pressing remove.
The test also verifies that a confirmed removal deletes the image. This is a
browser fixture result, not validation of Android camera, Windows file picker,
or installed-app backup/restore.

Fourth slice: the form's write queue is now a service independent of React.
It queues a new standing order before the first expense and returns immediately
for offline navigation. Editing an already-linked entry does not create a
second order. Independent rejection notices remain unchanged. The writes can
still succeed or fail separately; do not claim atomicity. Evaluate a Firestore
batch only as a separate, explicitly tested behavior change on each platform.
Browser comparison can opt into `--standing` to validate a single linked first
entry and the next due date in the isolated fixture.

Fifth slice: the optional standing-order suggestion lookup owns its 1.5-second
deadline and clears the timer on success or failure. The form still shows the
same matching suggestions or leaves when there are none. A late offline read
cannot change the settled suggestion. The deadline does not cancel Firestore I/O.

Sixth slice: the payment picker now calls pure plans for adding and removing
custom options. The plans preserve income/expense separation, validation and
the cash fallback when deleting the currently selected option. Persisted past
labels, rendered controls and write timing are unchanged.

Seventh slice: shared-device sign-out separates the pending-write deadline from
session cleanup. Tests exercise the real logout entry point with synthetic
Firebase boundaries before and after the extraction. Shared devices still wait
up to eight seconds; trusted devices skip that wait. A timeout or rejected
write still stops logout before cleanup. This is a known policy gap, not a
security fix: a forced exit that can discard unsynced edits needs a separately
reviewed UX and policy.

Eighth slice: ordinary recovery and password-change rotation share the same
record-context encoder. Its persisted byte format, cryptography and key
lifetime are unchanged. Synthetic Web Crypto tests check that rotation preserves
the original box and timestamp, does not alter the live login, and cannot rewrap
a box for the wrong record. A separate test verifies an account switch prevents
an outstanding decrypt from returning the old account's recovery phrase.
These are local tests, not verification of cloud restore or native upgrades.

Ninth slice: share the eight-second pending-write deadline between sign-out
and backup/restore. Both callers keep their own error text and existing rules
for when to wait. The wait does not cancel writes. Verification uses mocked
writes and clocks, including the original logout entry-point tests.

Tenth slice: separate a single append-only restore transaction from ordered
collection traversal and the explicitly requested settings update. Mocked
storage tests pass before and after: existing records are not overwritten,
sample expense and receipt are present, retry adds nothing, and transactions
keep their 25-item and 5-item limits as applicable. This does not establish
atomicity across all chunks or installed-device encrypted restore.

Eleventh slice: budgets and transactions now validate exchange rates through
the same conversion path. Legacy records remain denominated in shekels.
Missing, non-positive or non-finite rates still leave a foreign transaction
in the list but out of totals, and omit an unconvertible foreign budget.
The rounded converted value does not replace the original record.

Twelfth slice: ledger totals add matching amounts directly with the same
checked integer addition as other sums, without copying arrays. Income and expense keep
their own source order, validation order and intermediate overflow checks.
The tests run the original and refactored entry point against signed minor
units and overflow boundaries. No speedup is claimed without measurement.

Thirteenth slice: native text exports and receipt images share their cache,
share-sheet and Documents fallback. Text still prefers Android Downloads first
and writes UTF-8; images still go straight to the share sheet with base64
bytes. A dismissed sheet does not trigger a fallback write. Tests mock the
Capacitor plugins; Android storage and iOS share UI remain device checks.

Fourteenth slice: the Windows vault write queue delegates encoding and storage
of one encrypted snapshot to a separate method. It still captures the state
when a queued write starts and leaves file format, encryption, retry, and
close-time revision checks unchanged. In-memory disk testing pauses a write,
edits a record, and verifies that reopening sees the newer value plus its
pending sync operation. This is not installed Windows or disk-failure testing.

Fifteenth slice: AI review's evidence selection separates question
classification from field projection. Synthetic fixtures pin exactly what
daily, budget, general-help and mixed questions pass forward. Mixed questions
still retain their prior broad evidence (except internal space); this is not a
change to consent or minimization policy. No provider was contacted.

Sixteenth slice: parsing the optional AI response title is separate from
stream state and emission. Tests split the header at every character through
the closing marker and verify unchanged handling of partial, unfinished and
oversized headers. Response text, title bounds, prompt and provider settings
are unchanged. All responses in the tests are synthetic.

Seventeenth slice: Hebrew and English document metadata share one locale
table and stored-language validation. Tests pin document direction, localized
title and manifest, invalid-choice recovery, and preserving a manual choice.
No translations, storage keys or browser fallback policy changed.

Eighteenth slice: settings section navigation shares query and Back
decisions between the header, URL hook and router tests. A menu entry still
goes back one history step; a direct link replaces itself with the list.
Unrelated query values are preserved. No routes, screen titles, or layout
changed; this is router-level evidence, not a native Back-button test.

Nineteenth slice: sync notice retention and deduplication are independent of
the React provider, and stored and new notices share the same retention window.
Tests pin the newest-first limit and prior-day replacement for popups. A
same-day legacy non-popup still suppresses an otherwise identical later popup;
this remains a known behavior gap, not a fix.

Twentieth slice: reminder updates separate deadline calculation from storage.
Selected reminders share a single next-calendar-month deadline; expired values
are pruned and unrelated active reminders are preserved. Tests cover shared
device memory and clearing it, plus the prior calendar and account boundaries.
No account synchronization or fallback retention policy changed.

Twenty-first slice: period reporting groups selected business transactions
by month in one pass before applying the existing monthly transfer rules.
Tests keep profit and loss separate per business and month, verify both
transfer modes and exclude out-of-period entries. No timing claim.

Twenty-second slice: import approval and validation remain outside the
function that builds one accepted transaction. Tests verify stable row IDs,
input order, cent-level amounts and skipping invalid rows alongside the
existing duplicate-review tests. No importer policy or write path changed.

Twenty-third slice: annual and monthly budget readers classify the same
document types through a shared collector. Effective monthly budgets group
defaults and overrides in one pass. Synthetic tests pin zero overrides,
category order, annual exclusion and isolation between businesses.

The [end-of-night verification record](architecture-parity-verification.md)
pins the checks, fixture baseline, and remaining acceptance work. This is
a milestone in the experiment, not completion of the whole repository.

## Daytime verification

The Firestore rule suite now covers owner access to synthetic receipt,
notification-state, and notification-event records, and denies reads by a
different account or an anonymous client. The pre-change suite had 66 passing
tests; the expanded suite has 69. This used the local `demo-family-finance`
emulator and the unchanged `firestore.rules`, not production. Run it with
`npm run test:rules` (Java 21 for this emulator). In a managed environment,
use a writable `XDG_CONFIG_HOME` and `CI=true` for the Firebase CLI; no
administrator privileges or production credentials are needed.

This covers named data paths, not complete authorization or account-deletion
acceptance. Rules policy and deployment remain unchanged.

Windows logout now names the sync shutdown and local-session cleanup phases
without changing their ordering. Synthetic controller tests keep the active
session and expense on a failed vault write, then retry and reopen it. A
cloud sign-out failure still allows local state and the recovery session to
clear. These are controller tests with fake storage and cloud boundaries,
not verification of installed Windows or cloud-session revocation.

Android's Back adapter handles dialog cancellation before choosing browser
history or app exit. Synthetic Capacitor and document tests pin native-dialog
priority, canceled close, Escape for custom modals, nested-screen history,
and exit on a root or with no usable history. This does not replace hardware
Back and keyboard checks in an installed Android build.

## Browser managed-backup persistence

`managedBackupDb.ts` owns the IndexedDB schema, metadata lookup and append with
retention; `managedBackup.ts` still owns scheduling, complete export, encryption
and account/recipient guards. The schema, storage keys, ordering and retention
are unchanged. In Chromium, the local fixture `tools/reliability/managed_backup_db.py`
checks legacy salt lookup, the newest three copies per account, rollback on an
aborted duplicate-key append, availability after reload and account-scoped reads.
The fixture stores opaque synthetic envelopes; it does not test cryptography.
Filesystem downloads and clean installed-device restore remain separate checks.

## Windows local-process boundary

The experiment checks the sender once at the Windows IPC entry point for file
storage, the file picker, and updates. These calls and close-with-save
acknowledgements require the active window, its top frame and the packaged
app document. A route fragment still belongs to the app document. The existing
preload API, file names and contents, installer verification and navigation
rules did not change.

The regular route/storage/picker/close flow passed before and after against a
mocked Electron host with temporary synthetic files. It also covers the
existing updater entry point using a failed mock metadata response, with no
installation. The new boundary test checks that unrelated frame metadata
does not pass the guard. Installed and portable Windows startup, close,
offline reopen and an in-place upgrade remain separate acceptance checks.

## Move existing household transactions to a business

The move UI and shared move service were retained. The same synthetic store
tests passed on pinned main and experiment for selection, receipt retention
by transaction ID, household totals when business net is excluded, and
interruption before a second chunk commits (90 moved, one remaining). This
covers service logic and totals, not the actual dialog's confirmation or
cancel controls, a live account, rules deployment, or the native Windows
local move adapter.

## Home header on narrow and wide screens

The current main arrangement is represented in the trial header: Search joins
the left Settings/Notifications/eligible Download group at 1000px, and at
smaller widths Search stays with the compact menu. The original logo, tagline
and wide design are preserved, including the 1200px layout rule. Month
navigation and direct return to the current month keep their existing state
and routes. The sidebar's category-management entry and active-tab styling
are not part of this slice.

`tools/reliability/wide_header_parity.py` checks the isolated help fixture in
Chromium at 240, 320, 321, 390, 999, 1000, 1199 and 1200px in Hebrew and
English, plus a desktop bridge stub at 1200px in both languages. It checks
grouping, branding, month navigation, Search routing and whether Download
belongs in the header. It does not exercise an installed renderer, a download
or a device.

The prior 240px arrangement could let menu or notification controls receive
taps meant for a month arrow, or vice versa. The trial gives the full month
selector its own row at up to 20rem (320px at the default font size) without
dropping controls or changing route and month state. The fixture checks hit
targets, taps both arrows, returns to the current month and opens Search
through the existing compact menu. The mobile result is touch emulation, not
physical QIN acceptance.

## AI review scrollbar

The wide AI review conversation places its scrollbar on the right while the
Hebrew thread and its tables remain RTL. The left history panel and composer
stay still while the conversation scrolls. The narrow layout keeps its prior
direction and history behavior. The isolated stylesheet test
`tools/reliability/ai_scrollbar_parity.py` uses a synthetic conversation, wide
table and visible scrollbar in Chromium at 390, 699, 700 and 1200px in both
directions. It does not test sending a message or an installed Windows app.

## Scoped debt category preferences

The debt form and backup restore now share a single legacy/scoped catalog
validator. A scoped edit reads the latest catalog in a transaction; another
space's preferences and the fallback for spaces without a scoped entry are
retained. Mock-store regressions exercise actual export, preview, restore,
and later edit entry points. They also verify invalid settings are not written
and an unavailable transaction does not fall back to a stale full write.
As on main, cloud preference edits require an online transaction; cached reads
remain separate. The Windows source adapter runs local transactions, but
installed Windows/Android and real backup-file restore are not covered here.

## AI action method selector

The action page shows the existing app and phone choices with instructions for
the current mode. The copy is translated, hides the dictation hint when voice
is unavailable, and keeps the follow-up instructions out of the trial's
unavailable phone path. No changes were made to the phone eligibility check,
phone service, permission state, submission, or confirmation flow. Main's
expanded phone pairing, signup, and per-line business access are separate.
The isolated selector was also exercised with keyboard and touch in Chromium
at 240, 390, and 1200px in Hebrew and English, with the trial phone path both
available and unavailable. Those checks did not mount the phone service.

## Transfer preview and an interrupted response

The household-to-business transfer checks the active account across async
store reads, category discovery, commit preparation, and returned progress.
A response for a previous account is not supplied to the new session. One
synthetic transfer drops the first commit's reply; the next read presents
only the uncommitted row, with no duplicate amounts or IDs after completion.
The transfer layout and confirmation flow are unchanged. These service
checks use an in-memory store, not installed devices or a live connection.

## Cloudflare account selection: server contract

The existing save and temporary configuration routes accept an explicitly
selected account ID. Discovery only auto-selects a unique complete result.
Several results or evidence of further results prompt a choice instead of
assuming an account. The server verifies Workers AI model metadata access;
this does not send financial data or verify that inference can run. The saved
credential format and provider-independent batching are unchanged.

The trial client shows a picker after ambiguous discovery and supports manual
ID entry. It clears a previous choice when the Cloudflare key changes. Temporary
mode retains the server-confirmed ID only for the same account and key, while
saving another provider does not reset that selection. In the mocked settings
screen, Google saves first, a Cloudflare retry submits only the remaining key,
and invalid or missing choices do not trigger another call. Chromium covered
240, 390, and 1200px in both languages, in temporary and persistent modes.
These are mocked application flows, not live provider or release checks.

## Renaming a transaction category

The existing transaction form's rename action now updates the category and
the discovered transactions and standing orders in its space and type together,
including previous years. Amounts, dates, IDs, receipts, and budgets are unchanged.
Writes use a single transaction; the cloud flow requires a current connection
and no pending writes in the discovery snapshots, like the main implementation.
Mock-store tests cover both household and business scoping, the legacy default
business, and rejecting stale or failed edits without a partial write. New
records created concurrently after discovery and installed devices were not
covered. The full category manager route, create/merge and debt-specific rename
remain separate work.

## Phone pairing status

Phone pairing status reads have a bounded timeout. A failed status probe during
an unexpired pairing can retry, but an expired pairing stops polling. The
existing one-time code is shown only for the same valid request and disappears
when it expires or a cancellation is acknowledged, even if the follow-up read
fails. No provider calls, phone linking rules, linked-account access, or
recording and draft behavior changed.
The actual pairing view was checked with a fake callable and a simulated
clock in Chromium, in Hebrew and English at 240/390/1200px. The check did
not call, link, or disconnect a real phone number.
