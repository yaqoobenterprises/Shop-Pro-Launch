# Cash Book release implementation

## Readiness

The checkout contains the Cash Book remediation candidate. Verification used disposable databases, synthetic records and a local production build. A hosted release still requires a production catalog comparison, a managed backup and restore rehearsal, operational alert routing, and the approval of the release owner.

## Delivered controls

| Area | Implementation | Release evidence |
| --- | --- | --- |
| Identity and membership | The Auth user, selected shop, active membership, effective role and enrolled MFA must agree before cloud activation. Reconnect rechecks those controls. Device access is bound to a previously verified identity. | Isolated role, shop selection, revocation and AAL assertions in [cashbook_release.test.ts](../tests/cashbook_release.test.ts). |
| Import and balances | Paper CSV validation precedes posting. A scoped server manifest retains progress and stable row receipts. The server commits up to 100 rows at a time. The posting path locks the account while committing a chunk. | A 101-row synthetic import survived retried acknowledgement and reconciled 12,500 paisa income less 501 paisa expense to 11,999 paisa. |
| Pending work and recovery | A V2 device archive includes pending accounts, edits and transfers. V1 files remain readable. Replay checks the actor and shop, preserves original intent IDs and compares draft receipts to source amounts. Offline account edits check the values seen before editing. Online transfers write a durable local intent before sending. | Recovery and replay regression suites cover repeat restore, amount conflicts, lost replies and exact movements. |
| Reports and statements | Current and comparison report totals come from one database statement. Detail exports check the selected revision before download. Account statements show posted movements, archived accounts and source references. Cached balances and pending work have separate labels. | PostgreSQL assertions cover keyset continuation with equal timestamps, changing revisions, and exact agreement between reports, register rows and account movements. |
| LedgerMate | Server entitlement checks active membership, effective role and assurance. Database leases bound inference to one concurrent request per user, 10 requests per minute per user and 200 per shop-local day. The provider receives server-calculated aggregates and chat messages. | Entitlement, quota and mocked provider stream tests pass. Hosted provider testing and enablement are release gates. |
| Shipping and compatibility | The public bundle loads the workspace on demand. CI checks the shell budget and build-specific service worker cache. Cash Book RPC arguments are generated from the PostgreSQL catalog and checked in the isolated test. | Build, strict checks, dependency audit, and local desktop and phone smoke tests. Inventory and accounting interfaces remain retired while their records stay available for reconciliation. |

## Local evidence

- All 708 automated tests passed across 105 files. The production build, lint, TypeScript, strict checks, file-size budget, and generated-token checks passed. The npm advisory scan reported zero known vulnerabilities in the installed lockfile at verification time.
- The isolated application migration chain and inventory posting tests passed. Native PostgreSQL 17 restored a custom-format archive to a fresh database. The restored fixture retained both import receipts, 960 paisa in signed account movements and the synthetic Auth identity. The read-only reconciliation checks matched before and after restore.
- A disposable Supabase Auth and PostgREST stack verified sign-in, enrolled MFA, shop isolation, stock costing, settlement posting, an import retry and statement reconciliation. Its Auth health probe reported unhealthy in Cloud. The smoke script reached the actual API and passed its assertions after the disposable stack was started with the CLI health-check override.
- Desktop Chromium at 1440 × 900 and mobile Chromium at 390 × 844 both posted and reopened a synthetic demo entry after disconnecting. A separate Chromium check changed the worker version, confirmed it waited for the old tab to close, and reopened the same local receipt offline after the old shell cache was removed. Physical-device install and upgrade remain release gates.
- The public shell measured approximately 199 KiB of gzipped JavaScript and 34 KiB of gzipped CSS. CI budgets are 225 KiB and 45 KiB, respectively.
- Workbook assembly and compression used three samples per size. Timings cover local generation and exclude database reads and browser worker transfer.

| Synthetic rows | Median generation | File size |
| ---: | ---: | ---: |
| 10,000 | 0.60 s | 0.69 MB |
| 50,000 | 1.36 s | 3.43 MB |
| 100,000 | 2.64 s | 6.85 MB |

Detailed exports support up to 100,000 rows. Print and PDF support up to 2,000 detail rows with summary output available for larger periods. Excel values beyond its numeric precision are emitted as exact decimal text.

## Release sequence

1. **Capture the current deployment and recovery baseline.** Record the exact Vercel deployment SHA, runtime, environment scope, Supabase migration ledger, granted public routines and Realtime publication. Assign the release owner and a recovery owner. Record the last verified backup time, recovery-point objective and recovery-time objective. Confirm encrypted, restorable database and required Auth/Storage coverage. The manually requested application-table archive is for record inspection. Managed recovery or an approved consistent PostgreSQL snapshot supplies the restore baseline.
2. **Rehearse the migration from a controlled restore.** Compare the live migration catalog with the recorded launch chain. Confirm the two historical skipped migrations and any later schema drift with the release owner. Apply the five candidate migrations in ascending order on staging. Record the time and lock behavior for the statement index and revision triggers. Compare balances, signed movements, stock and costing, party allocations and journal closure before and after migrations. Investigate every discrepancy, including active profiles without selected memberships. [Aggregate reconciliation SQL](../scripts/audit_cashbook_readonly.sql)
3. **Verify application cutover.** Use synthetic staging identities to prove allow and deny cases for owner, manager, cashier, revoked membership, token expiry and MFA. Verify an interrupted CSV import, a transfer after lost acknowledgement, changed account metadata across devices, V1 and V2 recovery, and exact report and spreadsheet totals after simultaneous posting. Assess page and export timings against a shop data volume representative of production. Review pending work and attempt a cross-build PWA update with a mobile device.
4. **Confirm hosted safeguards.** Require verified CI checks and define alert owners for failed or late backups, reconciliation mismatches, sustained write errors, high offline replay failures, and inference quotas. Record staging Web Vitals and establish acceptable production thresholds with a privacy-reviewed telemetry destination. Enable LedgerMate after validating provider retention, authentication, quota and stream interruption on the hosted candidate.
5. **Prepare rollback and acceptance.** Record a known application deployment and the candidate rollback procedure. Preserve receipt IDs and archived records throughout. For a failed rollout, pause affected write paths and capture the exact cutover window. Reconcile accepted writes before selecting a forward repair or recovery action. Retain the staged app and DB evidence for the owner’s production release decision.

## Supported data boundaries

Cash Book transactions and the signed account movement ledger provide the active posting and balance contracts. The retired native SQLite POS, inventory and party-credit routines, source-derived journals, and full accounting books retain their separate historical data and configuration. Certifying those workflows requires a dedicated restore rehearsal with stock valuation, party control accounts, journal source coverage, period locks and independent trial-balance reconciliation.

The catalog generator consumes public RPC signatures from the migrated database. The isolated test checks the committed declarations. For an intentional contract change, run `SHOP_PRO_GENERATE_RPC=1 npm test -- tests/cashbook_release.test.ts`, review the signature diff, then run the suite normally.
