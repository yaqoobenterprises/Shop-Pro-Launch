# Shop Pro — implementation report

Jamal, yeh `c1648e9` se new branch `improve/shop-workflows` par incremental changes hain. Production par koi migration, transaction ya data rewrite nahi chalayi. PR merge ya production deploy nahi kiya.

## Live safety findings — 14 December 2026

Supabase integration se project `xarbzazjzcaezcpstiga` verify hua. Evidence: [production snapshot](production-evidence-2026-12-14.json).

- **Accounting cutover applied hai:** `20261213141922_accounting_legacy_cutover.sql` live history mein hai. Ek historical cutover record aur ek organization marker maujood hai.
- Restore-write migration `20261213211836_restore_legacy_ledger_write_access.sql` bhi applied hai. Marked book ka `legacy_reactivated_at` set hai. Current write guard tamam **9 organizations** ko permit karta hai.
- Authenticated Cash Book INSERT aur inventory/material posting RPC EXECUTE grants maujood hain. Actual production posting test **not verified**; business data par test write nahi ki.
- Dono historical AI tables par RLS enabled hai. Public tables ke RLS flags bhi enabled mile. Historical AI, accounting aur Review Queue data preserve hai.
- Dashboard par Free plan mila: scheduled Supabase backups available nahi. **Verified recovery backup not verified.** Is liye production migration ka gate abhi closed hai.
- Repo ke 31 original migration files mein se 29 applied hain. Neeche ke dono skipped proposals waqai live par applied nahi. Applied version/name comparison ki gayi; exact SQL-body equivalence claim nahi kar raha.

## Kya badla

| Area | Result | Main files |
| --- | --- | --- |
| AI retirement | LedgerMate UI, route, API, action/history services, local Ollama scaffold aur setup docs removed. Historical tables/migrations/Urdu files retained. Dedicated AI npm dependency pehle bhi nahi thi. | `src/App.tsx`, `src/components/layout/navigation.ts`, deleted `api/ai-chat.js`, deleted `src/services/ledgerMate*` |
| One transaction | Sale/purchase stock posting se; Cash Book mein Other income, operating expenses, capital aur withdrawal. Stock categories picker se hidden. Shared History mein sales, purchases, cash entries, bills aur payments. | `src/components/chat/CashbookView.tsx`, `src/components/sales/HistoryView.tsx` |
| Corrections | Version check, reversal aur replacement ek DB transaction mein. Original history retained. Corrections today ki date par; consumed stock ki purani purchase ko silently re-cost nahi karta. | `src/components/inventory/InventoryDetail.tsx`, `InventoryDocumentForm.tsx`, third new migration |
| Real profit | Revenue minus recorded weighted-average product cost, service materials, stock loss aur incurred expenses. Purchases/withdrawals/ticket money excluded. Unpaid bills included; payments profit ko dobara change nahi karte. | `src/lib/profitEvents.ts`, `reportAnalytics.ts`, `src/services/periodAnalyticsService.ts`, `ledgerSummaryService.ts`, `ledgerService.ts` |
| Honest historical totals | Purani cash/party sales mein linked COGS missing ho to Profit unavailable aur Historical costs missing dikhata hai. Zero cost invent nahi karta. New Other income explicitly tagged hai aur Sales mein include nahi hota. | `src/components/dashboard/*`, `src/components/reports/*`, first two new migrations |
| Tickets | Ticket price, Service fee, Received; fee revenue, ticket price supplier payable. Supplier settlement expense nahi banta. Ticket reversal payable ko bhi safely cancels karta hai. | `src/components/inventory/TicketBookingForm.tsx`, `src/services/partyService.ts` |
| Udhaar | Customers/Suppliers, name/phone search, due/overdue, statements, archive/restore. Total due payment FIFO allocation aur safe undo se, sale repeat kiye baghair. Archived contacts pickers se hidden. | `src/components/parties/PartiesView.tsx`, `BusinessBillForm.tsx`, `src/services/partyService.ts` |
| Stock/services | Sell price, last buy cost, average cost, minimum stock, low-stock alerts, base/pack conversion, inline item creation, stock use/wastage. Service materials preset se; actual usage optional aur collapsed. | `src/components/inventory/*`, `src/services/inventoryService.ts` |
| Offline | IndexedDB outbox; request/recovery reference atomic save; stable IDs; acknowledgement ke baad removal; reconnect/reopen sync, cross-tab lock, pending count, errors aur retry. Cached catalog se offline forms khulte hain. | `src/services/durableStore.ts`, `postingOutbox.ts`, `src/components/common/PendingEntries.tsx`, `useInventoryPosting.ts` |
| Navigation/search | Home/Sales/Stock/Udhaar/More, Home quick actions, screen URLs aur Back/refresh support; stock sale/purchase URLs; search pages, items, parties, invoices aur entries. | `src/context/AppContext.tsx`, `src/components/layout/*` |
| Shop setup | New shops ke general defaults; optional print/stationery template. Existing category IDs untouched. Inventory demo mein sample products/orders. | `src/parser/shopDefaults.ts`, second migration, `InventoryDemo.tsx` |
| Backup/export | v5 snapshot: all 52 current public tables plus 2 proposed tables = 54. Party/stock/payment/accounting/AI history included; composite keys supported. Native dump includes Auth/private metadata. Daily workflow 02:15 Pakistan time. Settings CSV/JSON includes full shop records. | `scripts/backup_format.ts`, `backup_database.ts`, `restore_sql.ts`, `database_recovery.mjs`, `.github/workflows/daily-backup.yml`, `src/services/settingsExportService.ts` |
| Security/import | CSP and security headers; external bootstrap script compatible with CSP; PWA shell v3 keeps private API data uncached. Register preview validates dates/types/money, stable per-row hash, confirmed vs pending counts. | `vercel.json`, `index.html`, `public/bootstrap.js`, `public/sw.js`, `src/lib/paperRegister.ts`, `PaperRegisterImportModal.tsx` |
| Cleanup/design | Old unused entry components, QuickExpense modal, insight filler, review logic and unused common Card/Badge removed. Refresh remains functional. Flatter panels, 44px controls, short copy, reduced-motion support; decorative landing preview removed. | `src/components/chat/*`, `src/components/accounts/*`, `src/design-system/*` |

