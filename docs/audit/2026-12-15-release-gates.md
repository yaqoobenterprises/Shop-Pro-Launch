# Shop Pro release decisions and follow-up

Cloud continuation of PR #175, 15 December 2026. The owner explicitly authorized merge and production deployment using existing services, declined encrypted recovery work here, and deferred Supabase leaked-password protection because it requires a plan upgrade the owner cannot afford. No purchases, paid resources, migrations or business-data changes are part of this release. The application keeps the current Cash Book rules and the retired Inventory navigation; historical tables, RPCs and data remain intact.

## Deferred recovery reconciliation

The public application archive now covers all **52** migrated public tables and composite keys. Its separate REST requests are not a consistent database snapshot. It excludes private operational state, Auth records, Storage object bytes and external configuration. Passing archive tests is not disaster-recovery acceptance.

Inspected existing proposals by immutable revision, without merging them:

| Source | Reusable work | Current incompatibility / evidence gap |
| --- | --- | --- |
| [#134](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/134), inherited by [#136](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/136) at `dd08d2ae80a2173911363d8b3344e0f0f33e7d8f` | Repeatable-read exported snapshot shared by dump, counts and financial checks; Storage download/hash verification; age encryption; separate restored Auth/PostgREST/Storage; provenance and owner-controlled key custody | Rehearsal assumes `inventory_items.active`, `inventory_movements.change/balance/sequence`, `inventory_read` and `ledger_mate_begin/snapshot/finish`. This branch uses `kind/value_paisa`, `quantity_change/value_change_paisa`, and different Cash Book/AI APIs. Its reported December 6 synthetic restore does not validate this schema. |
| [#152](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/152) at `ce170bf8f7e2f0f4ddd95944ce3017752f127d7a` | Native pg_dump/restore scaffold, checksum/empty-target safeguards and SQL archive restoration ideas | Includes a different 54-table proposed schema, product/economic changes and LedgerMate removal. Its native dump excludes ownership/privilege restoration and Storage object bytes; the procedure explicitly lacks an actual production-derived rehearsal. Do not import its schedule or product changes. |

Next recovery implementation must adapt the generic snapshot/encryption tooling to **this** public/private/Auth/Storage catalog. Use the exact applied migration ledger; exclude the two known unapplied proposals (`20261017062800`, `20261117054753`). Validate sequences, grants, RLS, idempotency/import/revision state, account movements, stock quantity/value, immutable reversals and accounting journals. A schema-compatible synthetic restore must pass before an approved production-derived export is attempted.

Any future full-recovery acceptance would need a reviewed encrypted destination/retention/configuration manifest, privately configured credentials, independently retained decryption key tested by its owner, and an isolated restored system. Record snapshot time, object hashes, counts, reconciliation, restored sign-in/MFA, tenant denial, and measured RPO/RTO. Do not put keys, connection strings, Auth data or business exports in this public repository or chat. No production backup workflow was activated in this continuation.

## Release evidence and follow-up

| Gate | Current evidence | Completion required |
| --- | --- | --- |
| Exact revision CI | Continuation checkpoint `ed67bc39d3b845c15532a0229332323572bc2970` passed both required jobs in [49618427969](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/49618427969), including all new real catalog/count/other-shop API assertions and 801 tests / 116 files | Source check complete. Require both checks for any subsequent final head. Local Docker lacked disk capacity, but GitHub's disposable API run passed. |
| Publication | Owner explicitly approved and continuation published: source `c23b499`, checkpoint `ed67bc3`; trees match the locally approved commits | Complete. The owner has now also approved merge/deployment on the existing project. |
| Leaked-password protection | Earlier read-only Supabase advisor evidence: disabled | Deferred by owner because a paid Supabase plan upgrade is unaffordable. Remains disabled; no plan or Auth setting change. Existing exact-password/sign-in/reset regressions remain part of CI. |
| Main approval controls | Earlier audit verified both required up-to-date checks/admin enforcement/linear history and zero approving reviews. Cloud refresh via the environment Git credential and owner connector returned HTTP 403 | Authorized administrative verification and owner decision on review policy. No weakening or hosted setting change is proposed here. |
| Backup environment review | Cloud read confirmed branch-policy protection with no reviewer rule | Recovery activation is deferred by owner. No exports, schedule activation or private-key handling in this release. |
| Hosted headers | Built app exercised locally with headers read from `vercel.json`; conservative CSP present | Verify actual Vercel responses and Auth redirects after an approved isolated deployment. No hosted header acceptance is claimed. |
| Performance | Bundle budget passes; prior advisor evidence lists 29 missing FK indexes | Use representative disposable staging data at 10k/100k rows, EXPLAIN/latency and update/delete workloads. Propose individually justified additive indexes; do not drop unused indexes based on counters. |
| Accessibility/devices | Chromium demo viewport/focus checks are recorded separately | Owner/manager/cashier acceptance on real phone/browser combinations, keyboard and screen reader, text zoom, long labels, offline/errors and ambiguous acknowledgements. Synthetic role tests are not real-device acceptance. |
| Release / rollback | No SQL changes, merge, hosted settings or deployment performed | Owner approved this application release with the stated deferrals. Require both CI jobs; use previous READY production deployment `dpl_FgAnsZbqiU1MUy7W9z2UJodvu9U4` (`6ea7085`) for application rollback if rollout checks regress. App rollback does not restore data or configuration. |

Release scope is **owner-approved with documented deferrals**. Successful CI does not establish full recovery, leaked-password protection, production-scale performance or real-device certification. Verify the final deployed commit, public headers, demo and runtime error window. Record the final deployment result in PR #175; do not claim the follow-up items are complete.
