# Accounting rebuild

## Product decisions

One authoritative workspace: `C:\Projects\Shop-Pro-Launch`. Work happens on `codex/professional-accounting`, based on the deployed `main` history. Other worktrees are retained pending a verified backup and the owner's explicit removal approval. No new repository or project copy is required.

The business is a Pakistan sole proprietor, using PKR and a 1 July–30 June financial year. Start with accounting and service/shop transactions. Inventory valuation, payroll, multiple currencies, multi-user roles, tax filing and AI automation are outside this release.

## Architecture

- A new React workspace replaces the previous product entry point. Navigation is Overview, Journal, Chart of Accounts, Customers/Suppliers, Reports, Reconcile and Settings. Account and party statements contain their own transaction history; no duplicate Entries page.
- `src/accounting/core` contains deterministic financial rules, integer minor-unit arithmetic, report calculations and control reconciliation. `src/accounting/import` validates source files and produces a reviewable migration.
- `src/accounting/ui` implements a restrained, accessible interface using semantic forms and dense financial tables. It consumes book data and commands, without duplicating accounting rules.
- Supabase Auth verifies the owner. An additive accounting schema stores books, chart, immutable journal headers/lines, parties, documents, allocations, reconciliations, period locks, migration provenance and audit events. Database transactions are the posting authority. RLS and RPC ownership checks enforce access.
- Existing production source records and migrations remain intact. The new book is populated only through an explicit validated migration, with source identifiers retained and repeat imports rejected. Cloud failures never become local successful postings.
- Local development can open a separate empty review book. It cannot impersonate a cloud session or silently submit work to production. Real financial data, backups and credentials never enter public Git, browser assets or fixtures.

## Accounting policy and design basis

Accrual double entry is the target. Posted debits equal credits; money is represented in paisa with validated safe integer bounds, and SQL uses exact integer arithmetic. Corrections create dated reversals. A closed financial period rejects new postings. Account codes are unique within a book; the chosen number ranges are product conventions, not international accounting requirements.

Receivable/payable control postings require the appropriate customer/supplier. The sum of party subledgers must equal the controls. Invoices and bills create obligations; receipts/payments reduce them through explicit allocations. Advances remain traceable and cannot be counted as revenue twice. No missing receivable, payable, stock or opening balance is inferred from free text.

Reports include trial balance, profit and loss, balance sheet, cash flow and owner equity movements, with dates and reporting basis visible. Historical cashbook imports preserve recorded classifications and show unresolved migration assumptions. Software-generated reports are not, by themselves, a claim of complete IFRS compliance or statutory filing suitability.

Research informing these decisions:

- [IFRS for SMEs, 2025 edition, financial statement presentation](https://www.ifrs.org/content/dam/ifrs/supporting-implementation/smes/2025/ifrs-for-smes-standard-markup.pdf): accrual recognition and the financial statements; local applicability and accounting policies require separate assessment.
- [Xero system and control accounts](https://central.xero.com/0/article/Locked-and-system-accounts-in-your-chart-of-accounts-UK): protect system accounts and explain controls through subsidiary records.
- [Xero reconciliation reports](https://central.xero.com/0/article/Bank-Reconciliation-Summary): distinguish book balances, statement balances and outstanding items.
- [Zoho Books chart of accounts](https://www.zoho.com/us/books/help/accountant/chart-of-accounts.html): account categories, account management and import workflows.
- [Sage audit trail](https://ca-kb.sage.com/portal/app/portlets/results/viewsolution.jsp?solutionid=240304191729580): trace original transactions and their double entries.
- [Supabase database security](https://supabase.com/docs/guides/database/secure-data): explicit grants, RLS, ownership and restricted privileged code.

## Delivery order and acceptance criteria

1. **Preserve and understand.** Inventory worktrees, preserve configuration and the original CSV with checksums, inspect deployed migration drift, and record source limitations. Never delete a project folder without approval.
2. **Build the financial foundation.** Executable tests cover exact amounts, balanced journals, immutable history/reversals, unique account codes, account hierarchy, lock dates, idempotency and owner isolation.
3. **Migrate conservatively.** Every source row is either posted exactly once or explicitly retained with its void/error/review status. Preserve raw values and identifiers. Reconcile by account, including transfers and opening movements absent from the cashbook export. Block unresolved classifications rather than silently correcting them.
4. **Complete everyday workflows.** Create/edit/deactivate accounts, record cash receipts/payments/transfers and journals, invoice/bill customers and suppliers, allocate partial payments, inspect complete running-balance ledgers and produce statements. Prevent over-allocation and deletion of used accounts.
5. **Verify release.** Test the real rendered interface at desktop/mobile widths, keyboard/focus behavior, financial and database edge cases, auth boundaries, persistence/reload, export safety, production build, lint and strict types. Measure startup bundle and report responsiveness.
6. **Roll out deliberately.** Verify a backup/restore path and exact migration reconciliation, deploy the tested build, and perform the owner-authorized financial cutover. The owner explicitly authorized the live release and migration on 13 December 2026. Deletion of redundant worktrees still requires separate approval.

## Current evidence

On 13 December 2026, connected read-only inspection confirmed the Shop-Pro-Launch Supabase project, its deployed migration history and the associated GitHub/Vercel projects. The existing source branch differed from the deployed release, so the rebuild branch starts from the current local `main` release while retaining the former branch history. Some deployed accounting objects are projections over legacy sources, not the new posting foundation.

Supabase's security, performance and health checks completed. Leaked-password protection is disabled; review available plan support before enabling it. See [Supabase password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection). This inspection is not a security certification.

Private row counts, balances, source exports and cleanup manifests belong under ignored `backups/`, not in public documentation. Verification results will be recorded after execution; plans are not completion evidence.
