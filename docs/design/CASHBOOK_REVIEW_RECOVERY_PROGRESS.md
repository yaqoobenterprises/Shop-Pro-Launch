# Cashbook review precision and recovery

3 December 2026 (Asia/Karachi). [Draft PR #125](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/125), branch `codex/cashbook-review-recovery`, stacked on Overview PR #124 at `13b750a`. Earlier matrices and draft batches remain intact. No production merge, migration, release or customer-data mutation was performed.

## Implemented

- Review drafts and clarification options use the shared exact minor-unit decimal formatter. The maximum safe amount retains its `.91` fraction through editing and submission. Standard entry's parser source text uses the same exact conversion, so its audit text agrees with the reviewed amount.
- A formatted, wrapping amount preview describes each amount input. The complete currency amount remains readable when the phone input scrolls horizontally. No financial figure counts through invented intermediate values.
- Account/category refreshes retain the current review's amount, note, type, date, classification and account choice. Missing/removed operating categories and inactive/removed accounts block posting. An account arriving after opening requires a visible choice; posting never silently substitutes a hidden default.
- An unresolved batch row retains its submitted review fields and selected account when the parent returns that row for retry. Already successful rows stay outside that retry list. This is in-memory form retention, **not** durable retry identity or proof of idempotent posting after a lost acknowledgement/reload.
- All review fields and dismissal actions lock during posting. A local batch pending state covers the promise immediately, independently of the parent's pending flag. The existing synchronous submission guard blocks duplicate invocation.
- Posting and partial-batch errors retain the form and receive focus after pending ends. Close/Cancel/Post controls have 44px targets; long classification labels/amounts wrap. Review conversion/validation was extracted into `entryReviewDraft.ts` rather than growing the existing large component.
- Programmatic review returns to a connected opener unless another dialog owns focus. Cashbook passes an explicit return ref: its chat composer clears after Review, which disables the original Review button, so cancellation/success returns to the input. Standard entry retains its initiating control.

## Automated verification

- Full local suite: **573 tests / 88 files passed** before the final visible-account-choice guard; the final focused suite then passed **24 tests / 4 files**, including that additional regression. Final published-head full-suite/CI evidence is recorded in [draft PR #125](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/125).
- Lint, strict TypeScript, tokens, size check (302 files), build and whitespace checks passed. The last small account guard received focused tests; final CI repeats full static/build checks. The main bundle remains about 803.88 kB raw / 242.19 kB gzip; no measured performance improvement is claimed.
- New tests cover unchanged maximum amounts and clarification selection, accessible exact previews, retained edits/errors after refreshed metadata, removed/late account choices, missing categories, pending locks, failed-row account routing and programmatic/disabled-opener focus return. Standard entry also checks that the source text and reviewed maximum amount agree.

## Visually verified

The actual review components ran in isolated Vite fixtures with synthetic callbacks and no cloud configuration. Ten ready samples covered **360/390/768/1280/1440px in both themes**. Document and dialog scroll widths equalled their respective client widths in these samples; footer controls measured 44px high.

Additional final captures cover clarification, retained error, batch review, one failed row retaining bank/`700.91`/note, pending batch, no accounts, no categories and long unbroken labels with the exact maximum `.91` preview. A synthetic partial callback recovered to a single-row retry and completed through native Enter; it did not post ledger records. Native Tab/Return at 390×650 reached Post and focused a fully visible error (y486–570). Pending Escape left the busy dialog open with disabled controls. Fixture captures used reduced-motion emulation, reset afterward; no physical OS or screen-reader verification is claimed.

An initial integrated-app check found Cancel returning to the page body because the composer had cleared and disabled its Review button. The explicit return ref fixed it. A fresh actual-app demo then verified `PRINT 300.91` → exact review → Cancel → `ledger-entry`, plus a two-entry fractional review → Escape → the same input, at 390px. No posting was attempted. That final tab recorded no warnings/errors and no horizontal page overflow.

Evidence: [theme/width matrix](qa/2026-12-03-cashbook-review/contact-review.jpg), [state matrix](qa/2026-12-03-cashbook-review/contact-states.jpg), [exact long amount](qa/2026-12-03-cashbook-review/long-360-dark.jpg), [integrated demo review](qa/2026-12-03-cashbook-review/app-review-390-light.jpg). Full captures/logs/measurements remain under local `artifacts/cashbook-review-qa/`. Temporary fixture source/cache and application helpers were archived outside the repository and stopped.

## Remaining

- Cashbook initial summary/read loading and Undo timer/pending/error/duplicate-action behavior still need their own work. This batch does not change Undo or the daily read orchestration.
- LedgerMate history/stream/context/action failure states remain pending, followed by the other gates in [the worklist](OVERHAUL_PROGRESS.md).
- Authenticated posting/reconciliation, batch lost-ack safety, persistent identities across reload, permissions, offline/reconnect and physical-device/native-keyboard behavior remain unverified. A skipped Supabase Preview does not validate database integration.
