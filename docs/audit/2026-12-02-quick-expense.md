# Quick Expense posting convergence

Follow-up to the [foundation audit](2026-12-02.md), based on PR #113 at `765cb30`. This batch addresses the visible Quick Expense path in R02. It does not resolve all financial, identity, recovery, or design release blockers.

## Change

The command palette and expense keyboard shortcut previously opened a form backed by the legacy expense repository, separate from the cashbook ledger. The form now loads active ledger expense categories and shop accounts, parses amounts into exact integer paisa, creates a durable transaction draft, and posts through `postTransactionDraft`.

Descriptions remain in raw entry text; optional receipt references and notes are retained in the ledger note. Existing legacy records are preserved; no backfill or deletion is included. The old repository remains for other compatibility consumers and must not be removed without a separate usage review.

Pending posting receives a warning rather than a posted-success acknowledgement. After a posting error, the form retains the same draft ID and freezes its fields so retry cannot silently change the expense or create another posting identity. Closing leaves the durable draft available through Cashbook on its selected business date. An account or category rejection may require closing and correcting that retained draft through Cashbook.

## Verification and limits

Component tests exercise the actual form with the ledger boundary mocked: selected category/account, exact fractional amounts, invalid formats, missing metadata, metadata failure, pending feedback, and retry with one draft identity. Existing service tests cover an ambiguous server commit and offline queue replay. Existing PostgreSQL tests exercise atomic draft posting and idempotency against repository SQL.

Local results: 456 tests passed across 74 files. TypeScript, strict TypeScript, ESLint, generated tokens, file-size checks, production build, and `git diff --check` passed. The build had no cloud configuration. The host continues to emit the already documented Node localStorage experimental warning.

Production data and schema were not changed. Authenticated staging verification of expense → account movement → overview → report → export remains a release gate. Browser responsive/accessibility review of this changed form is also pending; automated tests alone do not clear those checks.

Platform research: checked the [Supabase changelog](https://supabase.com/changelog) and [database function guidance](https://supabase.com/docs/guides/database/functions). This change reuses the existing RPC and introduces no SDK upgrade or database migration.

## Next work

Continue with resumable import identities, authoritative membership/session handling, AI endpoint authorization, and proven backup/restore before production release. The full responsive visual redesign remains a separate implementation phase under the [cashbook experience brief](../design/CASHBOOK_EXPERIENCE.md).
