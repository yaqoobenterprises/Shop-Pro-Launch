# Cashbook and report workflow pass

2 December 2026 · Stacked on the warm-cashbook frontend batch. Production and business records remain unchanged.

## Changes

- Composer uses a persistent “Amount & details” label and explicit “Review” action. Review uses “Post entry”; original input remains available in a disclosure. One-entry batch retries use singular wording.
- Retained drafts are labeled pending; retrying a draft with a previously chosen posting account keeps that account fixed. Confirmed Undo feedback says “posted”.
- Reports leads with a compact applied-period toolbar, net result, income, expenses and entry count. Detailed filters open in a dialog with Apply/Cancel and explicit focus restoration. Presets use the applied scope, preserving cancelled edits.
- One cash-flow chart retains bars, lines and net-result modes; the redundant result chart is removed. Expense distribution remains alongside it. Category amounts fit phone widths without a wide table.
- Missing report figures, category data and other cash movements show unavailable/loading states instead of misleading zeroes or empty-data claims.
- Shared classification names cover Cashbook review, Entries, Reports and receipts. See [interface wording](INTERFACE_COPY.md). Composer strings are updated in English and Urdu; the entire app's translation inventory is not finished.

No accounting formula, stored classification, posting RPC, export format, permission, database schema or dependency changed. Reports still excludes voided records and keeps non-operating movements separate.

## Validation

The full local suite passed **463 tests across 76 files**. Regression tests cover applied versus cancelled filter edits, presets retaining applied scope, missing dates, unavailable amounts and returning focus after Apply. Existing review, posting, table pagination and report tests remain in the suite.

Production build, TypeScript/strict TypeScript, lint, file-size, generated-token and whitespace checks passed. Browser verification used only the isolated local demo:

- Phone entry: `PRINT .50` → Review entry → Post entry → exact Rs 0.50 activity and Rs 26,000.50 / Rs 22,350.50 daily totals.
- Report filtering at tablet width: expense scope shows two entries and net result Rs −3,650; Apply returns focus to the period control. Reset restores the all-entry report.
- Reports inspected at 1440px light desktop, 768px tablet and 360px dark phone. At 360px the period presets fit their 318px container and the sampled document had no horizontal overflow.
- No captured browser console errors returned during the final report traversal.

Physical-device keyboard overlap, full screen-reader review, every error/offline state and authenticated staging verification remain release gates. The local demo is not proof of cloud posting or recovery. Broader Accounts, LedgerMate, Settings, landing/auth and complete-state visual work remain on the product roadmap.
