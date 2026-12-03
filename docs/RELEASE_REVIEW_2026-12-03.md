# Shop Pro release review — 3 December 2026

**Historical pre-release review:** the initial recommendation was to hold production for the missing evidence below. The owner subsequently requested the completed application release and concise-copy cleanup; that application is now [released through #129](RELEASED_2026-12-03.md). The findings below remain follow-up work, not completed verification. No database change was authorized or applied.

**Subsequent owner instruction, 3 December:** after receiving this review and the explicit pending-gate summary, the owner again requested making Shop Pro live, then requested the concise-copy cleanup and an immediate release of completed work with further changes later. Proceed with that application release through the existing Git-linked production project, using the updated exact head and green checks in its release PR. No database migration or live financial writes are authorized in this release. The original readiness findings below remain true and are retained as follow-up work; deployment is not full-overhaul certification.

## Candidate and production baseline

- Candidate branch: `codex/overview-density-focus`, stacked on `codex/overview-business-insights` at `f06681725ac6f1b9470fd4666a5be446dc3a72ff`. The draft PR records the exact candidate commit and checks. Review the full stack #113–#128 plus the density/focus continuation, not just the last diff. Older alternative #108 is excluded.
- Remote `main` was fetched and verified at `1911ae0652cb7c71c07f6ae1ef7baab445712298` on 3 December. GitHub reports `protected:false`. The [rollout record](ROLLOUT.md) contains the last verified production deployment and database history from 2 December; those live details have not been revalidated with owner access today.
- The candidate repairs amount parsing/formatting, offline acknowledgements and read scope; routes Quick Expense through the ledger; updates navigation, Overview, Cashbook, Entries, Reports, Accounts, Settings and public/auth screens; and improves loading/error/pending/focus and LedgerMate history/response recovery. Exact evidence and limitations are indexed in the [worklist](design/OVERHAUL_PROGRESS.md).

## Evidence available

| Check | Result and practical limit |
| --- | --- |
| Full local regression | 622 tests / 94 files passed. Test configuration uses reserved `.invalid` endpoints; this is not hosted database validation. |
| Final local build/static checks | Build/TypeScript, lint, strict checks, token check and file-size checks passed. Production dependency audit: zero vulnerabilities. |
| CI/preview | Exact-head results belong in the candidate PR. A skipped Supabase Preview is not integration evidence. |
| Visual evidence | Earlier scoped matrices are preserved in their batch reports. New #127/#128 and density/focus rendering remain unverified. Owner-supplied screenshots show the previous layout, not this candidate. The shared focus change requires scoped focus regression. |
| Access | Current browser discovery is unavailable. Shop Pro is absent from all three linked Supabase inventories; Vercel original-team production listing returns 403. The owner selected the existing-owner-account/isolated-shop route, but access and that shop are not yet available here. |
| Runtime | Local Node 26.14.0, CI Node 22, last recorded production Node 24. Alignment pending. |

## Production gates still open

1. **Rendering and staging:** review the new Overview and LedgerMate work at phone/tablet/desktop widths, both themes, keyboard/zoom/reduced motion; validate real sign-in, OAuth, MFA, recovery and session changes with an isolated shop. Local demo evidence does not close these checks.
2. **Financial integrity:** reconcile exact entry → account movement → Overview → report → export; verify lost acknowledgements, offline/reconnect, two tabs, transfers and voids. Paper-register CSV validation and durable partial-import retry safety remain unfinished (R03). Do not describe the full overhaul as financially complete.
3. **Authorization/AI:** authoritative membership and identity/session boundaries, cross-shop isolation and real provider/history behavior remain pending (R04–R08). Multi-chat migration drift is still unresolved.
4. **Recovery:** no verified consistent encrypted cloud backup or isolated restore rehearsal exists in this handoff (R01). Device recovery and record exports do not substitute for it.
5. **Release control/performance:** align runtimes, establish required checks/rollback access and measure relevant mobile/desktop interactions. Passing tests do not enforce a production merge gate while `main` remains unprotected.

## SQL and application sequencing

The current stack introduces **no changed files under `supabase/`, `api/` or `.github/` relative to fetched `origin/main`**. That does not prove the live database is compatible: the 2 December ledger records `20261117054753_ledgermate_multi_conversation_history.sql` as absent and the single-conversation uniqueness constraint as present. No production SQL is approved in this candidate. Do not run `supabase db push` or replay archived migrations.

With owner access restored, compare the actual migration history/catalog to [ROLLOUT.md](ROLLOUT.md), review the exact multi-chat SQL, and prove old-history preservation and user/shop isolation on staging. If a migration is required, add the exact reviewed SQL, backup evidence and results to this review before requesting production approval. Keep existing RPC contracts compatible.

Only after the applicable gates are closed: freeze the exact tested commit, approve the full application scope and any specific SQL, record the current production deployment ID, then perform the agreed merge/deployment sequence. Verify the production deployment actually serves that commit and repeat the isolated-shop reconciliation. Do not merge the PR stack speculatively to obtain a deployment.

## Rollback proposal

- Before release, confirm authorized access to the existing production deployment and record its Vercel deployment ID. The last known baseline commit is `1911ae0652cb7c71c07f6ae1ef7baab445712298`; do not guess an ID or use a different team.
- If the application fails after release, use the reviewed previous application deployment or a normal reviewed Git revert, then verify routing, sign-in and ledger reads. Preserve history; do not reset/force-push `main`.
- Application rollback does not undo financial writes, voids or schema changes. Preserve affected identities/receipts and reconcile them. Database recovery requires the independently tested backup/restore procedure, which is still missing.

No production merge, migration or deployment was performed while preparing this review. Once evidence is complete, obtain explicit approval of the exact candidate and any SQL in this document.
