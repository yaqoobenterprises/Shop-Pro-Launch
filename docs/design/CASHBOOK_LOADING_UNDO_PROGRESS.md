# Cashbook loading and immediate Undo recovery

3 December 2026 (Asia/Karachi). [Draft PR #126](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/126), branch `codex/cashbook-loading-undo`, stacked on Cashbook review PR #125 at `c86ee8f`. Existing audit/design/QA evidence is preserved. No production merge, migration, release or customer-data mutation was performed.

## Implemented

- Cashbook starts with explicit loading amounts/counts/activity, rather than fabricated zero totals and an empty cashbook. A successful empty read still shows real zero amounts and No entries today. Failure shows unavailable figures/counts and a scoped Retry activity action.
- Daily transactions, summary and pending drafts load concurrently and commit together to the UI. Supporting account/category reads run independently, so their failure cannot hide a valid daily result. Recent suggestion failures retain base categories/accounts with useful feedback. Each source has a scoped retry; successful retries restore heading focus only if their removed control left focus on the body.
- Failed refreshes retain earlier entries for inspection, label them as previously loaded and hide stale totals/counts. Request generations reject late results and invalidate on unmount. A refresh into a new Karachi business day clears the previous day's snapshot before loading. The shared ledger refresh hook coalesces foreground/reconnect/local/realtime signals.
- Immediate Undo expires from one timer per keyed notification. Parent callback changes do not restart it. Hover/focus pauses expiry; a pending request or failure prevents expiry. Auto-expiry never takes focus. Manual dismissal/success can return focus to the entry control, without overriding another focused control or open dialog.
- A synchronous guard blocks duplicate Undo requests; all notification actions lock while pending. The request retains the acknowledged transaction ID/version and existing void service boundary. Once void is acknowledged, follow-up reads refresh separately; a blocked read does not hold a completed Undo pending.
- Uncertain failure stays visible with a focused error and Review entries action. It never automatically retries a financial action or claims the entry is unchanged. A new keyed notification cannot be dismissed by an older pending request. Success says the entry was voided and history retained.
- The notification wraps long names and exact amounts, uses 44px actions and supports reduced motion. QA also found a long suggestion stretching the page and a mobile summary amount clipping inside its card: suggestion chips now have bounded labels with complete accessible names/insertion, and summary values wrap instead of clipping. Financial values are never interpolated through invented amounts.

## Automated checks

- Full local suite: **593 tests / 91 files passed**. Nineteen new tests cover daily loading/empty/failure/supporting reads/late results/day changes, Undo expiry/focus/pending/error/replacement and the parent-to-void service boundary. Final focused checks after the layout corrections: **35 tests / 7 files passed**.
- Lint, strict TypeScript, tokens, file-size check (306 files), build and whitespace checks passed locally; latest exact-head CI/preview results are recorded in [draft PR #126](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/126). Main entry remains 803.88 kB raw / 242.18 kB gzip; this batch does not claim a measured performance improvement. Local logs remain under `artifacts/cashbook-loading-undo-qa/`.
- The request-contract test verifies one call with the acknowledged optimistic-concurrency version, plus successful dismissal while a follow-up summary read remains blocked. These mocks do not validate database authorization, reconciliation, lost acknowledgements or concurrency across sessions.

## Visually verified

The actual Cashbook components ran in an isolated Vite fixture with synthetic service callbacks and no cloud configuration. Ten ready/posted-notification viewport samples covered **360/390/768/1280/1440px in both themes**. Document scroll width equalled client width in every sample; the notification's scroll width also equalled its client width. Its two actions measured 44px high.

Additional captures cover loading, first-read failure, stale refresh, independent account-choice failure/retry, genuine empty activity, Undo pending, uncertain failure, long names/maximum `.91` amounts and a short 390×650 screen. Daily/metadata retries recovered and returned focus to Cashbook. Native keyboard Undo success dismissed the notification and restored `ledger-entry`; native Undo failure focused a visible alert at y442–503 on the short screen. Review entries requested the actual `sales` navigation ID, confirmed separately against the app's Entries navigation configuration.

Long-data correction was rechecked after the final CSS: the document measured 350px client/scroll at a 360px viewport with a 10px scrollbar; each summary value's scroll width equalled its client width, and the full exact `.91` amount was visible. The bounded suggestion still inserted all 161 characters. A fixture callback changed synthetic records only; no real shop posting or voiding was exercised. The ready matrix includes focus on Undo, which intentionally pauses expiry. Read-state captures predate the final chip spacing correction; final ready/long and integrated captures include it.

The actual application demo separately opened Cashbook at 390px in dark mode, read four sample entries with Income 26,000 / Expenses 3,650 / Net result 22,350, and showed no alerts, page overflow or captured warnings/errors. This was a read-only sample journey. Fixture captures used browser reduced-motion emulation and reset it afterward; expected Motion notices are separate from the fresh application log.

Evidence: [responsive/theme matrix](qa/2026-12-03-cashbook-loading-undo/contact-cashbook.jpg), [state matrix](qa/2026-12-03-cashbook-loading-undo/contact-states.jpg), [exact long amounts](qa/2026-12-03-cashbook-loading-undo/undo-long-360-dark.jpg), [short-screen error](qa/2026-12-03-cashbook-loading-undo/undo-short-error-390-dark.jpg), [integrated demo](qa/2026-12-03-cashbook-loading-undo/app-cashbook-390-dark.jpg). Full captures/measurements/logs remain in local artifacts; temporary fixture sources/caches and helpers were archived outside tracked source and stopped.

## Pending

- LedgerMate history/stream/context/action failure coverage is the next frontend batch. Remaining zoom, screen-reader, physical-device/native-keyboard, PWA and desktop checks retain their existing release gates.
- Concurrent client reads committing together do **not** establish a database transaction snapshot or complete cloud inventory. Real-session authorization, lost-ack/reconnect/financial reconciliation, pending-draft assignment races and unattended midnight behavior remain staging/backend validation work.
- Imports, authoritative identity/AI boundaries, encrypted consistent backups plus isolated restore, measured performance and release review remain in [the worklist](OVERHAUL_PROGRESS.md). A skipped Supabase Preview does not validate database integration.
