# Cash Book and Transactions responsive refinement

Approved scope: the two pages in the owner's phone screenshots, Cash Book and Transactions. The Overview dashboard is outside this change. Base: production commit `552937dbdbf0a6ee3c6499dff72ef33f19b6ad96`. Implementation is isolated on `ui/cashbook-transactions-responsive` for visual review; its Vercel Git deployment is disabled.

## Design and behavior

Transactions uses an aligned description/amount line with a quieter category/time line on phones. Contiguous business dates appear once as group headings, preserving the supplied transaction order and all server pagination. Routine Income/Expense labels are omitted visually on phones; signed amounts, direction icons and accessible receipt labels remain. Capital, withdrawals, adjustments, pending/failed work and voids remain explicit. Long amounts use their own row rather than truncation. Posted time is preferred, with device-entry time used for retained local work.

Search stays prominent, Export becomes a compact secondary action, and phone filters use the existing accessible Sheet component. Selections survive dismissal/reopening; reset and CSV scopes are unchanged. Explicit pagination brings the list into view and focuses it; resetting pagination while searching preserves input focus. Phones and tablets use natural page scrolling. Wide desktop layouts retain aligned columns and a bounded record list. Receipt dismissal returns focus to its original row.

Cash Book retains the daily summary and Income/Expense/Capital controls. Account and Date align side-by-side where they fit and stack below 360px. Category stays visible. The note opens from a small action beside New entry, preserves its value when hidden, and is disabled during a retained/busy posting. Static, wrapping category shortcuts replace the moving duplicate strip; More categories exposes all choices and the selected shortcut remains visible. Post entry stays in normal flow. Height-based field squeezing and sticky submit behavior are removed. Large totals stack into readable summary rows.

Existing brand colors and financial semantics are retained. No service, database, authentication, financial posting, export calculation or automatic refresh behavior was changed. No dependencies, paid resources or production test-data hooks were added.

## Verification

- Local full suite: **804 tests / 116 files passed**. After the final interaction refinements, all **36 tests / 4 affected files** passed, including note retention, capital/category posting, pagination focus, recovery and full-history CSV behavior. Final branch CI remains required before merging.
- TypeScript, strict checks, lint, token and file-size checks passed. Production build and bundle budget passed: **201.0 KiB gzip public JS / 225 KiB**, **36.7 KiB CSS / 45 KiB**. Dependency audit: zero known vulnerabilities.
- Production-built local demo: **32 page/viewport/theme combinations** passed at 320×740, 360×800, 390×844, 430×932, 768×1024, 1024×768, 1440×1000 and 844×390, in light/dark themes with reduced motion. No document horizontal overflow, clipped displayed amounts or phone inner-list scroll was observed.
- A synthetic **668-entry** IndexedDB fixture exercised long descriptions/categories, mixed transaction types, very large amounts, 27-page navigation, receipt focus and a complete **668-row / 14-column CSV**. Phone filtering returned the expected 222 expenses, retained the selection after reopening, and reset to 668 entries.
- Exact posting rejected `1.005` and accepted `12.34` with an optional note. The normal demo was inspected separately. At a shortened 390×500 viewport, the submit action remained reachable above navigation.
- Browser checks recorded zero console/page errors and zero external requests. Fixture data and postings were browser-local. No real shop records were used for writes.

Screenshots in `qa/cashbook-transactions-responsive/` contain synthetic/demo data only. They show the phone views and filter sheet. Physical-device, Safari and screen-reader certification is not claimed by this Chromium pass. Review the rendered candidate before approving merge/deployment.
