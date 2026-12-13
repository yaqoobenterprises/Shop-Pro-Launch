# Shop Pro: solo shop workflow

## Current direction — 13 December 2026

The owner now requests inventory, customers, accounts receivable, accounts payable and clearer wording for their own solo business. This supersedes the earlier restriction to Inventory only. Keep the current app and its design; expand the daily shop workflow in small, reviewable stages. Do not restore the previous full accounting system wholesale. Staff management, branches and a public SaaS product are outside this request.

**Local implementation:** wording cleanup plus Customers and Suppliers with contact details, explicit opening balances, amount-based credit documents, partial payments, separately shown advances, allocation/unallocation, overdue balances, cancellation history and zero-balance archiving. Payments atomically update the existing payment-account balance and account ledger; they never create another cashbook income/expense entry. The isolated sample uses real pages and SQL with fictional data. These changes are not released to production; deployed schema and live business records were not changed.

### Current implementation boundary

**Stock linkage completed locally, 13 December:** itemized sales deduct Inventory; purchases add it. Stock items and service lines can share a document, totals use exact per-line rounding, partial payments update cash and party balances in the same SQL transaction, and operation retries post once. Cancellation reverses stock; purchases cannot be cancelled if that would make stock negative. The optional amount-only mode remains available for services/legacy credit records. Line snapshots remain visible in statements. The additive migration is `20261213084958_linked_stock_documents.sql`; it has not been applied to production.

The books now support itemized stock/service documents as well as amount-only credit records. Combined sales/profit reporting and overview credit totals remain future work. Cashbook reports explicitly describe their scope and exclude the new documents and settlements. Do not enter a settlement in Cashbook a second time. GitHub delivery uses a feature branch based on the existing cashbook/recovery branch, preserving newer upstream UI work instead of overwriting main.

Opening debt and opening advances do not change cash/bank or create sales/purchases. Cancelling an actual receipt/payment posts a linked reverse account movement dated today. Unapplying a payment leaves cash unchanged and restores available credit. Direct record deletion is unavailable. Owner/manager access, current membership, MFA and a live Auth session are checked on every RPC, including retries. Financial posting requires cloud access; a response lost after submission retains its exact operation identity for explicit retry, with no automatic posting after reload.

Prepared additive migrations, created with the CLI and tested on isolated PGlite fixtures:

- `20261213081647_party_credit_books.sql`: scoped tables, balances, account-ledger linkage and private cash helper.
- `20261213081824_party_credit_commands.sql`: atomic posting, explicit allocations, cancellation and idempotent receipts.
- `20261213081953_party_credit_reads.sql`: scoped account choices, summaries, filters and independently paginated document/payment histories.

These depend on the reviewed baseline and Inventory migration. No live migration was applied. They are not automatically added to any previously approved release bundle. Hosted Supabase advisors, migration-ledger review, backup/restore coverage and staging verification of the actual deployed schema remain rollout checks. Local tests exercise real SQL, the baseline account-ledger table and balance-sync trigger; they do not substitute for hosted or concurrent multi-connection PostgreSQL verification.

### Local verification — 13 December 2026

Story: an owner records a credit document, receives/pays a partial amount, then sees the correct outstanding amount and the existing cash/bank balance without a second sale/expense posting.

| Boundary | Evidence |
| --- | --- |
| Browser | Three Playwright stories passed: original screens/Inventory, customer/supplier partial settlements and mobile advance/cancellation in dark theme. Desktop and mobile screenshots inspected. |
| Client to RPC | Real React pages and party service use the isolated preview RPC adapter; desktop stories observed no external HTTP origins. Actual hosted PostgREST remains unverified. |
| RPC to data | Real migration SQL on PGlite: exact paisa, rollback, allocations, reversals, idempotency, role/tenant/MFA/session boundaries and pagination. Auth identities are synthetic. |
| Data to response | Statement, summary, payment-account effects and separate advances asserted; malformed/foreign responses rejected by the client. |
| Recovery of uncertain saves | Explicit retry retains the same operation through remount/access loss; an already-open tab cannot overwrite another saved operation. No automatic replay on reload. |
| Regression/build | Full suite: 104 files / 709 tests passed before the last client refinements. Final focused credit/service/retry suite: 19 passed (overlaps the full suite). Production build, preview build, lint, strict TypeScript and size/bundle checks passed. |

The mobile browser check exposed ambiguous native-select label text. Explicit label/control IDs repaired it; all three browser stories then passed. No production browser session, live financial write, production schema change or hosted release was performed.

### Suggested daily workflow

| Area | Minimum useful behavior |
| --- | --- |
| Sales | Services and stock items in one sale. Customer optional for fully paid walk-in sales; required for credit. Record total, amount paid, payment account and remaining amount. |
| Purchases | Supplier, stock received, item costs, amount paid, payment account and remaining amount. Keep stock purchases distinct from operating expenses. |
| Inventory | Extend existing items, units, opening stock, low-stock alerts and history. Link movements to sales, purchases, returns, damage and count corrections. Services have no automatic stock deduction without a defined consumption rule. |
| Customers | Name, optional phone, opening balance with explicit direction, sales, receipts, advances and statement. Opening balances do not create new sales. |
| Suppliers | Name, optional phone, opening balance with explicit direction, purchases, payments, advances and statement. Opening balances do not create new purchases. |
| To collect | Accounts receivable: unpaid customer invoices, partial receipts, due dates and overdue amounts. Show customer advances separately. |
| To pay | Accounts payable: unpaid supplier bills, partial payments, due dates and overdue amounts. Show supplier advances separately. |
| Expenses | Rent, electricity, internet and other running costs: date, category, amount and payment account. Owner withdrawals remain separate. |
| Overview | Period sales, expenses and cashbook result; current cash/bank balances, to collect, to pay and low stock. Label each date basis. Show profit only when stock cost and the relevant books reconcile. |

