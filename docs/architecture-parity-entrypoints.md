# Feature parity ledger

This ledger compares checked-in source, not the live deployment. A row can be
present in both builds but still differ in who can see it, what it does, or what
it stores. Keep main-only changes separate from refactor regressions. Use
fictitious data; record browser, emulator and installed-client evidence
separately.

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
| Category management by space | Main adds a dedicated route in shared web and Windows routing; trial still has existing category controls but not this route. | Exercise a synthetic household and two businesses, both income and expenses. Preserve access and history across rename and merge. |
| Category reference changes | Main adds a service and tests spanning transactions, orders, settled debts and budgets. Trial contains separate category rules for the transaction editor, not the main migration service. | Compare cents, budgets, scope and identifiers, and verify interrupted operations leave data intact. Do not apply migrations to real records. |
| First-run onboarding | Both have a first-run component; main displays it as a modal over the rendered app. Main exposes phone setup for an online account where trial can show a prerequisite message. | Compare first launch, keyboard focus, step navigation and skip/resume in isolated accounts. Mock pairing only. |
| Wide header and month controls | Main changes header and sidebar presentation; both have month navigation and a return-to-current control in source. | Check search, previous/next month and return-to-current in Hebrew and English across web and Windows; verify reachability at supported widths. |
| Additional AI and phone behavior | Main also changes AI settings and chat behavior and adds phone readback for shopping and tasks. Source differs from trial. | Do not assume feature or policy parity from similar screens. Compare with local test doubles only; keep key storage and live telephony out of this pass. |

At the main pin, the category service and menu-row suites passed 9 focused
local tests. That is reference evidence only, not trial parity or a published
release. No runtime was changed in this ledger update.
