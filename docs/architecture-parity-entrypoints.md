# Feature parity ledger

This ledger compares checked-in source, not the live deployment. A row can be
present in both builds but still differ in who can see it, what it does, or what
it stores. Keep main-only changes separate from refactor regressions. Use
fictitious data; record browser, emulator and installed-client evidence
separately.

## 23 December 2026 - main compatibility checkpoint after #87

**Release status: hold.** This supersedes the older 250-recipient entry below.
The starting trial was `33b3e51d067bbad228d816ec5ead09b98bb47809`.
The tested main baseline is `0bbfbfe44a2a12c79846759703ff6e136cfe6331`.
The code candidate is `d500219cf8858e562ddc373c79c8c306a949fa77`.
No deployment or production configuration change was made.

| Path | Evidence | Remaining release check |
| --- | --- | --- |
| Phone call routing | [bd03617](https://github.com/shuey0504134506-web/family-finance/commit/bd036172291065e17389a4ac6ba3995e8d06cb3f) includes main #87. Pilot tests cover category key 8, partial final pages, older ongoing calls, recent expenses and income, and business boundaries. | Test real provider key delivery, timing, playback and consent with dedicated synthetic accounts. |
| Installed admin clients | [42a37ce](https://github.com/shuey0504134506-web/family-finance/commit/42a37ce50746c562d2657e71e4346bff06d977f4) accepts the released content payload, including empty buttons, without demanding newer metadata. Both paths require current admin authorization. Requests containing any receipt or audience metadata stay on the strict path. | Test a released admin build against the candidate backend, including withdrawal and attachment access. Old clients do not send an idempotency key. |
| Group delivery | [d500219](https://github.com/shuey0504134506-web/family-finance/commit/d500219cf8858e562ddc373c79c8c306a949fa77) restores the main group selection limit of 500 for buttons and polls. Fake storage tests exercise replay of the same poll, attachment and receipt. | Verify full transaction capacity in isolated Firestore. New structured broadcasts preflight the audience and still fail closed above 500 approved accounts. Main's broadcast route has no equivalent cap. Do not claim unlimited broadcast parity. |
| Sync and local storage | [1bc6852](https://github.com/shuey0504134506-web/family-finance/commit/1bc6852821760a2b9242fd570120de0e2a477411) matches main's target order. Run `node tools/reliability/upgrade-queue.mjs ../baseline`. Main serialized a seven-write queue plus a deletion. Both engines retained it offline, applied each operation once after concurrent reconnects and produced the same state readable by main. | Loss of the first acknowledgment prompted a second transport attempt at the same document path in both engines, with one final record. Two physical clients remain untested. |
| Offline profile and backups | Build both desktop renderers and the trial phone renderer. Run `python tools/reliability/smoke.py --upgrade-from ../baseline/desktop/dist` with a Chromium executable. The same offline browser profile reopened on trial after creating records on main. Encrypted backup, failed rotation, scheduled retry, and repeat restore checks passed. In a second run with `--upgrade-after-backup`, the latest managed backup was byte-identical across builds. Both main backups restored in clean trial profiles. | Native vault, clean installation, OS permissions, and signed update tests. Browser storage is a simulation. |
| Packaging | [5b74975](https://github.com/shuey0504134506-web/family-finance/commit/5b749755070d9046337a2c87f0493b9e01fd796c) includes split runtime dependencies in the local candidate archive and tests the extracted export list. The trial has 26 matching main Firebase endpoints plus the audience preview. | Signed Android and Windows verification and private artifact scans remain open. |

Local results: 803 app tests, 77 desktop tests with simulated platform APIs,
225 server and pilot tests (two emulator cases skipped), type checks, lint,
Java transfer checks, Web and renderer builds, 18 visual comparisons and six settings navigation comparisons at 240, 390 and 1200px in Hebrew and English. All three production dependency audits reported zero
known vulnerabilities. Rule files, Firebase configuration, Android manifest,
dependency lockfiles and production deployment workflows match main. The rules
run was stopped by automatic approval review over a public Firebase connection.
No pass is claimed for this run. Repeat in a network-isolated environment,
including account removal and admin workspace tests.

Before merging, fetch both refs again and verify main is still an ancestor.
Any new main changes require fresh reconciliation and affected tests.
Deployment order matters: a push to main may publish Pages automatically,
whereas Functions and Hosting have manual workflows. Confirm the compatible
backend and its audience preview are available before serving the new client.
Preserve the previous versioned build and its configuration for rollback.
A client rollback must retain the compatible backend while newer clients exist.
Never restore a stale database snapshot over newer user writes.

## 23 December 2026 - reconciliation through phone update #86

Started on trial `0247982829270ba70266fa369b701d7b9c8b7678`. The first main
snapshot was `cd0d3ceb9960278e3fe32f95ad5f9307ca1e7e3e`. The last was
`d54a3e8935a406d07f63a7044e3282b5409e0d0e`. The second change affected only
phone server code and its tests. Earlier entries below are historical.
The trial includes both main parents. Nothing here is deployment approval.

| Component | Active paths and evidence | Still open |
| --- | --- | --- |
| Category manager | CategoryScreen delegates edge scrolling to useCategoryAutoScroll. Compared creation, rename, merge and undo with buttons and with Chromium pointer drags. Both variants passed all 27 combinations of width (240, 390, 1200), household or two businesses, and expense, income or debt. | Sustained touch at the edge, concurrent editors and native accessibility. |
| Payments, cheques, forecast and schedules | Matched add, edit, cancel, receipt retention/removal, standing order and custom payment paths at three widths. The synthetic 6,000-row forecast had 103 entries in each build. | Multi-client cheque processing, installed upgrades and loan history after offline conflicts. |
| Settings and AI | settings_parity.py covers filtering, no results, clearing, opening phone settings and going back in Hebrew and English. All six width/language combinations matched. The 18 software-raster image checkpoints cover home, receipt form and settings. ActionComposer maps service suggestions through prepareActionRow. | Real registration, device microphone, provider keys and network errors with actual providers. |
| Phone | phoneTicket and incoming calls share session validation. Guided calls have an independent generation where allowed by main. Transcription still checks consent. List reads, playback choices, marking, replay, skipped items and migration are exercised by the pilot suite. | Carrier audio, actual timing, recording and end-to-end delivery to a signed-in client. |
| Import and sync | useImportSheets owns parsing, overrides, row edits and cancellable history lookups. ShoppingReview uses the shopping parser and list service. Account appearance documents use syncTargets. Tests cover retry and isolation. | A real reconnect with lost acknowledgments and two installed clients. Exactly-once behavior after an ambiguous server response remains unproven. |
| Admin | AdminScreen keeps account and log state above navigation. AccountList, AdminLog, Development and Outgoing render sections. The adminWorkspace and noticeAttachments services separate remote calls and file operations. Compared visible text and routes for account selection, single and group compose, and an empty log against a synthetic admin fixture at three widths. No actual send. | Detailed permission combinations, drafts across sessions and withdrawal during live concurrent changes. |
| Storage and backups | Firestore and Storage rule sources equal main. Clean browser profiles restored old and new encrypted backups. Repeating each restore was disabled and search returned a single matching record. Chromium smoke covered rotation failure, scheduled retry and the Android offline renderer. | Real clean installs and keystore persistence. Storage rules were source-compared only. |
| Android and Windows | Android update transfer, trust checks, filenames and export storage are separate from Capacitor. Java 21 compiled application Java against Android 14 Robolectric classes, Capacitor 8.6.3 and AndroidX, using a temporary R stub. NativeTransferTest exercises pure Java. Electron guards frame identity centrally before storage, file picker and updater handlers. | Signed APK, real widget, MediaStore, package upgrade and installed Windows IPC, picker and installer. |
| Tools | The two help screenshot encoders share help_assets.py. Synthetic outputs were byte-identical to main. Failed image reads leave the previous gallery intact. Runtime graph review retained type-only modules, test helpers, build plugins and platform aliases. | The graph measures reachability only. Further review of complex components, server handlers, maintenance, capture and build scripts is still required. |

### Security and test boundaries

The trial retains its additional adminPrepareNoticeBroadcast call, explicit
audience confirmation and atomic limit of 250 for structured deliveries.
Plain group messages retain the 500-recipient selection limit. This is a
known difference from main. Retry tests cover an unchanged structured
message while the sending view stays mounted, without claiming general
exactly-once delivery. The 26 main Firebase endpoint names, triggers and
runtime options matched. No production calls, keys or user records were used.

Trial suites passed 802 application, 77 simulated desktop, 204 server/pilot,
77 Firestore emulator and one standalone account-removal emulator test.
The main server/pilot suites passed 167 tests. One large import comparison
exceeded its five-second test timeout during parallel builds. It passed alone
and with reduced worker concurrency without increasing its timeout. The
restore test now waits for the matching merchant before checking uniqueness.
Browser comparisons use synthetic data, including an in-memory admin fixture
with fake callables. No physical device was tested.

Local medians for main and trial were 63.76 and 26.81 ms respectively for
forecast calculation, and 110.73 and 0.024 ms for 100 task selections with
20,150 local documents. These exclude rendering and network access.
They do not establish a whole-app speedup.

## 22 December 2026 - payment changes and runtime verification

The resumed checkout started at `540b187152951abb3e3b46a210a8be7ce06fa0a1`.
GitHub had advanced to trial `26a4ddc9cc017c9c5512b0f1e797143c1b1cc99b`
and main `177405aa920080ac58ce0bea07660eeb75bc556d`. Commit
[e21ecde](https://github.com/shuey0504134506-web/family-finance/commit/e21ecde2d89b8b46b49b6cd16250d4b95947d83f)
incorporates that main parent. The split screens keep the shared PaymentOptions
component. The header and menu CSS matches main. All older entries below
describe earlier checkpoints. This trial has no deployment or device sign-off.

| Component and execution path | Changes and evidence | Open work |
| --- | --- | --- |
| Categories, transaction and debt forms | TransactionCategoryField, categoryStore, planCategoryEdit and prepareDebtEntry isolate editing, account checks, affected rows and debt validation. The same filtered rows drive history and writes. Browser comparisons covered create, rename, merge, undo and switching spaces for expense, income and debt in household, first business and second business at 240, 390 and 1200px. All 27 combinations passed. | The fixture stages writes until callback success. Concurrent clients, offline conflicts, drag gestures and native input remain unverified. |
| Payments and month header | Both builds exercised removal of a selected custom method, explicit reselection, hiding cash and restoring it. Adding, editing, cancelling, receipt persistence and standing orders matched in all three widths. The 18 header checks covered both languages, touch, wide layout and a desktop bridge stub. At 240px the 19px month label was centered in both languages. | Native WebView and installed Electron. Check historical payments after an installed-client upgrade. |
| Forecast, history, pending cheques and schedules | The paired forecast comparison matched synthetic outputs. Tested first-business field omission, second-business IDs, atomic cheque staging, paid debt limits and schedule validation. | Device suspension and automatic settlement after reconnect, returns and cancellations with two writers. |
| First run, settings, phone and AI | First-run focus, back, skip, business inclusion and exclusion passed in both languages at all three widths. usePhonePairing delegates typed line operations to phonePairing. Tests cover direct vs code, business permission changes, disconnect and failures. Separate AI capture, review, save, streaming and usage code. | End-to-end signed-in settings search, real provider and microphone, carrier playback for tasks and shopping. No external calls or customer data used. |
| Admin and notifications | Account actions, chart rendering, notification subscriptions, scheduling and filtering are separate. Tests cover hidden rows, duplicate replies, pending phone corrections and debt deadlines. | Trial-only adminPrepareNoticeBroadcast checks audience before delivery. This security-related difference remains intentional. No live notices sent. |
| Storage, sync and recovery | Indexed direct children, queue count and overlap tests on a reloaded local database. Browser smoke covered encrypted save, failed rotation, scheduled retry, reopening and repeated restore in clean profiles using old and new backups. IndexedDB isolation and aborted writes passed. | No real network outage or native restart tested. A single simulated successful write does not guarantee exactly-once delivery after ambiguous server acknowledgment. |
| Runtime coverage | Run `node tools/reliability/runtime-modules.mjs` for the Vite graphs and Node entry bundles. Checked routes and dynamic references before dropping ScopeSwitch. Keep desktop app alias, controller test probe, budget types, parser test helper, development JSX runtime and locale build plugin. | Module reachability cannot prove a rewrite. Native Android, Electron IPC, residual screens, test helpers and maintenance tools still need individual review and refactoring where necessary. |

### Local test boundaries

- Main checkout with the added split regression passed 604 tests. Trial passed 790 app tests, 76 simulated desktop tests and 177 server and pilot tests. The emulator-only account removal case passed separately. All 75 Firestore emulator tests passed. Firestore rules and storage rules have no source changes from main.
- Type checks, lint, Web, Electron main/preload, desktop renderer and phone offline renderer builds ran locally. No signed installer or Android APK was built. Browser comparisons use identical isolated help fixtures and block requests outside loopback. They do not authenticate real users.
- For paired comparisons, prepare separate clean main and trial directories and use the trial's help fixture entry, fake Firebase modules and fixture config in both. Build with `vite build -c tools/helpcap/vite.config.ts` into separate output folders. Run `category_parity.py`, `transaction_parity.py --receipts --standing --payments`, `visual_parity.py` and `home_readiness.py` from `tools/reliability` with their documented path arguments.
- Paired medians for a 6,000-row forecast were 47.87 ms on main and 20.14 ms on trial. For 100 local task selections among 20,150 documents, medians were 87.51 ms and 0.022 ms. These isolated measurements exclude transport and rendering.
- In seven alternating browser pairs, cold balance medians in ms for main/trial were 179/215 at 240px, 167/180 at 390px and 184/183 at 1200px. A second series of eleven pairs gave 169/173, 169/158 and 194/189. No consistent whole-screen speedup was established. These timings preceded the final reminder extraction.

- Last normal Chromium comparison on the reminder change matched the header and settings observations in all six combinations of locale and width. Four of 18 images differed by 2 to 57 pixels. A control run of main against itself also produced four differences, up to 132 pixels. No threshold, crop or baseline change was used to suppress these results. Two runs with software rasterization and sRGB matched all 18 images exactly. Use `--software-raster` to repeat the diagnostic. Default-renderer pixel parity remains open.

### Checkpoint commits

- [Transaction categories and debt validation](https://github.com/shuey0504134506-web/family-finance/commit/99c4855639be5bbf53add12e51b7e3b4936ae34a)
- [Category store, edit plan and paired browser tests](https://github.com/shuey0504134506-web/family-finance/commit/172b43cd6671a7e854c157152e3a218fb5e4dadc)
- [Phone pairing](https://github.com/shuey0504134506-web/family-finance/commit/a66b48251d048cb238b74bf268a942395b57816b)
- [Runtime dependency report and list cleanup](https://github.com/shuey0504134506-web/family-finance/commit/f34b156ca249bd0aa0b16cd12d1c13fdfa0ca7ee)
- [Reminder scheduling and inbox filtering](https://github.com/shuey0504134506-web/family-finance/commit/1abe9833158ba4d702f17636fef4d45b4d9a082c)

## 22 December 2026 - integration checkpoint, not release sign-off

Trial started at `4cc43fe1f081f95f0d46688fc3107c784e8929a2`. The code checkpoint
[`fadd256`](https://github.com/shuey0504134506-web/family-finance/commit/fadd2565cc425076aa3f8644144c02efb01bbcb3)
integrates main `38b7d3b25267915bf7d581f5d1aeb9065c29d1b0` (26 main-only commits at fetch).
The subsequent mobile month CSS change from `5a509d47323a78d373e50eedafca01e5889d1ae5`
touches only `src/styles/choices.css`. Its preimage was identical on both sides.
Previous entries below are historical and may describe earlier behavior.

| Path through the application | Integrated and checked | Still open |
| --- | --- | --- |
| Web routes and desktop DesktopRoutes -> /:scope/categories, FirstRun -> SetupCategories, transaction form | Shared newCategory record shape, scoped reader, active/inactive labels, transaction-backed manager create, rename and merge, categoryMergeHistory split. New synthetic split test passes on both sides including later, deleted and edited transactions and restored limits. | Concurrent creation after discovery, offline conflict recovery and full gestures on installed clients. Form creation retains the queue, manager creation retains the transactional preconditions. |
| /:scope/future and ?checks=1, StandingOrdersHost -> ChequeHost and ScheduleHost | Forecast calculations and dates, useCheques, saveChequeEntry, settlement and mode settings, two-write import limit of 200 rows per batch, repayment validation and lazy XLSX import. Synthetic workbook and split tests. | Full pending/returned cheque lifecycle, schedule posting after suspension and reconnection on real devices. |
| Settings and admin Directory -> SectionPages | Shared filter and panel clearing, backup notification deep link, direct Back behavior, language coverage. | Screen-by-screen signed-in navigation, mobile month layout and language review. |
| FirstRun -> AiEngines, PhoneSettings -> phoneTicket -> functions/phone | Current onboarding steps, dirty draft, partial provider saves, account-scoped ticket and code reconciliation, menu and scoped reads inherited from main. Simulated server and pilot tests. | Actual call audio, provider availability and native microphone. No live calls or keys used. |
| AdminScreen -> NoticeForm -> structured-notice-delivery -> Notifications | Trial preview, scoped broadcast confirmation and survey handling retained. Main poll access checks and recipient binding. | Compare all labels, links, limits and interactions to main. Trial confirmation and audience safeguards remain a known difference. No deliveries made. |
| Auth, shared-device logout, Firestore and storage | Server removal, pending-write deadline and explicit discard confirmation, account-change rejection, main Firestore rules. Emulator verified revocation, reassignment and deletion retry for two accounts and businesses. | Clean-device recovery, legacy encrypted backups, real network loss and exactly-once replay. Verify Desktop localDb, firebaseCloud, IPC and Android native entry points end to end. |
| Other project code | Main-only features were reconciled with the existing trial. This includes unmodified main components. | Remaining source audit and refactoring across forms, shell, server, platform adapters, helpers and tools. A merge or a green suite is not evidence of a full rewrite. |

### Evidence and limits

- Main app 602 tests plus one new split regression = 603. Trial 769 app tests and 74 desktop simulation tests.
- Node server and pilot suites 174 passed. The one emulator-only test passed separately with the project rules on port 8181.
- Earlier integration build passed 75 Firestore emulator tests. No final rerun result recorded after service extraction.
- Earlier offline Chromium comparison checked entry text, direction and page width for Hebrew and English on web and phone renderer at 240px and desktop renderer at 1280px. This did not exercise native Android or Windows, signed-in screens or the later CSS revision.
- Local execution disconnected during final verification. Re-run typecheck, lint, all suites, renderer builds and device flows on the latest tree before sign-off. No deployment or production data access.
- Security-sensitive changes from main include deletion blocking and current authorization on phone and poll actions. Trial merge-history reads check the current UID before and after retrieval. No production permission changes.

## Phone entry and related screens

Pinned main: `d5d4a2d57596c5845b2f1c883c567e510c58a943`.
Pinned experiment: `1a8fffca46131ae212010509d76808feab4de6e9`.

| Feature / entry point | Main at pin | Experiment at pin | Evidence and next acceptance |
| --- | --- | --- | --- |
| Settings: Record actions by phone | Visible for online accounts | Visibility depends on the configured engine list | Open difference. Prior isolated browser comparison observed the row on main only. Compare online/offline test profiles in both languages and on narrow screens. |
| Dedicated phone page | Route exists; offers setup to online accounts | Same route; setup guarded by configured engine | Open difference. Source comparison only. Verify direct navigation, appropriate status copy and sign-out with synthetic state; no calls. |
| Record actions via AI: phone tab | Tab renders the setup component | Tab renders setup or engine guidance | Open difference. Source comparison only. Verify switching back to app entry retains the draft and respects existing busy/approval behavior. |
| Linked lines and business controls | Per-line business controls and guidance present | Not equivalent | Main-only change. Verify the UI using mock linked lines, explicit opt-out and distinct business spaces. Do not use actual linked numbers or activate any line. |
| Completing a phone draft from notifications | Scoped business label and category filtering present | Does not have the equivalent business-aware UI | Main-only change. Verify fictitious household and two-business drafts have the correct labels and available categories, and save once to the intended space. |

Sources: `src/routes.tsx`, `src/features/settings/SettingsScreen.tsx`,
`src/features/transactions/AiActionEntry.tsx`,
`src/features/transactions/PhoneExpense.tsx`, and `functions/phone`.
The presence of a UI entry does not establish server authorization or support
on an installed client. Apply ordinary account-isolation and consent criteria
before any future reconciliation. This pass does not change behavior or approve
any merge or release.

## Main changes queued for separate reconciliation

Pinned main `3d219bdd8c99de96b14606eb0f321f2f3283f02a` compared with
experiment `5fa27ae09df3dd7e9249774fd4fcae358469c08e`. This does not replace
the earlier phone pins. Six main commits landed since the previous main pin;
record these as additions or changes to the reference, not trial regressions.

| Feature | Main and experiment comparison | Acceptance still needed |
| --- | --- | --- |
| Category management by space | Main adds a dedicated route in shared web and Windows routing; trial has the existing controls and shared scoped list/validation foundations, not the new route. | Exercise a synthetic household and two businesses, both income and expenses. Preserve access and history across rename and merge. |
| Category reference changes | Main adds a service and tests spanning transactions, orders, settled debts and budgets. Trial contains separate category rules for the transaction editor, not the main migration service. | Compare cents, budgets, scope and identifiers, and verify interrupted operations leave data intact. Do not apply migrations to real records. |
| First-run onboarding | Both have a first-run component; main displays it as a modal over the rendered app. Main exposes phone setup for an online account where trial can show a prerequisite message. | Compare first launch, keyboard focus, step navigation and skip/resume in isolated accounts. Mock pairing only. |
| Wide header and month controls | Main changes header and sidebar presentation; both have month navigation and a return-to-current control in source. | Check search, previous/next month and return-to-current in Hebrew and English across web and Windows; verify reachability at supported widths. |
| Additional AI and phone behavior | Main also changes AI settings and chat behavior and adds phone readback for shopping and tasks. Source differs from trial. | Do not assume feature or policy parity from similar screens. Compare with local test doubles only; keep key storage and live telephony out of this pass. |

At the main pin, the category service and menu-row suites passed 9 focused
local tests. That is reference evidence only, not trial parity or a published
release. No runtime was changed in this ledger update.

### Follow-up reference: category creation, action method and monthly savings

Pinned main `8bf13d64c41d7c3dd632a0e2bced552a1ec984fd` and trial
`2e7b308777584e8ebf559394f05d27119262fa6a`. The source changes below landed
after the comparison above. Treat them as work to reconcile, not regressions.

| Feature | Difference at these pins | Acceptance still needed |
| --- | --- | --- |
| Create a category from the active space | Main adds creation for incomes, expenses and debts from its new manager and uses shared selection styling. The existing trial transaction category controls are not equivalent to that screen. | Create one of each in a synthetic business, verify the household stays unchanged, and verify keyboard focus and scrolling in the category dialog at 240 px. |
| Switch between in-app and phone entry | Both have a method switch. Main uses a separate selector above the form with instructions for the chosen method; trial uses inline controls. | With both methods enabled in mock state, compare placement, accessible selected state, relevant instructions and draft preservation. |
| Budget and monthly savings | Main adds a monthly savings indicator and revises budget navigation; the trial has no equivalent savings component. | Use synthetic signed amounts across two months and two spaces. Confirm displayed totals and navigation use the selected context. |
| Business permissions for linked lines | Main #78 now requires explicit permission per line. This supersedes the earlier main default, not evidence of a live rollout. | Keep per-line access and private financial readbacks in separate acceptance checks. Use simulated state only; do not enable or call a real line. |

On main at this pin, the reference suites for shared selectors, entry method,
monthly savings and category management passed 17 local tests. This does not
establish trial parity or Android/Windows installation behavior.

### Monthly savings progress: trial reconciliation

Reconciled the progress display in the trial against main
`8bf13d64c41d7c3dd632a0e2bced552a1ec984fd`. The same monthly goal documents,
period overrides and per-business transfer policy are used; no migration or
write change. A household with an active goal waits for included-business
data; a separate business view shows only that business's balance.

`BudgetScreen.savings.test.tsx` renders the actual screen with synthetic
feeds. It passed on pinned main, found four differences on the unmodified
trial, and passed after the targeted port. December shows 50% (₪250 against
₪500) and November shows 30% (₪300 against the ₪1,000 override), without
counting the excluded business. The suite checks loading and read failure
instead of showing a partial amount, business scope, and no extra household
subscription without a goal. This covers month and scope at the screen
boundary, not the onboarding writes, end-to-end subscriptions, actual
keyboard/viewport rendering or installed Android/Windows. The new main
budget layout and category-management link remain separate parity items.

### First-run overlay: trial reconciliation

Aligned the first-run shell with main `8bf13d64c41d7c3dd632a0e2bced552a1ec984fd`:
the app stays mounted behind a native dialog, the step heading receives
focus, and Escape does not implicitly dismiss the first-run workflow.
Completion keeps the existing account-scoped document and write path.

The loopback-only synthetic help fixture checks both languages at 240, 390,
and 1200 px using `tools/reliability/first_run_parity.py`. The old trial
failed the modal check. Pinned main and the reconciled trial passed
background presence, step focus, Escape, Back, Skip All, and completion
written only after explicit confirmation. This does not reconcile the
business-exclusion controls or newer in-setup phone pairing, and does not
verify the signed-out registration screen, device keyboard or installed apps.

### First-run business setup: selective reconciliation

Reconciled the option to leave a new business's net out of household summaries
with pinned main `8bf13d64c41d7c3dd632a0e2bced552a1ec984fd`. When selected,
the existing business-creation batch saves the already-supported exclusion flag
alongside the default categories. The unchecked and other existing creation
paths retain their behavior. No migration or Firestore rule change.

The main and revised trial loopback fixtures passed at 240/390/1200 px in
Hebrew and English: skip discards the draft, an explicitly separated business
stores the flag, another business defaults to inclusion, and the existing
business stays unchanged. The old trial lacked the option. This checks the
settings write, not actual summaries after synchronization or installed-app
behavior. First-run phone setup remains a separate item.

### Provider settings: partial saves in the trial

In main `8bf13d64c41d7c3dd632a0e2bced552a1ec984fd`, a failed Cloudflare
account check no longer blocks app settings for other providers. The trial
now saves the non-Cloudflare patch then, if needed, just Cloudflare using
the returned revision. A failure leaves only the unsaved draft, reports
partial completion separately from an error, and never sends a second
batch after switching accounts. The form's in-memory draft is keyed by
account. The same existing encrypted-vault or temporary mode still applies,
and no provider, call contract, phone permission or backend changed.

Local tests use a fake save function to verify that success survives a later
Cloudflare failure, the old Cloudflare value stays intact, and the retry uses
the new revision without resending the successful provider. They also cover a
failed initial save and an account switch between batches. This does not
reconcile main's manual/multiple Cloudflare account selection, validation
messages or other new provider-settings UI; no real provider was contacted.

## December 20 overnight checkpoint

Reference main: `8bf13d64c41d7c3dd632a0e2bced552a1ec984fd`.
Checked-in trial: `03ee527af045b3bf36f6e77fb9099718057d2cae`.
New evidence updates the older rows above without implying live, installed, or
complete parity. All checks used synthetic data. No release was made.

| Area | Verified in trial | Still open |
| --- | --- | --- |
| App / phone action selector | Contextual instructions and keyboard/touch selection, Hebrew and English, 240/390/1200 px. | Actual capture, phone pairing entitlement, and installed-device routing. |
| Linked-line setup | Mock checks for local code expiry/cancellation, read errors, and bounded retries. | Main's online-account access, direct signup linking, per-line business opt-in, and scoped correction. No live numbers tested. |
| Cloudflare | Server contract plus settings picker/manual ID; mocked provider check, retry revision, and temporary key/account binding. | Real provider acceptance/inference, unrelated provider UI differences. |
| Debt category settings | Legacy and scoped export/preview/restore, then isolated hide/re-add preserving other spaces. | Full category-manager route, create/merge and debt rename. Cloud configuration edits require connectivity, as on main. |
| Transaction category rename | Actual form uses scope-specific history and standing-order labels, preserving IDs, dates and amounts across years. | Category manager and merge, concurrent new references after discovery, installed-client acceptance. |
| Transfers | Mocked account switch and dropped commit reply; reload offers only uncommitted rows. | Installed-client and actual synchronization acceptance. |
| Backup and native recovery | Earlier browser cache/version checks and synthetic restore behavior, plus the debt settings round trip above. | Clean-profile Android/Windows encrypted restore, receipt files, offline restart/update. |

The 06:05 checkpoint had 702 app checks. The last server check had 132 tests
at the 03:05 source. These are different checkpoints; do not represent them as
one current full-system test run.

### Unused-code maintenance

Main still invokes `sumAgorot` from its summary module. Trial summaries
already accumulate their totals via `addAgorot`, and the only trial caller
of `sumAgorot` was its own test. The old wrapper was removed only in trial;
its arithmetic checks now cover the active helper, including overflow.
Test-specific language, lock and Windows authentication helpers still
support active regression tests and were left in place. No rule, config,
native entry point or money calculation caller changed.

## New main baseline: structured admin notices

Main moved to `01970bd0b918104e080cbcdad257b0b11bf5e686` (PR #79).
Reference comparison against trial `ff0eb5f0a27f8ff16f96469fcbd69743f79bc1a8`.
This was a separate main change; the trial has not been merged or deployed.
The trial retains its existing text/file notice flow, shows links and polls to
eligible recipients, and reads aggregate poll results for verified admins.
The following rows must be
reconciled before declaring parity with current main:

| Feature | Reference evidence | Acceptance needed in trial |
| --- | --- | --- |
| Admin editor, preview and template | Trial has the released AI instruction file and a local JSON preview. The shared validator covers the released plain/structured shape and supplies reader validators. Preview links and poll controls are inert. | Single-recipient form supports explicit JSON import and Send, with retry using the same immutable attempt. The same individual draft supports manual links and polls. The bounded selected-group form is wired with explicit confirmation and written/skipped counts. The bounded broadcast form prepares and explicitly confirms the audience with the server. Add larger structured audiences with truthful outcomes. Verify installed and full admin flows. |
| Notice buttons and destinations | Main has a shared menu of destinations and an HTTPS validator. Trial parses recipient actions and uses a scoped allowlist in the existing popup/list. | Compare admin send and preview with recipient rendering; complete installed Android/Windows routing. |
| Voting and results | Main's two mock tests cover one vote per approved recipient. Trial verifies current session and the displayed account before the voting transaction. Recipient controls restore a saved answer and display the server's original answer on a retry. | Extend group and broadcast orchestration past the atomic pilot limit and verify full admin-to-recipient behavior, partial delivery and installed retry. No live trial surveys have been sent. |
| Browser and installed clients | The actual link component passed isolated Chromium checks in Hebrew/English at 240/390/1200 px, with active-space and default-space routing and keyboard activation. | Full popup/list interactions including read state, old-client compatibility and installed-device external handoff; no real message or poll delivery. |

The recipient link slice changes rendering only. Synthetic approval snapshots confirm
legacy plain text and attachments remain visible and a malformed action does
not suppress the message. The trial voting callable rechecks the signed-in
session using the supported Auth SDK revocation check before opening the
transaction. The storage contract and approved-recipient restriction are
unchanged; retry returns the first choice rather than changing totals. UI
state is scoped to the account and individual poll. Both existing notification
surfaces use the same controls; choices are disabled while a request is pending.
A failed submit can be retried without changing the original vote. Legacy notice
text stays readable when a structured field is invalid. No authoring, delivery,
rules or production changes, and no live Auth or Firestore tests.

The admin results panel remains collapsed until opened; the server checks the
existing fresh administrator policy before reading the newest 50 surveys. The
server projects only aggregate counts and display metadata; voter and recipient
identifiers are not part of the response. Isolated browser fixtures cover load,
retry, zero votes, empty lists, and account-switch isolation at 240/390/1200 px in
Hebrew and English. The next authoring slice must preserve group, broadcast and
individual sends and the reusable JSON prompt contract. The downloadable
instruction source matches current main byte for byte. Preview-only checks
preserve the existing send form; editing invalid JSON clears the preview while
text, links and polls already delivered continue to be read independently. The
preview cannot open a destination or submit a poll, and no sending endpoint was
changed in that preview-only slice.

The next trial slice adds an intentional structured path to the existing callable
for one recipient after the existing fresh administrator check. It validates via
the same parser. The recipient notice and history, optional attachment and poll
and a server-only operation receipt are saved in one transaction. A caller must
bind the visible administrator account and reuse a unique operation ID only
for retrying that same send. A retry does not replace the latest notice or
reset poll counts; a reused ID bound to a different recipient is rejected.
The six added mocked server tests cover these outcomes, an interrupted commit,
and validation/recipient lookup before storage. Requests without structured
content still take the existing legacy path. No UI sends, live notices, Rules
changes, deploys or full admin flow checks. Future scope: group/broadcast with
honest partial delivery, UI operation ID lifecycle and native acceptance;
review deletion/retention of delivery receipts before release.

The individual notice form now imports a validated JSON draft only when the
administrator explicitly copies the preview; editing and applying remain separate
from sending. Text-only JSON can still use the legacy transport, and the
group/broadcast and removal routes are unmodified. A synthetic timeout leaves the
structured draft locked so an explicit retry reuses its exact payload and ID.
The account is checked immediately before transport and before acknowledging a
response; switching accounts during attachment preparation cancels the operation.
No live deliveries were made. Retry protection is scoped to the mounted form
(and the operation ID), not persisted across closing or reloading the screen.

Manual edits to buttons and poll fields use the same draft and the same parser
and limits as imported JSON. Adding or removing draft fields never sends a
notice. An incomplete structured draft stops Send instead of silently falling
back to a plain notice; explicitly removing all extras returns to the existing
plain path. A valid preview is inert. Plain broadcast remains on its existing path.

Trial server supports one atomic selected-group operation for up to 250
distinct explicit accounts. Directory lookups are bounded. Missing and disabled
accounts and administrators are skipped, and the response separates the
requested, written, and skipped counts rather than claiming that all selected
accounts received a notice. No eligible accounts or a failed transaction
leaves no poll, attachment or operation receipt. A successful repeat returns
the saved count even if recipient eligibility has since changed; an ID cannot be
reused for another audience or sender. The server-only group receipt stores
counts and an audience fingerprint rather than the raw recipient list.
The pilot cap is below the legacy 500-selection cap: audiences above the atomic limit
still need a validated strategy that cannot silently truncate a send.

The selected-group form freezes the unique audience when it opens. Changing
filters cannot alter that draft or an in-flight retry. A separate confirmation
explicitly states the original count; entering the confirmation is not sending.
The completed notice shows records written out of that count and the number
skipped. A group with no eligible recipients opens the draft for editing, not
retrying a presumed delivery. Above 250 accounts, the editor explicitly offers
only legacy text/attachment; selections above 500 are blocked so the legacy
500 limit cannot silently truncate an intended group. Count labels deliberately
do not claim that recipients opened or saw the message. No live sends, installed-client or full admin-to-recipient checks in these slices.

The trial callable accepts an explicit structured broadcast mode, separate from
the legacy all alias and incompatible with explicit recipients. A read-only
prepare callable returns the counts and a fingerprint for this administrator and
operation; it exposes no account list and creates no notice. A separate Send
recomputes the scope: a changed audience, even with the same count, requires new
confirmation and writes nothing. It reads approved account IDs only, excludes
unavailable accounts and administrators, and refuses the whole broadcast above
250 initial candidates. Within the write transaction it rechecks approval; a
newly unavailable candidate may be skipped but recipients outside the
confirmed scope are never added. The same transaction writes the notice,
file/poll and receipt. A committed retry returns original counts without an
audience scan or new writes. The fingerprint is a snapshot binding, not a
credential and not an expiring token; the fresh administrator check is required
on both calls.

The broadcast form now runs the read-only audience check only for a valid
structured draft. It shows the eligible and initially approved counts and
requires a separate Send confirmation, bound to that operation and signed-in
session. Returning to edit discards the plan. A changed, empty or oversized
audience has a visible stop condition, never a plain-send fallback. If the
result is uncertain, the retry explicitly reuses the submitted draft and scope
rather than checking and sending to a new audience. Existing plain broadcast is
unchanged. No real delivery, live Firestore or release testing here.

### Scoped category reader, Dec 20

The shared trial category model follows the main manager's list and validation
contract for household, legacy first business and additional businesses.
Management includes inactive categories; transaction entry keeps its existing
active-only behavior and uses the same case-insensitive name conflict check.
Debt labels combine the active space's history and scoped additions/hiding;
the edit form still shows the selected historical category even when hidden.
Goods debts cannot be treated as ordinary debt categories.

The three subscriptions (transactions categories, debts and debt preferences)
now share an account-tagged reader that masks the previous account immediately
on UID change and ignores emissions after unsubscribing. Preferences keep only
the same account's last good snapshot on error; errors and loading states are
explicit. Isolated synthetic component callbacks verify account switch, late
old events, scoped overrides, transient errors and recovery. This is a reader
and validator slice, not the new manager route or create/merge/debt write flow.

### Category merge and budget acceptance, Dec 20

Pinned reference main `01970bd0b918104e080cbcdad257b0b11bf5e686`:
the nine existing manager service tests and four additional isolated budget
cases passed. When keeping either category ID, monthly overrides replace
only their original category's regular amount, annual limits stay separate,
and results retain integer minor units in the selected business. Reject
mixed currencies (including a conflict introduced only by a monthly override)
and amounts above the persisted limit; accept the limit itself. These are
reference behaviors, not yet ported merge functionality.

The trial rename test checks that the existing account-scoped form service
leaves regular, explicit zero monthly, and annual budgets byte-for-value
unchanged along with a second account's same-ID transaction. Do not mark
the category manager, debt edits, or merges as complete. The next service
slice should preserve these behaviors without claiming protection against
new records created after the initial discovery.
