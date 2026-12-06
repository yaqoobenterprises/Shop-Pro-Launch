# Shop Pro overhaul worklist

Updated 3 December 2026 (Asia/Karachi). This is a continuation index, not a new audit. The [2 December audit](../audit/2026-12-02.md) retains the original findings. Completed application work from #113–#129 was released through PR #129 at production `main` **`411b89e`** after the owner's explicit go-live request and copy cleanup. See [release evidence](../RELEASED_2026-12-03.md). This deployment does not close the pending financial/auth/recovery/visual gates below.

## Completed draft batches

These are the historical batch review/evidence links. Their application code is incorporated in the #129 production release; the rows do not mean those changes still await deployment. The exact released head passed 622 tests / 94 files in CI. New rendering/focus and authenticated integration limitations remain open.

| Batch | Review/evidence |
| --- | --- |
| Foundation precision, offline acknowledgement and scoped/complete reads | Draft #113; [audit](../audit/2026-12-02.md) |
| Quick Expense through durable ledger posting | Draft #114; [progress](../audit/2026-12-02-quick-expense.md) |
| Warm cashbook, responsive Entries and Overview hierarchy | Draft #115; [progress](WARM_CASHBOOK_PROGRESS.md) |
| Cashbook review, Reports and shared labels | Draft #116; [progress](CASHBOOK_REPORT_WORKFLOWS.md) |
| Accounts transfer previews/pending feedback and LedgerMate interface | Draft #117; [progress](ACCOUNTS_LEDGERMATE_PROGRESS.md) |
| Settings, account access and paginated record exports | Draft #118; [progress](SETTINGS_ACCESS_PROGRESS.md) |
| Public entry, loading/recovery, auth focus and inherited Settings QA | Draft #119 at `949f6da`; [QA](PUBLIC_SETTINGS_VISUAL_QA.md) |
| Long-data charts/receipts, exact boundary formatting, paper pagination and modal focus return | Draft [#120](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/120), stacked on #119; [progress/QA](CHART_RECEIPT_PROGRESS.md). Code `499cc4e`: 502 CI tests, static checks/build and Vercel preview passed. |
| Everyday expense entry, retained failure/retry, mounted-view refresh and Cashbook purpose labels | Draft [#121](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/121), stacked on #120; [progress/QA](EXPENSE_ENTRY_PROGRESS.md). Local 511 tests; final expense focus tests, static checks/build and theme/width/state QA passed. Latest published-head CI/preview status is recorded in the PR. |
| Account read recovery, keyboard rename, inactive visibility and legacy pending-name recovery | Draft [#122](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/122), stacked on #121; [progress/QA](ACCOUNT_RECOVERY_PROGRESS.md). Local 533 tests/84 files, static checks/build and scoped theme/width/state QA passed. Latest published-head CI/preview status is recorded in the PR. |
| Entries supporting-read recovery, pagination, exact CSV and void-form focus/error states | Draft [#123](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/123), stacked on #122; [progress/QA](ENTRIES_RECOVERY_PROGRESS.md). Local 553 tests/86 files, static checks/build and scoped theme/width/state QA passed. Latest published-head CI/preview status is recorded in the PR. |
| Overview independent-source recovery, comparison retry/refresh and long-data layout | Draft [#124](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/124), stacked on #123; [progress/QA](OVERVIEW_RECOVERY_PROGRESS.md). Local 562 tests/87 files, static checks/build and scoped theme/width/state QA passed. Latest published-head CI/preview status is recorded in the PR. |
| Cashbook exact review/clarification amounts, retained edits and failed-row routing, pending/error/focus recovery | Draft [#125](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/125), stacked on #124; [progress/QA](CASHBOOK_REVIEW_RECOVERY_PROGRESS.md). Local full 573 tests/88 files, final focused 24/4, static checks/build and scoped theme/width/state QA passed. Final published-head CI/preview status is recorded in the draft PR. |
| Cashbook daily loading/supporting-read recovery and immediate Undo expiry/pending/error/focus | Draft [#126](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/126), stacked on #125; [progress/QA](CASHBOOK_LOADING_UNDO_PROGRESS.md). Full local 593 tests/91 files, final focused 35/7, static checks/build and scoped theme/width/state QA passed. Final published-head checks are recorded in the draft PR. |
| LedgerMate explicit history/response recovery, cancellation and incomplete-output handling | Draft [#127](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/127), stacked on #126; [progress](LEDGERMATE_RECOVERY_PROGRESS.md). Automated checks recorded separately; visual verification blocked and pending. |
| Overview income sources, account distribution, signed movement explanation and visible comparison | Draft [#128](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/128), stacked on #127; [progress](OVERVIEW_BUSINESS_INSIGHTS_PROGRESS.md). Implemented/automated-tested; new visual matrix pending because browser access is blocked. |

Implemented, automated-tested and visually verified are different claims. Each batch's report states its exact evidence and limitations. Existing draft #108 is an alternative older redesign and remains separate from this stack.

## 1. Frontend completion — in progress

- The owner's latest [concise-copy cleanup](CONCISE_WORKSPACE_PROGRESS.md) removes repetitive helper paragraphs, account/report footnotes and the full demo banner. Meaningful short labels, errors, pending feedback and confirmations remain. The owner requested deploying completed application work now; the unresolved verification/backend/recovery items below are retained as follow-up work.

- Owner screenshot/field-outline feedback is implemented in the [Overview density and focus batch](OVERVIEW_DENSITY_FOCUS_PROGRESS.md): unified date/comparison controls, compact single-source distribution, nonzero movement chart/disclosed zero rows and single field-focus indicators. Automated results and visual limitations are recorded separately. The shared focus change reopens scoped focus-appearance checks; it does not invalidate unaffected earlier workflow evidence.

- Owner feedback on 3 December: Overview and other screens need stronger understanding and enjoyment. The first [Overview understanding batch](OVERVIEW_BUSINESS_INSIGHTS_PROGRESS.md) is implemented/automated-tested; its visual review and refinement remain the next design priority under the [financial storytelling brief](OVERVIEW_INSIGHTS_BRIEF.md): meaningful income/expense trends, income sources, expense distribution, account balances and movement explanations with purposeful motion. Existing recovery QA does not mean final design approval.

- Preserve the completed public/auth/Settings matrix and the chart/receipt matrix. Repeat those checks only for changes that affect them.
- LedgerMate history/response recovery is implemented and automated-tested in [its report](LEDGERMATE_RECOVERY_PROGRESS.md); the new responsive/keyboard/action-state visual matrix is blocked by browser access and remains pending. Real provider/history/schema/authorization validation is still required. Cashbook local daily loading/read and Undo timer/pending/error/focus coverage is recorded in [its report](CASHBOOK_LOADING_UNDO_PROGRESS.md); real-session authorization, pending-draft assignment races and financial reconciliation remain staging/backend work. Cashbook clarification/batch review precision, retained metadata and local pending/failure/focus coverage are recorded in [its report](CASHBOOK_REVIEW_RECOVERY_PROGRESS.md); this does not establish durable or lost-acknowledgement-safe posting retries. Overview local source/retry/comparison/long-data coverage is recorded in [its report](OVERVIEW_RECOVERY_PROGRESS.md); hosted reconciliation and real-device/accessibility checks remain pending.
- Entries' local supporting-read, pagination, export/void failure and pending coverage is recorded in [its report](ENTRIES_RECOVERY_PROGRESS.md). Preserve the matrix; actual saved-file delivery, hosted export completeness/void authorization and real-device behavior remain pending. Do not treat a download request acknowledgement as proof of a saved file.
- Accounts' local create/rename/inactive/empty/read-failure matrix is covered in [its report](ACCOUNT_RECOVERY_PROGRESS.md), including a recovered legacy pending record and exact zero/fractional input. Preserve that evidence; real permissions, transfer loss/reconnect, physical devices and full cloud reconciliation remain pending.
- Quick Expense's local browser form/state matrix is complete for the scope in [its report](EXPENSE_ENTRY_PROGRESS.md), including nested date-calendar Escape, opener return, retained work and a short-screen native keyboard action. Preserve that evidence. Hosted/offline/physical-device integration remains pending. Verify shared-modal focus across other remaining programmatic dialogs, including replacement/nested layers.
- Complete remaining theme/breakpoint combinations, meaningful chart selection, browser zoom, keyboard traversal and screen-reader announcements. Physical keyboards/viewport overlap, OS reduced motion, PWA installation and supported desktop behavior remain pending.
- Keep labels concise and financial distinctions explicit. Retain exact amounts, confirmations, reduced motion and one service boundary for financial actions.

## 2. Hosted and real-device journeys — access pending

- The owner chose to connect the existing Shop Pro owner account and supply an isolated test shop. The latest read-only check of all three linked Supabase accounts did not expose Shop Pro project `ienwbrrzsutbispaiymi`; original Vercel team access also remains unresolved from the previous check. No resource was provisioned. Await restored owner access plus the isolated shop/staging URL and real test identity. Do not treat a promised connection as validated access.
- Verify email sign-in/session restoration/sign-out/account switching, real Google redirect/popup, MFA, recovery-token delivery/expiry, cloud reads/writes/exports, offline/reconnect and physical desktop/phone behavior with that isolated shop.
- Trace entry → acknowledgement → account movement → Overview → report → export with exact fractional amounts. Exercise loss before/after commit, reload, two tabs, expired/revoked identity and safe retries. A public demo or skipped Supabase Preview does not satisfy this step.

## 3. Financial/backend correctness — pending

- Continue R03/R09: robust CSV parsing and row/date validation, persistent batch/row identities and retry only unresolved rows; reconcile earlier imported records before retiring legacy code.
- Complete posting-path convergence and idempotency/concurrency/lost-acknowledgement checks. Preserve exact balances and operating/non-operating reconciliation; establish explicit complete/cloud/pending read provenance.
- Account management now requests inactive records without exposing them to ordinary payment pickers, and legacy undefined name patches are repaired during replay. Complete account-inventory pagination, same-timestamp offline operation ordering and identity-change races remain to validate; the current account query retains existing server row limits.
- R02's visible Quick Expense path is repaired in #114, but authenticated end-to-end reconciliation remains pending.

## 4. Authorization and AI — pending

- R04–R06: authoritative active identity/membership, provisioning/demotion/removal, sign-out/activation races, cross-shop and stale-session tests. Verify database/API permissions and MFA boundaries on staging.
- R07–R08: preserve existing conversation history while validating the exact multi-chat migration, server-derived authorization and financial context, bounded requests/cancellation and meaningful real-question evaluations. Do not label browser-supplied context as server-verified.

## 5. Recoverability — pending

- R01: agree on recovery targets; establish encrypted, consistent database-level backups plus scoped auth/storage treatment in approved private storage; monitor actual backup age/failure.
- Rehearse an isolated restore, record time and verify record counts, account movements, balances and reconciliation. Device recovery files and transaction exports are separate and are not complete cloud backups.

## 6. Performance and maintainability — pending

- Measure representative initial load and interactions on modest mobile hardware/network. Reduce the initial auth/legacy-storage import graph and chart costs based on measurements; set bundle budgets.
- Continue extracting responsibilities behind stable contracts and consolidating styles in their owning components. Preserve useful regression coverage and understandable setup/recovery instructions.

## 7. Concrete release review — pending

- The [3 December candidate review](../RELEASE_REVIEW_2026-12-03.md) records the original stack, baseline and missing evidence. The owner subsequently requested deployment of completed application work, which is now [released](../RELEASED_2026-12-03.md). Hosted/restore evidence remains absent; future migrations and consequential production changes still require their own concrete review and approval.

- Resolve CI/runtime alignment and R10's merge-gate weaknesses. Verify the final preview and authenticated isolated-shop outcomes, exact reviewed SQL, backup/restore evidence and before/after financial invariants.
- Present application/database sequencing, migration-history differences, rollback steps and remaining risks. Obtain the owner's explicit approval before any production merge, migration or release. Never blindly push archived migrations or merge the competing redesign.
