# Shop Pro Accounting

A new single-owner accounting application for a Pakistan sole proprietor, using PKR and a July–June financial year. This branch replaces the product entry point with an independent accounting workspace and posting foundation. The previously deployed application remains unchanged until release approval.

| Workspace | What it supports |
| --- | --- |
| Overview | Cash, operating result, receivable/payable controls and bookkeeping checks |
| Journal | Balanced cash receipts/payments/transfers and manual journals; corrections through dated reversals |
| Chart of Accounts | Unique codes, account hierarchy, control accounts, account management and complete running-balance ledgers |
| Contacts | Customer/supplier statements, invoices/bills, receipts/payments, advances and partial settlement |
| Reports | Trial balance, profit and loss, balance sheet, cash flow and changes in owner equity |
| Reconcile | Cash/bank statement comparisons, cleared transactions and protected reconciliation history |
| Settings | Business details, financial period locks, source migration and private backup/recovery |

Money uses validated integer minor units. Supabase transactions enforce balanced immutable postings, owner/session/MFA authorization, idempotent commands and period locks. The browser never treats an unconfirmed cloud request as a successful posting. No sample financial records are shipped. Inventory valuation, payroll, multiple currencies and tax filing are outside this release.

## Run locally

Use Node.js 22 or 24 with npm. CI runs the existing application and accounting jobs on Node 22. Vercel builds on Node 24.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000/). **Open local review** starts an empty, browser-private book in development. It is separate from authenticated cloud books and cannot post to production. To use cloud sign-in, copy `.env.example` to `.env` and configure its public Supabase URL and publishable key. Never put server credentials in Vite variables. The new accounting migrations must be reviewed and applied before cloud books become available.

Migration preserves original rows, source IDs, voids, approved classifications and transfer evidence. Ambiguous source meanings require an explicit policy; retained expense classifications awaiting review are flagged in reports. Private source data and backups belong under ignored `backups/accounting/` and must not be committed or bundled.

## Repository guide

- [Current architecture, decisions, research and acceptance criteria](docs/ACCOUNTING_REBUILD.md)
- [Accounting database contract and release limits](docs/accounting-database.md)
- `src/accounting/`: the active application, accounting rules, import and persistence
- `tests/accounting_*.test.*`: financial, database, security, recovery and interface checks
- Existing legacy sources and migrations remain for history and compatibility during the cutover. They are not the new product entry point.
