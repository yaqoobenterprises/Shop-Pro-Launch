# Everyday expense entry

3 December 2026 (Asia/Karachi). [Draft PR #121](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/121) on `codex/expense-entry-experience`, stacked on [draft #120](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/120) at `27f3055`. This continues the existing overhaul. No production merge, release, migration or customer-data mutation was performed.

## Implemented

- An amount-first **New expense** slip, with a full exact **Money out** preview, visible labels, category/payment routing and optional receipt/notes. Long names wrap in the preview; invalid input does not fabricate a zero amount. Existing exact parsing, formatting and durable posting services remain authoritative.
- A small receipt response on amount focus, short preview entrance and clear button feedback. New motion, including the expense dialog entrance, respects reduced motion. Financial values never animate through invented intermediate amounts.
- Supporting reads have their own loading, empty, failure and retry states. Retry retains entered fields and restores focus when the removed retry control leaves focus on the dialog. Stale responses are ignored after close/shop changes.
- Invalid amount/description errors stay beside their inputs and focus the field. Posting failures retain a visible, focused alert. **Posting not confirmed** reflects an ambiguous response; **Retry posting** reuses the retained draft identity and account. Failed draft creation leaves the editable fields intact.
- While posting, the existing submission guard blocks duplicate requests; Cancel, Escape, outside dismissal and Close cannot hide an unresolved request. Pending device acknowledgement remains distinct from posted confirmation. Cancelling an ordinary form returns focus to its opener.
- Local acknowledgement now asks mounted ledger screens to re-read. `AppContext.refreshData` still updates its legacy version and also emits a payload-free local change signal. The shared refresh hook coalesces signals and serializes reads; Accounts and Cashbook use their existing refresh callbacks. This signal does not assert cloud success.
- Cashbook activity falls back to the original entry purpose when no note exists. Same-category expenses are distinguishable, including in receipt-button accessible names with exact amounts. Existing note precedence is preserved.

## Automated validation

The final full local suite passed **511 tests across 81 files**, including the final posting-error focus refinement; its focused **15 expense tests** also passed. The expense coverage includes exact invalid/valid input, retained draft identity, offline acknowledgement, read retry with retained optional fields, pending dismissal/duplicate guards, failed draft creation, opener focus return and focused posting feedback. Three new integration tests exercise local refresh coalescing, in-flight serialization and cleanup; Cashbook tests cover purpose fallback and receipt identity.

Final lint, strict TypeScript, generated token check, 292-file size ratchet and production build passed after the focus refinement. Main JavaScript is **803.30kB raw / 242.00kB gzip**; this is a size measurement, not a performance improvement claim. No dependency was added. The React review covered hook ownership/cleanup, field semantics, focus, retained work, stable service boundaries and refresh subscription cleanup. Existing host experimental localStorage notices remain in test output.

## Visually verified locally

The actual expense component was served in isolated Vite fixtures with synthetic auth/read/post boundaries and no cloud configuration. Ten samples cover 360/390/768/1280/1440px in both themes. Reviewed screenshots and DOM measurements showed no horizontal overflow. Additional phone fixtures cover loading, missing categories/accounts, supporting-read failure and retry, posting failure/retry, unresolved posting, long unbroken names and the maximum supported `.91` amount.

- At 360×800, failed posting focuses and scrolls its complete reason into view; the final alert occupied y=678–772. Retry then displayed the exact `Rs 0.50` success acknowledgement.
- At 360×500 with optional fields expanded, native keyboard Tab reached the fully visible Post expense control (bottom y=464). Viewport sizing was allowed to settle before inspection; no extra product scroll handler was needed.
- A fresh full-application demo exercised the real form, nested date calendar/Escape, optional details, exact fractional expense, Entries and receipt. The initial amount focuses automatically; ordinary Cancel returns to the Search workspace opener.
- Three separate `Rs 0.25` sample expenses were posted while Overview, Accounts and Cashbook respectively remained mounted. Figures updated without switching pages: period expenses `3,650.00 → 3,650.75`, net `22,350.00 → 22,349.25`, total accounts `188,500.00 → 188,499.25`. Cashbook showed all seven sample entries with distinct purposes. These are demo-store observations, not cloud reconciliation.
- Selected solid-color text/control contrast samples: light minimum **5.56:1**, dark minimum **7.29:1**. Reduced-motion emulation removed dialog/preview/spinner animation and receipt transforms. These are scoped checks, not a full WCAG or physical OS verification.

Evidence: [theme/width matrix](qa/2026-12-03-expense-entry/contact-expense.jpg), [state samples](qa/2026-12-03-expense-entry/contact-states.jpg), [integrated demo form](qa/2026-12-03-expense-entry/app-expense-390-dark.jpg), [integrated Cashbook](qa/2026-12-03-expense-entry/app-cashbook-390-dark.jpg), [short-screen keyboard action](qa/2026-12-03-expense-entry/short-viewport-360-light.jpg). The metadata-failure sample is scrolled to retained optional fields; its alert is above that capture. Full captures, measurements, logs and fixture source archives remain in local `artifacts/expense-entry-qa/`. Served fixtures were moved outside the repository after verification.

Editing AppContext during development produced a Fast Refresh context mismatch in older open tabs. A fresh actual-app tab returned no captured errors/warnings during the final journey. This is separate from hosted runtime evidence.

## Pending

Published-head CI and preview status are recorded in the [PR description](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/121); local QA does not establish hosted rendering. Supabase Preview being skipped is not database integration validation. The [overhaul worklist](OVERHAUL_PROGRESS.md) retains the broader scope: remaining screen/state coverage, physical keyboard/phone behavior, authenticated isolated-shop journeys, real OAuth/MFA/recovery, cloud permissions/offline reconnect, financial concurrency/import safety, AI authorization, encrypted backups/restore rehearsal and measured performance. No staging resource or identity was created by this batch.
