# Shop Pro — Yaqoob Enterprises implementation plan

Approved by the owner in the 5 December 2026 planning conversation. This is the current business specification. Historical PLAN.md and AQVORA proposals do not supersede it. Read [decisions](SHOP_PRO_DECISIONS.md) and [progress](SHOP_PRO_PROGRESS.md) before continuing work.

## Outcome and boundaries

Build a reliable internal business system for Yaqoob Enterprises using the existing React/Vite/Supabase/Vercel stack and design system. Keep one shop, PKR, Asia/Karachi and one stock location. Invite individual staff; public business signup is out of scope. Routine users operate ordinary sales, purchases and payments; double-entry accounting happens underneath.

Activities: black-and-white photocopying, colour printing, scanning, lamination, typing, agreements, affidavits, stamp papers, stationery, ticket bookings and owner-configurable services/items. No payroll, manufacturing, multicurrency, automated legal-document generation or live travel-provider integration.

Individual sale/job entry supersedes the earlier provisional daily-income-summary preference. Generate daily sales totals from records; never re-enter them as additional income.

## Business workflows

- Fast keyboard-friendly sales: search catalog services/items, enter quantity, suggested/editable rate and discount, optionally identify a fully paid customer, then choose payment or credit. Require a customer for unpaid balances. Mixed bills separate stamp-paper goods from document preparation/printing services.
- Support cash/bank/wallet split payments, partial payments, invoices, receipts, customer history, agreed due dates, aging and statements. Undated credit is not falsely overdue. Collections allocate to source invoices; unused advances remain liabilities. Payments do not create revenue a second time.
- Simple jobs: Open, Ready, Delivered, Cancelled; optional due date and advances. Only delivered work becomes a sale; apply deposits once on delivery. Immediate completed sales need no separate job workflow.
- Purchases represent received goods or supplied expenses, with immediate/partial/later supplier payment. Separate Pay Supplier from recording the bill. Supplier advances remain assets until applied. No purchase-order or manufacturing workflow.
- Item catalog includes base units, pack conversions, actual purchase costs, suggested selling prices and low-stock thresholds. Separate stamp-paper denominations. Sales automatically reduce stationery/stamp-paper stock.
- Printing paper is reduced by a daily sheets-used summary per size/type. Exclude goods already sold and customer-provided paper; record waste/count differences separately. Toner has a manually updated approximate level/last-replacement date and supplies expense, without per-print consumption.
- Moving weighted-average inventory costing: keep exact carrying values; recognize costs when stock is sold/consumed. Last issue consumes any valuation rounding residue. Block insufficient stock while retaining the draft. Block backdated inventory movements that invalidate subsequent valuation; preserve original document dates separately from posting dates.
- Customer returns restore source issue cost. Supplier returns remove current carrying cost; the difference from supplier credit goes to an explicit purchase-return variance account. No silent negative quantity/value.
- Tickets are agency services: record gross customer charge/collection, provider share, own fee/commission and provider settlement separately. Create the provider obligation once. Own fee/commission is revenue; provider money is not. Handle refunds using confirmed source/provider refundable amounts. No external payment execution.
- Posted financial documents are immutable. Use source-linked credit notes/reversals and retain reasons, actors and timestamps. Support partial returns/refunds without deleting history.
- Basic equipment register: acquisition/carrying value and owner-entered depreciation. Basic loans separate principal from interest. Owner capital/drawings, loans, advances, inventory purchases and transfers do not masquerade as revenue/operating expenses.
- Cash/bank/wallet statements and reconciliation, with manual statement entry or CSV matching. Daily checks compare counted cash to book cash and expose paper usage/pending work. Explain adjustments; do not silently overwrite balances.
- Owner closes months after reconciliation; audited reopening is available. AR/AP carry forward. Reports include P&L, balance sheet, trial balance, cash movements, AR/AP aging, stock quantity/value and service/category performance. Profit is provisional while required daily paper usage is missing; no unsupported exact service-job margins.
- Tax calculations start disabled, matching current billing. Do not invent tax rates or assert tax compliance/absence of legal obligations.

## Financial and authorization contracts

Use finance-prefixed models separate from legacy tables for settings/periods, accounts, parties, items, documents/lines, payments/allocations, journals/lines, stock movements and jobs. Cashbook and account views derive from those records; no independent direct balance mutation.

