# Entries recovery, exact CSV and void journeys

3 December 2026 (Asia/Karachi). [Draft PR #123](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/123) on `codex/entries-recovery-experience`, stacked on [#122](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/122) at `b3e5c32`. This continues the existing frontend worklist. No production merge, release, migration or customer-data mutation was performed.

## Implemented

- Category-filter reads now have their own loading/failure/retry state. Their failure no longer hides available entries or races with the entries error. Retry preserves the search and restores focus without interrupting another focused control.
- Changed searches start on page 1. If an acknowledged change shrinks the result below the current page, the view requests the last valid page. Late responses are ignored after a newer request or unmount. Failed reads retain filters and expose Retry; loading/unavailable counts do not claim zero records or a valid page count.
- CSV uses an exact safe-integer-to-decimal formatter. The maximum supported amount remains `90071992547409.91` instead of floating-point `.90`. Invalid minor units fail before download. The original first ten columns retain their order; **Account ID**, **Account** and **Adjustment Direction** are appended so a balance adjustment's direction is available in the exported record.
- The existing submission guard prevents duplicate export requests before the disabled button paints. Export failure, empty result and pending state have useful feedback. Completion says **CSV download requested**, not file saved or cloud backup completed.
- Desktop and phone rows use the shared receipt presentation for financial direction. Unknown adjustment direction is explicit and has no invented outgoing sign; missing account names say **Account name unavailable**. Classification filters use the shared labels. Long phone amounts have their own readable line; the chevron column no longer causes a small row overflow.
- The void form identifies amount, type/direction, purpose, account, date and operator. Missing legacy fields stay explicit. Reason validation is separate from posting errors; failed posting retains the reason and focuses a persistent alert. Busy submission locks the field, Cancel, Escape and outside dismissal. Receipt → void → Cancel returns to the originating row; confirmed void returns to a stable Entries heading and acknowledges that history is kept.
- Long shared Select options wrap inside their popup and have at least 44px targets. This fixes the observed long-category horizontal overflow without truncating the option's full label. Closed triggers retain compact selected-value truncation.

No posting formula, void service rule, permission, database schema or dependency changed. This is not a claim that frontend permission checks establish authoritative authorization.

## Automated verification

The final full local suite passed **553 tests across 86 files**, including the final layout/select refinements. Twenty new tests cover category recovery, search page reset, shrinking-page recovery, read errors, exact CSV fields, duplicate/pending/empty/error exports, void failure/busy/focus journeys, safe-integer export boundaries and desktop/phone adjustment meaning. The final serialized-CSV assertion and related dialog checks also passed **11 tests across two files**; the broader focused run passed **23 tests across four files**.

Final lint, strict TypeScript, generated tokens, 298-file size ratchet, whitespace check and production build passed. Main JavaScript is **803.88kB raw / 242.18kB gzip**; this is a size measurement, not a performance improvement claim. No dependency was added. The React review checked hook cleanup, latest-request handling, exact formatting, scope captured at export start, submission guards, linked field errors and replacement-dialog focus. Existing host experimental localStorage notices remain in test output.

## Visually verified locally

Actual Entries/void components were served in isolated Vite fixtures with synthetic identity/read/write boundaries, no cloud configuration and the workspace's typography/color context. Ten settled captures cover 360/390/768/1280/1440px in both themes. Final document and mobile-row client/scroll measurements matched. Desktop/tablet/phone presentation follows the existing responsive table/list contract. Matrix captures used reduced-motion emulation, restored afterward; physical OS preferences and screen readers remain unverified.

Additional browser checks covered loading, empty register, category failure/retry, read failure/retry, export failure/retry/pending, long labels, maximum `.91` amount, unknown adjustment direction and void errors/pending/cancel/confirmed acknowledgement. An empty export result and automatic page clamping are automated-tested, not separate browser captures.

- Desktop page 2 contained 25 records beginning with Courier delivery 26. A changed search returned 11 matching records on page 1.
- Category retry left 25 visible phone rows and returned focus to Search entries. Read retry restored the export action without resetting filters.
- At 360×900, the focused void error occupied y=568–632 and the reason remained editable. Cancel from a receipt-to-void replacement returned to the original row; synthetic confirmed void returned to the Entries heading. Busy void kept its dialog open on native Escape.
- Normal void forms were inspected at 360px dark, 768px light and 1280px dark. Tablet/desktop dialog client and scroll widths both measured 448px. The long phone dialog measured 328px for both, retaining the entire exact amount and wrapping its description.
- Long category options previously produced 1,400px of content in a 220px popup. After the Select refinement, the tested listbox's client and scroll widths both measured 210px. Normal option targets measured 44px; the long option expanded vertically. Native Down/Enter selection returned focus to the category control; document width/scroll width both measured 360px.

The export download observer timed out. A subsequent explicit retry displayed **CSV download requested for 52 entries**. No saved-file evidence was obtained; exact serialized CSV text is automated-tested. Neither that acknowledgement nor these fixtures establish authenticated cloud export completeness or spreadsheet-application import behavior.

A fresh full-application local demo at 390px verified the four-entry register, a nonmatching search disabling Export CSV, receipt → void rejection with the reason retained, the complete focused connection error and Cancel returning to the exact expense row. The real service rejected the write; no financial record changed. Document width/scroll width both measured 390px. The final fresh demo returned no captured errors/warnings; fixture error scenarios intentionally logged synthetic failures.

Evidence: [Entries matrix](qa/2026-12-03-entries-recovery/contact-entries.jpg), [state samples](qa/2026-12-03-entries-recovery/contact-states.jpg), [void and integrated journeys](qa/2026-12-03-entries-recovery/contact-void.jpg), [long exact phone amount](qa/2026-12-03-entries-recovery/long-360-dark.jpg), [wrapped category menu](qa/2026-12-03-entries-recovery/category-long-menu-360-dark.jpg), [integrated register](qa/2026-12-03-entries-recovery/app-entries-390-dark.jpg), [integrated useful rejection](qa/2026-12-03-entries-recovery/app-void-error-390-dark.jpg). Full captures, measurements, logs and archived fixture source remain in local `artifacts/entries-recovery-qa/`; served source was moved outside the repository after verification.

## Remaining gates

Latest published-head CI/preview status is recorded in the [PR description](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/123). Preview delivery does not establish hosted rendering or a signed-in journey. Supabase Preview skipped is not database integration validation.

Continue the [overhaul worklist](OVERHAUL_PROGRESS.md): remaining Overview/Cashbook/LedgerMate states; hosted and real-device access; actual cloud exports/void permissions/concurrency; complete scoped read provenance; import safety; AI authorization; encrypted backup/restore rehearsal; measured performance and a concrete release review. Full translation inventory, physical keyboard overlap, zoom and screen-reader checks remain pending. No staging resource or test identity was created by this batch.
