> Historical decisions: the 13 December owner request now includes Inventory, Customers and amounts to collect/pay for a solo shop. See [current direction](SHOP_PRO_PLAN.md). The earlier full-accounting and Inventory-only decisions below are history; do not restore the previous full system automatically.

# Approved business decisions — 5 December 2026

Source: owner discussion and explicit approval in this chat. Do not replace these with older cashbook/AQVORA assumptions.

| ID | Decision | Reason/context |
| --- | --- | --- |
| D01 | Internal Shop Pro for Yaqoob Enterprises | No public SaaS/new-business signup. Owner invites staff. |
| D02 | Individual fast sale/job entry | Latest owner choice supersedes provisional combined daily cash entry. Daily totals are derived reports. |
| D03 | Customers optional for paid work, mandatory for credit | Customer and supplier credit both occur. Partial payments and allocations are required. |
| D04 | Paper, stamp papers, stationery and similar countable goods are stock | Reduce goods on each sale. Daily paper-consumption summary by size/type. |
| D05 | Toner is approximate only | No per-print toner consumption or detailed ink costing. |
| D06 | Stamp papers are purchased stock | Sell blank with margin; agreements/affidavits/typing are separately priced services. |
| D07 | Ticket bookings are agency services | Collect full price; provider supplies travel/terms; retain fee/commission. |
| D08 | Simple job list | Open/Ready/Delivered/Cancelled, optional due date and advances. |
| D09 | Editable negotiated rates | Suggested catalog prices; staff changes/discounts visible in audit history. |
| D10 | Daily checks and monthly owner locks | Owner can reopen with an audit reason. |
| D11 | Basic equipment and loans | Manual depreciation and separated principal/interest; no automatic schedules. |
| D12 | Preserve history + new books | Read-only historical cashbook; verified openings; no guessed conversion of past entries. |
| D13 | Offline drafts | No automatic financial posting on reconnect; review then finalize. |
| D14 | No separately added sales tax currently | Tax calculation disabled; legal registration/treatment is not established by this fact. |
| D15 | Existing stack/design, one shop/location, PKR/Asia-Karachi | No framework rewrite or unnecessary ERP modules. |
| D16 | Controlled production release | Approval of this implementation plan is not approval of unreviewed production SQL, data reassignment, paid resources or deployment. |
| D17 | Current recovery custody: internal D: plus Google Drive sync, with an encrypted key copy and an independently recorded recovery phrase | Owner clarified that D: is inside the computer and is synced to Google Drive, and explicitly wants this destination. This supersedes the earlier USB/offline-copy assumption and “both copies saved” answer. Version 2 is prepared outside sync. On 6 December the owner deferred the manual phrase/setup task and requested completion of all independent work; do not restart that task without a new request. Never call the connected internal disk an offline backup. |
| D18 | Separate Inventory, Customers and Suppliers navigation; consistent professional UI throughout | On 6 December the owner requested separate sidebar access and an overall premium, attractive, professional UI/UX and reliable logic. Use the existing design system, mobile/keyboard support and clear financial feedback. The isolated sample supports owner review; design acceptance and live release remain separate. |
| D19 | Integrate into the original Shop Pro; no separate Business books interface | The owner rejected the standalone-looking preview and the large button collection. Use the real Shop Pro sidebar, header, branding, surfaces and phone navigation for each new page. Preserve historical data behind a clearly labelled history section. The isolated sample must reuse the actual product shell, not a substitute layout. This supersedes the earlier presentation, not the approved accounting controls or safe live-release gates. |

## Audit evidence to preserve

5 December read-only inspection: production commit 411b89e; local application code identical with later release docs; 622 tests/94 files passed. Live 28 public application tables have RLS; three reporting views use invoker security. 1,556 cashbook rows (1,525 active), no balance/movement, transaction/movement or transfer-net mismatches. 1,001 historical rows belong to one shop with no active membership and missing Auth creators; retain and investigate separately. Live schema has 11 migrations and one-chat-per-user/shop uniqueness despite a multi-chat frontend. No full recovery rehearsal. Default previews share production-targeted Supabase browser settings.

Reproduced using synthetic in-memory SQL and inspected live functions: direct OWNER balance updates break reconciliation; provisioning can undo a membership demotion/recreate a deleted membership when the old profile remains active; transfer trigger replaces original business date. Production was not mutated.