Typed commands backed by narrowly scoped Supabase RPCs post sales, purchases, payments, transfers, daily stock use, openings/owner adjustments, reversals and period changes. Each financial command validates current session, active membership, permissions/MFA, dates, period, source references and expected version; accepts a durable operation ID/payload hash; commits documents, balanced journals, stock and allocations atomically; locks resources consistently; and returns a durable receipt. Identical retries return that receipt; changed payloads cannot reuse the key.

Money travels as exact minor-unit strings; use PostgreSQL exact arithmetic and BigInt-safe client computations. Explicitly round postings to paisa. Preserve original business dates and separate device/server timestamps. Do not infer success from an HTTP acknowledgement without a matching receipt.

Active organization membership is the sole role authority. Profiles are identity/display records. Remove synthetic OWNER fallbacks, public signup/provisioning and stale-role restoration. Handle sign-out, refresh, account switching and interrupted activation without resurrecting stale authority.

Reuse OWNER/MANAGER/CASHIER. New staff default CASHIER. Cashiers: sales, jobs, customer collections, ordinary expenses and daily checks. Managers additionally: purchases, supplier settlements, transfers and reports. Owner controls access, openings, stock corrections, reversals, settings and period locks. Staff may negotiate sale rates/discounts; record changes. Apply permissions at database/API read and write boundaries, including cost/report visibility. Require owner MFA for administrative financial actions and MFA for enrolled staff.

Offline work is durable user/shop-scoped drafts only for the new system. Review and finalize after reconnection; drafts never change official balances. Preserve legacy pending work for reconciliation. Reads/exports expose source, as-of, completeness and pending counts; exports require stable complete cloud reads.

Keep responsive/accessibility foundations, dependable screen URLs/history and lazy modules. Repair multi-chat schema drift. AI uses server-authorized/scoped bounded context, deterministic financial calculations and usage limits; confirmed actions use the same financial command boundary.

## Milestones and acceptance gates

1. Secure foundation: decision record, membership/session fixes, protected financial fields, enforced-check configuration, Node 24 alignment and isolated tests.
2. Accounting core: balanced atomic writer, periods, idempotent receipts, permissions, verified openings and reconciliation checks.
3. Everyday trading: fast sales, mixed bills, AR/AP, collections/settlements, returns, stock costing and daily paper usage.
4. Operations: jobs/advances, agency bookings, equipment/loans, daily/monthly checks and reports.
5. Production readiness: recovery rehearsal, complete exports, authorized AI, accessibility, performance and monitoring.
6. Cutover: verified openings, owner acceptance, exact migration review, controlled release and post-release reconciliation.

Use isolated synthetic test data; previews must not inherit production database configuration. Docker was not available on PATH during planning: establish a local Docker Supabase environment or CI-hosted equivalent before claiming real Auth/PostgREST coverage. New paid resources require explicit approval of actual costs.

Daily encrypted consistent backups, 90-day retention in the configured private destination, separate decryption-key custody, backup-age/failure monitoring and an Auth/Storage/configuration recovery manifest are required. Rehearse isolated recovery and reconcile books before claiming the target RPO <=24h / RTO <=4h. Application JSON/CSV exports are not a complete backup.

Preserve the old cashbook read-only in the app. At an owner-selected cutover, verify cash/bank, stock at cost, customer/supplier balances, equipment and loans, then post a balanced opening journal with reviewed opening equity. Do not reconstruct missing history automatically. Separately investigate the 1,001 historic rows with missing Auth creators/no active membership; never automatically assign them to the current business.

Resolve legacy pending work and freeze old financial writers in PostgreSQL before activating the new books; stale clients cannot bypass cutover. Compare catalog and migration history; do not blindly apply missing historical proposals. Production migrations/deployment require a current recoverable backup, exact-head checks, owner acceptance and approval of the concrete release.

## Verification

Preserve existing regressions; add real SQL/integration coverage for mixed goods/services; credit and allocations; advances; weighted averages/conversions/returns/waste; concurrent stock sales; jobs/deposits; agency provider money; exact balanced postings; account/subledger/control-account reconciliation; lost acknowledgements/mutated retries; offline drafts; role removal/demotion, stale sessions/MFA/tenant isolation; period locks; migration/legacy freezes; isolated recovery; keyboard/mobile/print/export behavior; bounded indexed reports and AI reads.

Complete means a representative trading day reconciles from purchases through sales/credit/stock use and cash checks, with preserved history, demonstrated recovery and no unresolved high-severity audit findings. Implemented, locally tested, hosted verified and released are distinct states.
