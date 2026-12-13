# Workspace screen matrix

The rebuild starts at production main `ed952bc`. The staged credit books and stock linkage are in [PR #141](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/141). They require their existing release process and migrations. Review those screens on isolated data. The production navigation follows the checked-in visibility flags.

| Surface | Task, source and action | Desktop / phone composition | States to check |
| --- | --- | --- | --- |
| Shell and search | Open a view or find an entry in the current shop. Use the navigation, search, profile, theme and shortcuts. | Labeled sidebar and shared header. Phone dock and More sheet. | Active view, collapse, keyboard search, no matches, unavailable, dialog return focus |
| Overview | Read current account balances and review Cashbook results in the selected period. | Period controls, summary strip, scoped trend, accounts and recent entries. Stack on phones. | Empty day, multi-day, comparison, pending scope, read failures and independent retry |
| Cashbook | Draft a receipt or payment and review current activity. | Entry and activity side by side when they fit, in task order on phones. One structured form with the shared account and posting review. | Review, invalid input, pending, retry, undo, failure and success |
| Entries | Find and review posted and locally visible entries. Open a receipt or export the filtered scope. | Search, on-demand filters and a compact register. Phone rows prioritize description, date, account and amount. | Loading, empty, no matches, category failure, pagination, export pending, permission and void |
| Accounts | Distinguish active balances and review transfers. | Current balance, account register and separate controls. Stack cards on phones. | Empty, inactive, account error, transfer preview, validation and success |
| Customers and suppliers | Find an inventory contact, view posted documents and open payment review. Separate credit books are staged in PR #141. | Parallel directories, statement and transaction dialogs. Phone directory then drill-in. | Loading, unavailable, no matches, permission, saved, pending, retry and reversal |
| Receivables and payables | Read amounts due from the inventory document balance view. Staged party books handle unapplied advances. | Use the current outstanding total and document register. | Due, paid, reversed, advance, pending, unavailable |
| Inventory | Find items, post movements or stock documents, and inspect item history. | Search and stock register, detail and purpose-specific forms. Stack on phones. | Zero, low, inactive, loading, unavailable, pending, permission, insufficient stock and reversal |
| Reports | Review exact Cashbook results by period and export the chosen scope. | Period summary, trend and register. Phone layout preserves date controls and rows. | Empty, incomplete scope, export pending and retry |
| LedgerMate | Ask about the selected shop and period using its scoped connection. | Conversation and history, composer at the bottom. History drawer on phone. | Connection, empty, pending, interrupted response, confirmation and history failure |
| Settings | Update account, shop and local preferences or use recovery controls. | Section navigation and focused forms. Phone navigation within view. | Field validation, pending, permission, save, internal error and recovery |
| Landing and auth | Enter demo, sign in, sign up, recover credentials, complete MFA or unlock. | Product introduction and single-purpose auth forms. | Loading, invalid, submitting, mail outcome, MFA and lock |
| Receipts and overlays | Inspect exact record values and post/void only through existing review. | Bounded dialogs, printable receipts, touch-safe controls and consistent focus. | Pending, posted, voided, errors, Escape, restore focus and print |
| PWA | Reopen a cached workspace and receive updated assets. | Network-first navigation and versioned shell assets. | Offline reopen, waiting worker, update, older tab and storage continuity |

Verification is recorded against the revision tested. Local samples use disposable browser data. Hosted auth, financial writes, and staged book read paths require separate evidence.

[Verification results and screenshots](evidence/WORKSPACE_REBUILD.md).
