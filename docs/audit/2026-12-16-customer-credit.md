# Customer Credit release evidence — 16 December 2026

[PR #181](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/181) adds the English Customer Credit workspace on top of main `6d12fe3e0082144e37e8e996c3d10083433694bd`. Completed credit sales generate income immediately. Collections and advances increase the receiving account once, settle oldest debt first and never generate income again. Opening balances do not generate income. See [Customer Credit](../customer-credit.md) for entry and correction behavior.

## Database release

The authenticated Supabase CLI applied these migrations to the existing Shop Pro project `xarbzazjzcaezcpstiga`:

- `20261216100000_customer_credit_workflows.sql`
- `20261216100100_customer_credit_reads.sql`
- `20261216100200_credit_cashbook_reporting.sql`
- `20261216100300_isolate_customer_credit_rpc_implementations.sql`

The live ledger has 38 applied migrations, ending at `20261216100300`. The historical proposals `20261017062800` and `20261117054753` remain unapplied. No supplier or inventory workspace was enabled.

The final security advisor reports only the previously deferred leaked-password-protection warning. Both credit RPCs are public invoker wrappers around guarded private implementations. Authenticated execution is intentional; each implementation enforces session, selected-shop membership, owner/manager role and applicable MFA. Anonymous execute grants are absent and real unauthenticated PostgREST requests to both endpoints returned HTTP 401.

## Recovery and reconciliation

A native PostgreSQL custom-format snapshot was captured before migration in the ignored local `backups/customer-credit-20261216T070421Z` directory. An isolated PostgreSQL restore compared every archived row in all 88 application, Auth and migration tables. The exact four migration files were then applied to that restore. Baseline financial hashes, account movement counts and all aggregate accounting invariants were preserved. Hashes, row counts and migration digests are retained in private `verification.json`.

The snapshot was encrypted with Windows DPAPI CurrentUser. Decryption reproduced the verified archive SHA-256, then the plaintext dump and temporary restore cluster were removed. The local recovery notes document profile/key requirements. This is a verified local migration snapshot, not independently retained off-device disaster recovery. The dump excludes Storage object bytes and external configuration, and the application/Auth rehearsal does not exercise managed replication or platform recovery.

Three normal cashbook movements were posted while release work was in progress. Excluding those new transactions and reversing their account effects reproduces the snapshot's prior financial and transaction hashes and its 1,733 account movement count. No historical party record was marked as a new credit sale/payment. All 11 live aggregate diagnostics remain zero, including balance/movement mismatches, cross-shop references, unsafe amounts, stock mismatches, allocation overruns and unbalanced journals. No synthetic entries were posted to production.

## Application validation and rollout

At `fc03cce8369953426927751784dacc3f09ba884d`, [CI run 49740677896](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/49740677896) passed all 863 tests in 125 files, the application checks/build and isolated Auth/accounting verification. The subsequent private-RPC boundary change passed 22 focused credit tests, five generated-RPC/release contract tests, lint and TypeScript locally. Final-head CI, merge and Vercel deployment evidence are recorded on PR #181.

Release uses the existing GitHub/Vercel integration and project. The preceding application main revision is the frontend rollback checkpoint; rolling back the frontend does not reverse database records or migrations. The new database contract remains compatible with that preceding frontend.

Automated UI tests cover forms, cash/income previews, source restrictions and interrupted-posting recovery. Interactive browser capture is unavailable in this chat, so no signed-in visual or physical-device acceptance is claimed. Existing password-protection and wider disaster-recovery follow-up remain as recorded in the preceding release decisions.
