# Account management recovery and keyboard editing

3 December 2026 (Asia/Karachi). [Draft PR #122](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/122) on `codex/accounts-recovery-experience`, stacked on [#121](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/121) at `ab04406`. This is the next documented frontend batch, not a new audit. No production merge, release, migration or customer-data mutation was performed.

## Implemented

- Failed initial reads expose **Retry loading** and an unavailable total rather than a zero claim. Failed refreshes keep previous cards, identify them as potentially stale, and focus the complete error/retry region. Recovery returns focus to the page heading when the removed control leaves focus on the body.
- Account names have a visible inline editor: initial focus/selection, Enter to save, Escape/Cancel to discard, persistent linked errors and retained typed text. Completion/cancel returns to the exact edit control. A small `PaymentAccountCard` presentation component owns these semantics; service writes remain in AccountsView.
- Account action targets are at least 44px. A blocked deactivation stays keyboard reachable and explains the existing zero-balance/last-active-account rule when activated. It does not submit a status change. This is UI guidance, not proof of authoritative server enforcement.
- Create and transfer fields lock during submission. Failed creation keeps its fields and focuses the error. Queued account creation now says **Account pending on this device**, using the existing service acknowledgement. It previously always said Account added.
- Explicit `0`/`0.00` opening balances now follow the service's existing nonnegative opening-balance rule. The shared exact parser has an opt-in `allowZero`; ordinary expense/transfer callers keep their positive-only default. Negative, excess-precision and out-of-range opening amounts are rejected before submission. No stored financial arithmetic or schema was changed.
- The balance heading says **Active account total**. Long names and distribution labels wrap within their panels; long exact amounts use a smaller readable size. Missing legacy names explicitly say **Account name unavailable** and remain editable.
- Programmatic confirmations retain their opener for Cancel/Escape, including inside a parent dialog, and avoid taking focus from a replacement dialog. Account status actions restore focus after their asynchronous request/read finishes.

## Integration defects exposed by local QA

The real demo showed an account disappearing immediately after deactivation. The default account read filtered inactive records before management could display them, making reactivation unreachable. `getPaymentAccounts({ includeInactive: true })` now serves management; existing consumers remain active-only. Concurrent calls reuse the same organization/user/role/connectivity/source-scoped read. Cloud reads retain inactive rows in the cache and sort active rows first. The existing organization filter and authoritative-source requirement remain in place.

Status-only updates also constructed `name: undefined`, which could overwrite a cached name. Newly written patches now contain only provided fields. Replay ignores undefined fields in older patches and can recover a missing name from a retained original CREATE record. It does not invent an unknown name. The earlier demo's malformed pending record reproduced a screen error when first made visible; after the replay repair, that same pending record appeared with its original name and could be reactivated. The missing-name component regression separately covers cases without a recoverable name.

This read change retains the existing server row-limit behavior. Complete account-inventory pagination, concurrent cloud/local identity changes and same-timestamp offline operation ordering remain backend follow-ups. No live query, RLS or migration validation is claimed by these mocked/local tests.

## Tested

Final full local suite: **533 tests across 84 files passed**. New coverage includes 14 account recovery/edit/create cases, five real-service visibility/cache/pending-record cases and three confirmation-focus cases. Existing expense parsing, transfer preview and queued-account operation regressions remain passing. The focused final integration run passed **24 tests across four files** before the complete suite.

Final lint, strict TypeScript, generated tokens, 296-file size ratchet, whitespace check and production build passed. Main JavaScript is **803.64kB raw / 242.11kB gzip**; this is a bundle size measurement, not measured interaction performance. No dependency was added. The React review covered hook cleanup, native fieldset busy semantics, exact parser/service boundaries, retained edits, shared-dialog focus and missing legacy data. Existing host experimental localStorage notices remain in test output.

## Visually verified locally

Actual account components rendered in isolated Vite fixtures with synthetic read/write boundaries, no cloud configuration and the workspace's typography/color context. The final ten-sample matrix covers 360/390/768/1280/1440px in both themes. Document/card/insight client and scroll widths matched in every sample. Final captures show settled opacity 1; fixture captures used emulated reduced motion, restored afterward. This is component layout evidence, not a full authenticated shell matrix.

Additional 360px samples cover loading, empty, initial failure/retry, stale refresh failure, rename failure/retry, create failure with retained `.50`, unresolved submission, long unbroken names and the maximum exact `.91` amount. At failed explicit refresh, the complete focused error region occupied y=12–145 in a 900px viewport. Real keyboard Enter retried a retained name; Escape returned to its edit action. A blocked deactivation explained its reason through native Tab/Enter. Missing-name behavior is automated-tested, not a separate visual sample.

A fresh full-application demo at 390px verified the actual read/update path, legacy pending-name recovery, zero-opening-balance creation, pending acknowledgement, inactive visibility, reactivation and deactivation. The active total stayed **Rs 188,500** with **Rs 125,000**, **Rs 45,000** and **Rs 18,500** in the three funded accounts. The zero-balance QA reserve remained visible as inactive; its original name was retained. Confirmation Cancel and completed status updates returned focus to the correct account action. Document width/scroll width both measured **390px**, and account card widths matched at **348px**. The final fresh tab returned no captured errors/warnings. These are local pending/demo observations, not cloud posting/reconciliation.

Evidence: [theme/width matrix](qa/2026-12-03-account-recovery/contact-accounts.jpg), [state samples](qa/2026-12-03-account-recovery/contact-states.jpg), [integrated inactive record](qa/2026-12-03-account-recovery/app-inactive-390-dark.jpg), [long distribution](qa/2026-12-03-account-recovery/long-insights-360-dark.jpg), [retained rename failure](qa/2026-12-03-account-recovery/rename-error-360-dark.jpg), [zero creation form](qa/2026-12-03-account-recovery/app-create-390-dark.jpg), [pending creation](qa/2026-12-03-account-recovery/app-queued-390-dark.jpg). Full captures, measurements, fixture source and the reproduced failure/final clean logs remain in local `artifacts/accounts-recovery-qa/`. Served fixture source was moved outside the repository after verification.

## Pending and blocked

Latest published-head CI/preview evidence is recorded in the [PR description](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/122). A READY deployment or authenticated HTTP delivery alone does not establish hosted browser rendering. Supabase Preview skipped is not database integration validation.

The [overhaul worklist](OVERHAUL_PROGRESS.md) retains remaining frontend states, physical devices/keyboards, screen-reader/zoom checks, authenticated isolated-shop access, real OAuth/MFA/recovery, cloud permissions/offline concurrency, financial import safety, AI reliability, encrypted backup/restore rehearsal and measured performance. No new staging resource or identity was created.