## Migrations — approval required

Exact order, **sirf verified backup aur isolated rehearsal ke baad**:

1. `20261214083457_shop_workflows_and_profit.sql`: inventory price/minimum/pack columns; other-income origin columns and copy trigger; party settlement/bill/item/contact RPCs; ticket sidecar table and posting RPC. Existing records reset nahi hote.
2. `20261214085045_shop_profit_reads_and_defaults.sql`: scoped profit/history/export/search-support reads, last-purchase catalog, best seller; general defaults for future provisioning and optional print template. Private party rows public SELECT ke liye expose nahi hote.
3. `20261214090729_shop_safe_inventory_corrections.sql`: stock-specific chronology checks, atomic correction/link history, workspace search; reversal guard affected items par apply hota hai.

Koi DROP/TRUNCATE/rename nahi. Applied migration files modify nahi kiye. **Blanket `supabase db push` mat chalana:** woh neeche ke 2 old unapplied proposals bhi pick kar sakta hai. In teen reviewed files ka exact deployment alag approve karna.

## Manual steps

1. Production se pehle recovery backup aur restore rehearsal verify karo: [restore guide](SHOP_PRO_RESTORE.md). Abhi live backup/restore rehearsal **not verified**.
2. Vercel aur GitHub mein agar maujood hon to `GROQ_API_KEY`, `GROQ_MODEL`, aur accidental `VITE_GROQ_API_KEY` remove/revoke karo. Secret inventory connector se read nahi hui; inki actual presence **not verified**. Supabase/backup secrets keep karo.
3. Vercel mein `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` aur `VITE_ENABLE_INVENTORY=true` verify karo. Migration approval tak production auto-deploy/merge hold rakho. Preview par CSP/Auth/PWA check karo.
4. GitHub backup secrets: existing `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `BACKUP_REPO_TOKEN`, `BACKUP_REPO_NAME`, aur new server-only `SHOP_DATABASE_URL`. Target backup repo private hona chahiye. First successful scheduled run **not verified**; schedule merge ke baad active hoga.
5. New shop/template ke actual item prices, opening stock, minimum stock aur smallest practical units set karo. Template stock quantities zero se start hoti hain; fake opening balances nahi.

## Verification and remaining limits

- TypeScript, strict TypeScript, lint, size/token checks aur production build pass hue. Full-suite aur focused coverage ka final count PR description mein hai. Dependency audit: 0 high/critical, 1 low advisory.
- Worked example 1000 - 350 - 150 - 100 = **400** DB test passes. Ticket/udhaar/withdrawal, duplicate acknowledgement retry, closed-runtime recovery, correction rollback, shop isolation aur restore tests included.
- JSON recovery SQL synthetic PostgreSQL/PGlite par restores, rejects populated targets, checks foreign keys, preserves balances and sequence state. Native `pg_dump`/`pg_restore` production rehearsal **not verified**.
- Docker available nahi tha: isolated Supabase Auth/API CI script **not verified locally**. Existing CI retained.
- Physical device rendering, exact tap counts, deployed Vercel headers/flags, browser Back on real mobile aur abrupt OS/browser eviction **not verified**. Component tests aur IndexedDB restart tests physical-device testing ka substitute nahi.
- Historical COGS reconstruction aur full replay of already-consumed backdated stock **unfinished**. Safe path blocks it; manually invented cost ya history rewrite nahi karta.
- Legacy SQLite/desktop engines **remaining**: Auth/demo/storage/sync/recovery abhi import karte hain; remove karna safe prove nahi hua.
- Report-wide legacy costs missing hon to verified Profit/Excel profit report blocked rehta hai; raw Settings exports available hain.

## Repo vs production migration status

| File | Live status |
| --- | --- |
| `20261016094952_shop_pro_launch_baseline.sql` | Applied — live verified |
| `20261016122204_enforce_mfa_for_enrolled_users.sql` | Applied — live verified |
| `20261017062800_launch_authorization_hardening.sql` | Not applied — live verified |
| `20261020055612_fix_mfa_factor_access_policy.sql` | Applied — live verified |
| `20261020060229_fix_profiles_rls_recursion.sql` | Applied — live verified |
| `20261116195744_ai_accountant_chat_sync.sql` | Applied — live verified |
| `20261116195839_ai_accountant_chat_sync_indexes.sql` | Applied — live verified |
| `20261117054753_ledgermate_multi_conversation_history.sql` | Not applied — live verified |
| `20261128073445_reassert_active_shop_draft_boundaries.sql` | Applied — live verified |
| `20261128073506_cashbook_analytics_read_api.sql` | Applied — live verified |
| `20261128073648_isolate_privileged_rpc_implementations.sql` | Applied — live verified |
| `20261128073704_preserve_policy_access_and_tune_reads.sql` | Applied — live verified |
| `20261128074259_preserve_server_rpc_compatibility.sql` | Applied — live verified |
| `20261210070805_inventory_posting.sql` | Applied — live verified |
| `20261210071150_inventory_document_posting.sql` | Applied — live verified |
| `20261210073920_inventory_reversal_history.sql` | Applied — live verified |
| `20261210073959_inventory_document_reversals.sql` | Applied — live verified |
| `20261213120800_party_credit_books.sql` | Applied — live verified |
| `20261213120900_party_credit_workflows.sql` | Applied — live verified |
| `20261213122900_account_codes.sql` | Applied — live verified |
| `20261213123000_accounting_journal.sql` | Applied — live verified |
| `20261213123100_accounting_reads.sql` | Applied — live verified |
| `20261213123200_accounting_stock_use.sql` | Applied — live verified |
| `20261213123300_accounting_subledgers.sql` | Applied — live verified |
| `20261213141916_accounting_foundation.sql` | Applied — live verified |
| `20261213141919_accounting_api.sql` | Applied — live verified |
| `20261213141922_accounting_legacy_cutover.sql` | Applied — live verified |
| `20261213142911_accounting_source_draft_preservation.sql` | Applied — live verified |
| `20261213145823_accounting_deferred_validation_privileges.sql` | Applied — live verified |
| `20261213211836_restore_legacy_ledger_write_access.sql` | Applied — live verified |
| `20261214044420_inventory_sale_material_usage.sql` | Applied — live verified |
| `20261214083457_shop_workflows_and_profit.sql` | NEW — approval pending |
| `20261214085045_shop_profit_reads_and_defaults.sql` | NEW — approval pending |
| `20261214090729_shop_safe_inventory_corrections.sql` | NEW — approval pending |
