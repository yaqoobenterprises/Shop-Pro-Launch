# Shop Pro: original app plus Inventory

## Current pre-release follow-up — 6 December 2026

The owner requested completion of all pre-release work and has now resumed private recovery-key/credential setup. This supersedes the earlier instruction to defer those prompts. Keep the original app plus manual Inventory scope. The reviewed migration package contains 11 recorded applied migrations plus four pending files: secure internal workspace, standard Inventory, LedgerMate server access and its server snapshot. Exact package hashes and GitHub checks are required; no unfiltered database push. Private backup, production-derived recovery, hosted Auth policy and final release approval remain gates.

Current owner decision, 6 December 2026: undo the expanded accounting system and extra options. Preserve the original sidebar, colours, animations, theme, Overview, Cashbook, Entries, Accounts, Reports, LedgerMate and Settings. Add only Inventory. This supersedes the earlier full-business scope.

Inventory provides item name/SKU/category/unit, opening stock, purchase/sale rates, low-stock threshold, search, stock in/out, physical counts, history and zero-stock archiving/restoration. Owner/managers edit; cashiers read stock and sale rates without purchase costs. Quantity changes are manual and never generate cashbook income, expenses or automatic per-print toner consumption. Stock value is an estimate at current purchase rates, not accounting inventory valuation.

The financial engine, new customer/supplier/job/payment menus, cutover/freeze and new accounting reports were removed from the current source. Prior work remains recoverable from commit 25880c7. Private membership/session safeguards, field labels and deferred backup infrastructure remain; no recovery-key prompts should restart. Original Motion animations are restored exactly; the startup budget now includes this dependency (350,000 gzip bytes).

Verification: application checks plus isolated PostgreSQL/Auth/MFA/tenant/role/session and concurrent-stock tests. Stock writes are atomic, reject negative balances, keep movement history, use exact values and idempotent operations. An unconfirmed operation stays on the same device/account for explicit retry. No automatic retry on reload.

Live production remains unchanged. Use the latest verified preview in PR 131. Earlier preview URLs and full-accounting release bundles are superseded. The sample uses the real original screens with fictional local demo records and an isolated in-memory inventory database. No hosted shop data or credentials are connected.

Release scope is 11 recorded applied migrations plus two new migrations: 20261205073523_secure_internal_workspace.sql and 20261206092159_standard_inventory.sql. The two old unapplied proposals remain excluded. Do not use unfiltered db push. Verified backup/recovery, hosted configuration review and concrete release approval remain pending; the owner deferred manual recovery setup.
