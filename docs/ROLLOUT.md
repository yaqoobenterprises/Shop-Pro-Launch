# Production rollout

The Cash Book remediation candidate and its release gates are documented in [Cash Book release implementation](CASHBOOK_RELEASE_READINESS.md).

**Current candidate review:** [3 December release review](RELEASE_REVIEW_2026-12-03.md). Preview preparation is in progress; production release remains blocked by recorded visual, hosted, financial, authorization and recovery gates. The live metadata below retains its stated 2 December verification date.

**Latest read-only verification:** 2 December 2026. See the [audit](audit/2026-12-02.md) and historical [28 November release record](design/REFINEMENT_ROLLOUT.md). The December audit branch has not been released to production.

## Production baseline

GitHub `main` and Vercel production both reference `1911ae0652cb7c71c07f6ae1ef7baab445712298`. The deployment is READY and its public landing page returns HTTP 200. The project uses Vite, Node 24, and Git-linked deployments. `main` is not protected; CI is not yet an enforced production gate.

The Supabase project reports ACTIVE_HEALTHY. Security inspection found RLS on all 28 public tables, invoker rights on all three reporting views, no database-function advisor warnings, and disabled leaked-password protection. Health returned no findings. Unused-index INFO findings were retained for investigation, not automatically removed.

## Live migration ledger

| Version | Name |
| --- | --- |
| 20261016094952 | shop_pro_launch_baseline |
| 20261016122204 | enforce_mfa_for_enrolled_users |
| 20261020055612 | fix_mfa_factor_access_policy |
| 20261020060229 | fix_profiles_rls_recursion |
| 20261116195744 | ai_accountant_chat_sync |
| 20261116195839 | ai_accountant_chat_sync_indexes |
| 20261128073445 | reassert_active_shop_draft_boundaries |
| 20261128073506 | cashbook_analytics_read_api |
| 20261128073648 | isolate_privileged_rpc_implementations |
| 20261128073704 | preserve_policy_access_and_tune_reads |
| 20261128074259 | preserve_server_rpc_compatibility |

The older local authorization proposal and multi-conversation migration are absent from this ledger. Later migrations overlap the authorization proposal. The multi-chat uniqueness constraint remains live. Review intended schema changes against the catalog; do not treat absent historical versions as permission to apply them all.

## Next release gates

1. Review the foundation changes and current audit. Resolve financial write-path, identity, recovery and AI service authorization blockers before calling the full product overhaul complete.
2. Align local/CI/production runtime expectations. Require lint, TypeScript, strict checks, generated-token checks, regression tests, dependency audit and production build before merge.
3. Validate changes on a preview and an isolated test shop. Never post smoke-test entries into the owner's daily records.
4. For schema changes, compare live history/catalog and test exact SQL on staging. Confirm a current encrypted, recoverable backup. Obtain owner approval of the concrete production SQL before applying it.
5. Record before/after balance and account-movement invariants. Apply migrations individually with bounded lock/statement timeouts; keep the existing RPC contract compatible.
6. Verify sign-in, MFA, expired/revoked sessions, one authoritative expense/posting path, retry after lost acknowledgement, import resumption, transfers, void/restore, reports and complete exports.
7. Inspect all screens and states at phone/tablet/desktop widths, light/dark, keyboard and reduced motion. Automated accessibility scans supplement manual checks.
8. Keep an application rollback and verified database recovery procedure. An application rollback does not automatically reverse schema or business-data changes.

## Configuration and secrets

The frontend uses browser-safe Supabase URL and publishable/legacy anon key. Groq credentials stay server-only. Do not put privileged variables in `VITE_` names. Review environment metadata without printing secret values.

The historical November rollout enabled `VITE_PERIOD_ANALYTICS_RPC=true`; the December fallback implementation now requires cloud-complete source reads when that flag is disabled for a real shop. Changes to flags must be tested in the environment actually being deployed.

The repository backup workflow is manually dispatched and requires a configured private target. There is no verified scheduled recovery guarantee. Confirm the approved storage destination, encryption, backup age/failure monitoring and isolated restore rehearsal before changing its operational scope.

## Verification boundaries

The December audit uses read-only production metadata/aggregate checks and demo browser inspection. Actual signed-in interactive cloud workflows, real AI inference, staging schema changes, backup restore and physical-device PWA behavior remain required release checks. Do not describe demo rendering as a complete production test.
