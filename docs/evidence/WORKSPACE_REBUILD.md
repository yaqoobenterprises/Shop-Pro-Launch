# Workspace rebuild verification

Shop Pro was reviewed in desktop Chrome emulation at 360, 390, 768, 1280, 1440 and 1920 CSS pixels, each in light and dark. The sweep covered 144 workspace renders, with no document-level overflow or browser page errors. Captures use disposable shop records. Device keyboard behavior and touch ergonomics were reviewed in emulation.

| Surface | Evidence |
| --- | --- |
| Shell and Overview | [Desktop light](../evidence/rebuild/overview-1440-light.png). Sums, account balance and inventory obligations use independent sources and date scopes. |
| Cashbook | [Structured entry](../evidence/rebuild/cashbook-1440-light.png). Browser verifies Category, Amount, review, cancel, and the expense shortcut into the same form. |
| Entries | [Desktop dark](../evidence/rebuild/entries-1280-dark.png) and [phone light](../evidence/rebuild/entries-390-light.png). Browser checks visible required cells, amount alignment, filters, export content, 32-row pagination, large mixed-script rows, no matches and receipt focus return. |
| Accounts | [Phone dark](../evidence/rebuild/accounts-390-dark.png). Browser checks active total and exact transfer preview. Unit tests verify account recovery and transfer safeguards. |
| Inventory | [Desktop light](../evidence/rebuild/inventory-1440-light.png). Browser opens item history. The isolated Auth/accounting job posts stock documents, settles and reverses payments, confirms amounts and exercises organization access. |
| Customers and suppliers | [Customers](../evidence/rebuild/customers-1440-light.png) and [Suppliers](../evidence/rebuild/suppliers-1280-dark.png). Browser verifies search and scoped statements for both. |
| Statements and documents | [Phone dark statement](../evidence/rebuild/customer-statement-390-dark.png) and [desktop document](../evidence/rebuild/customer-document-1440-light.png). Browser reconciles total, paid and due. The demo exposes read-only transactions. |
| Receivables and payables | [Receivables](../evidence/rebuild/receivables-1440-light.png) and [Payables](../evidence/rebuild/payables-390-dark.png). Browser distinguishes overdue from open balances and verifies current amounts. |
| Reports | [Desktop dark](../evidence/rebuild/reports-1280-dark.png). Browser opens exact report entries and the export action. Regression tests cover empty, faulty and sparse periods and workbook contents. |
| LedgerMate | [Phone dark](../evidence/rebuild/ledgermate-390-dark.png). Browser checks unavailable and retry states, and tests cover conversation recovery and action confirmation. |
| Settings | [Desktop light](../evidence/rebuild/settings-1440-light.png). Browser checks the tablet section chooser. Existing tests cover permissions and validation. |
| Public access | [Landing](../evidence/rebuild/landing-1440-light.png) and [sign-in](../evidence/rebuild/sign-in-390-dark.png). Browser checks deep-link fallback, access forms and a light default under a dark OS setting. |
| Receipts, overlays and search | Browser checks keyboard search, no results, receipt print CSS, Escape and focus return. Existing Auth and review tests cover validation, pending submissions and recovery. |
| PWA | Local release rehearsal used the earlier v2 worker and the rebuilt v3 worker. The new worker waited while the original tab stayed open. The demo session, IndexedDB entries and the local draft sentinel survived activation and offline reopen of visited views. |
| Staged credit books | [Desktop light](../evidence/rebuild/staged-customer-1440-light.png) and [phone dark](../evidence/rebuild/staged-customer-390-dark.png). Four isolated Playwright scenarios confirmed linked stock, document settlements, reversals and advances against a disposable PostgreSQL fixture. [Staged review branch](https://github.com/yaqoobenterprises/Shop-Pro-Launch/tree/codex/shop-pro-staged-books-review) |

## Performance

Vite initial JavaScript measured 313,207 gzip bytes at the previous main commit. The rebuild measured 313,312 gzip bytes with Inventory enabled before the final CSS search alignment adjustment, under the unchanged 350,000-byte ceiling. Charts and feature views load on demand. Measurements are build asset sizes, rather than field performance observations.

GitHub checks and final merge-candidate results are recorded in [PR #142](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/142).
