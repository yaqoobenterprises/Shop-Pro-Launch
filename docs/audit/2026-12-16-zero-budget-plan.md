# Zero-budget operations hardening

Baseline: deployed main `48d5c64b734ce07d596699b79859c3d3ab8d6ea4` (approved PR #182). Work is isolated on `codex/zero-budget-hardening-20261216`. The original dirty checkout is preserved. No AGENTS.md is present. README, SECURITY.md, DATABASE.md, current release evidence and Supabase instructions govern this work.

Owner instruction: complete available zero-cost follow-ups. Google Drive `G:\My Drive` is approved for recovery-key custody. No paid plan, new accounting rule, production migration, destructive cleanup, automatic merge or deployment is authorized by this implementation plan.

## Confirmed gaps and ordered acceptance

| Priority | Evidence and impact | Bounded change and acceptance |
| --- | --- | --- |
| P1 recovery | The verified native dump is DPAPI CurrentUser encrypted on the same laptop. No repository backup secrets or private backup destination exist. The on-demand JSON workflow is public-table-only, not a transaction-consistent full recovery snapshot. Losing the laptop can lose the recovery copy/key. | Add a native PostgreSQL exported-snapshot backup covering public/private/Auth/migration/Storage metadata, table fingerprints and financial invariants. Encrypt before upload to a private destination; keep the private key in owner-selected Drive custody. Decrypt the off-device copy, restore into a fresh isolated database and compare all rows and financial invariants. Explicitly record Storage bytes/config coverage and unsupported recovery operations. Fail closed on omissions. |
| P1 detection | No persistent drain or scheduled operational monitor is configured. Clean point-in-time diagnostics do not detect a later balance mismatch or stale backup. | Add bounded read-only health/reconciliation and backup-freshness checks, safe non-sensitive output, deadlines, and GitHub Actions failure notifications. Test failed probe, malformed response, nonzero invariant and stale/missing backup paths. No service key in public workflow or browser. |
| P2 security/operations | Main has required CI/admin enforcement but zero required approving reviews. Two collaborators exist, one owner. Leaked-password protection is disabled; its hosted availability must be checked without upgrading. | Review free settings and prevent self-lockout. Harden backup permissions and workflow dispatch boundaries. Record platform-only/manual actions honestly; never disable current checks or force staff into an untested MFA/recovery change. |
| P2 verification/performance | Existing CI tests Auth/RLS/accounting, but automated browser checks are optional/local. Physical Safari, assistive-device acceptance and representative large-data latency are unverified. | Run isolated Chromium mobile/desktop, keyboard, zoom, slow/offline network workflows; add repeatable CI browser checks and isolated large-history reconciliation/export checks where meaningful. Inspect performance evidence before proposing any index. No speculative production indexes. |
| P2 maintenance | Strict TypeScript is intentionally incremental. | Extend strict coverage at small pure/service boundaries and resolve actual errors without sweeping legacy refactors. Lint, type, strict, tokens, size, full tests, build/budgets and dependency audit must pass. |
| P3 offline polish | Deployed demo browser evidence contains offline failures for packaged `/avatars/avatar-08.svg`; the worker deliberately caches only public shell assets. | Explicitly include packaged avatars, regression-test that arbitrary uploads/Auth/API paths remain uncached, and require zero offline asset failures in the browser matrix. |

## Review units and constraints

1. Recovery tooling, negative safeguards and isolated restore regression; private operational evidence stays outside Git.
2. Bounded free monitors and workflow tests; enable only after source/destination credentials and notification behavior are verified. Independent scheduling must not be claimed if it depends on the laptop.
3. Offline asset fix, expanded browser/accessibility/performance verification and incremental strictness.
4. Final verification report, deployment/rollback notes and draft PR. Production deployment requires owner review of the final candidate.

The accounting acceptance remains unchanged: one transfer produces exactly two opposite movements once; replay cannot post again; underlying transaction/report/export totals reconcile using approved income/expense/credit rules. Recovery writes target only disposable local databases. Credentials, recovery identities, customer details, table hashes/counts and production dump contents are not public artifacts. Backup retention must never remove the only verified recovery point. Physical devices, owner Drive account recovery, SMTP/signing/MFA secrets and independent alert receipt require explicit evidence; absent evidence stays pending.