To collect and To pay are views of customer/supplier documents and payment allocations, not separate places to enter the same debt. Keep Customers and Suppliers as main destinations with outstanding/overdue filters; avoid duplicate sidebar screens.

### Wording for the expanded flow

| Meaning | UI label |
| --- | --- |
| Where money is held | Cash & bank; Payment account in forms, including digital wallets |
| Work or goods sold | Sale; Sales for totals/history |
| Receipt against a sale or earlier debt | Customer receipt |
| Goods bought for stock | Purchase |
| Payment against a supplier bill | Supplier payment |
| Business running costs | Expense |
| Customer debt | To collect; Accounts receivable in explanatory text |
| Supplier debt | To pay; Accounts payable in explanatory text |
| Present income-minus-expenses calculation | Net result, with the cashbook formula visible |
| Owner money put in / taken out | Capital added / Owner withdrawal |

Do not rename every existing Income entry to Sale: historical receipts are not verified invoices. Do not call manual stock movements purchases or sales unless the matching document exists.

### Delivery order

1. Complete wording cleanup and verify the existing cashbook and manual Inventory baseline.
2. Add Customers and Suppliers with statements, opening balances, credit documents and payment allocations. Integrate supported payments with the existing payment-account authority; do not start a second cash ledger. Distinguish these flows from legacy income/expense reports.
3. Link goods/services sales and purchases to stock movements; include partial payments, cancellations and returns. Add regression fixtures before changing financial rules or schema.
4. Add the compact overview and reports after document totals, party balances, cash/bank movements and stock movements reconcile.

### Required acceptance examples before enabling new flows

- Sale Rs 1,000, paid Rs 400: sales Rs 1,000, cash/bank receipt Rs 400, to collect Rs 600; stock falls once for goods. Receipt of Rs 600 clears that invoice without another sale or stock deduction.
- Stock purchase Rs 2,000, paid Rs 500: stock received once, cash/bank outflow Rs 500, to pay Rs 1,500. Final payment clears the bill without another purchase or stock receipt.
- Fully paid walk-in service: no customer required; no stock movement unless a consumption rule applies.
- Retry after a lost response: the same document/payment/stock movement posts once. Cancellation creates linked reversals and retains history.
- Customer or supplier advance: show a separate credit and allocate it explicitly; do not disguise it as a negative overdue bill.

Preserve historical records and reconcile opening stock, party balances and cash/bank at an explicit transition date. Do not guess historical credit balances from cashbook free text. Retain audit history, complete exports and recovery. Defer payroll, branches, manufacturing, serial/batch tracking and automatic toner consumption unless requested. Existing recovery/release controls remain separate; this request does not apply production migrations or authorize deployment.

## Earlier release work — historical scope

The following records the earlier Inventory-only direction. Its module restriction is superseded above; its uncompleted operational checks must not be read as completed.

## Current pre-release follow-up — 6 December 2026

The owner requested completion of all pre-release work and has now resumed private recovery-key/credential setup. This supersedes the earlier instruction to defer those prompts. Keep the original app plus manual Inventory scope. The reviewed migration package contains 11 recorded applied migrations plus four pending files: secure internal workspace, standard Inventory, LedgerMate server access and its server snapshot. Exact package hashes and GitHub checks are required; no unfiltered database push. Private backup, production-derived recovery, hosted Auth policy and final release approval remain gates.

Current owner decision, 6 December 2026: undo the expanded accounting system and extra options. Preserve the original sidebar, colours, animations, theme, Overview, Cashbook, Entries, Accounts, Reports, LedgerMate and Settings. Add only Inventory. This supersedes the earlier full-business scope.

Inventory provides item name/SKU/category/unit, opening stock, purchase/sale rates, low-stock threshold, search, stock in/out, physical counts, history and zero-stock archiving/restoration. Owner/managers edit; cashiers read stock and sale rates without purchase costs. Quantity changes are manual and never generate cashbook income, expenses or automatic per-print toner consumption. Stock value is an estimate at current purchase rates, not accounting inventory valuation.

The financial engine, new customer/supplier/job/payment menus, cutover/freeze and new accounting reports were removed from the current source. Prior work remains recoverable from commit 25880c7. Private membership/session safeguards, field labels and deferred backup infrastructure remain; no recovery-key prompts should restart. Original Motion animations are restored exactly; the startup budget now includes this dependency (350,000 gzip bytes).

Verification: application checks plus isolated PostgreSQL/Auth/MFA/tenant/role/session and concurrent-stock tests. Stock writes are atomic, reject negative balances, keep movement history, use exact values and idempotent operations. An unconfirmed operation stays on the same device/account for explicit retry. No automatic retry on reload.

Live production remains unchanged. Use the latest verified preview in PR 131. Earlier preview URLs and full-accounting release bundles are superseded. The sample uses the real original screens with fictional local demo records and an isolated in-memory inventory database. No hosted shop data or credentials are connected.

Release scope is 11 recorded applied migrations plus two new migrations: 20261205073523_secure_internal_workspace.sql and 20261206092159_standard_inventory.sql. The two old unapplied proposals remain excluded. Do not use unfiltered db push. Verified backup/recovery, hosted configuration review and concrete release approval remain pending; the owner deferred manual recovery setup.
