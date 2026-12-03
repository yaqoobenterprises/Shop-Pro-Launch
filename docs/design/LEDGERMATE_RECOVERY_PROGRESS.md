# LedgerMate history and response recovery

3 December 2026 (Asia/Karachi). [Draft PR #127](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/127), branch `codex/ledgermate-response-recovery`, stacked on Cashbook loading/Undo PR #126 at `ac3c404`. No production merge, migration, release or customer-data mutation was performed. Provider, dependencies, financial service boundaries and cloud schema are unchanged.

## Implemented

- Cloud history-list loading/failure is separate from a genuine empty list. Retry history list reloads the list without clearing the active conversation. Selected-history failure has Retry conversation and Start new chat; composing/sending from incomplete history is blocked until recovery or a fresh chat.
- Failed context/response requests retain the original question with a direct Retry response action. Retry re-reads context and replaces the incomplete assistant slot without adding another user message. Regeneration failure restores the previous completed answer.
- Stop response aborts the inference request and immediately releases a blocked context wait. Underlying non-cancellable ledger reads may finish, but their late result cannot start inference. Late deltas/results from a stopped request or earlier identity are ignored. The UI remounts the assistant on identity/shop/account-mode changes, with scoped request/health guards as additional protection.
- Partial output remains visibly marked incomplete and is excluded from later financial context/action preparation and provider history. Copy/regenerate tools are withheld for incomplete output; the active failure has explicit retry. Locally retained interrupted output is not uploaded as a completed cloud answer when history reconciles. Completion clears the marker. This adds local UI metadata, not a database column or migration.
- Error recovery receives focus after pending ends. History errors have explicit actions; storage sync wording no longer claims a local save purely because cloud sync failed. Malformed retained history dates show Date unavailable instead of crashing the panel. New recovery controls have 44px minimum targets and use existing reduced-motion styles.
- LedgerMate action previews also use the shared exact minor-unit conversion; the maximum safe `.91` amount and negative sub-unit values retain their fraction while whole amounts retain the existing two-decimal label.
- The streaming client accepts a cancellation signal, strips UI metadata from provider messages, handles CRLF separators split across byte chunks and cancels/releases the reader after completion/failure. Health request ownership is extracted into `useLedgerMateHealth.ts`; cancellable context waiting is separate from financial read implementations.

## Automated verification

- Focused recovery/history/action/stream suite: **28 tests / 5 files passed** before the small health-hook extraction. It covers list/conversation retries, blocked incomplete history, invalid dates, retained incomplete output without cloud upload, context retry without duplicate question, blocked-context Stop, provider cancellation/late deltas, failed regeneration, identity change, split CRLF and token-wait cancellation. Existing action tests retain explicit confirmation, queued feedback and same-draft retry behavior.
- Full local run before the final health-helper/amount changes: **604 tests / 92 files passed**. Final focused suite after those changes: **35 tests / 6 files passed**, including history-surface and exact-amount checks. Lint, strict TypeScript, token check, 310-file size check, build and whitespace checks passed. Published head `ef4314e` passed both GitHub CI runs and Vercel status checks; decoded job logs confirm **608 tests / 93 files**, 310-file size check and build in 8.14s. Detailed links remain in draft PR #127. Supabase Preview was skipped. Local logs are under `artifacts/ledgermate-recovery-qa/`.
- These are mocked service/request tests, not live provider, authenticated cloud-history/schema, database isolation or financial posting validation. Existing authorization and server-verified-context findings remain open.

## Visual QA blocked

The browser tool reported that local browser access is unavailable for this chat. The documented Windows computer-use fallback could list apps, but stopped when it could not confidently determine the selected Chrome window's URL for policy enforcement. No further browser/Windows input was attempted. No new screenshot matrix or visual pass is claimed for this batch. Earlier LedgerMate QA remains preserved and limited to its recorded scope.

Pending visual checks: desktop/tablet/phone in both themes; list loading/failure/retry, selected-history failure, long messages/titles, keyboard focus and announcements, stopped/partial response, provider/context failures, action pending/error and reduced motion. Physical devices and actual inference remain pending.

## Remaining product and release work

The owner's latest feedback makes [Overview understanding and visual storytelling](OVERVIEW_INSIGHTS_BRIEF.md) the next design priority. The recovery batches do not constitute final product-design approval.

Continue authoritative identity/membership and AI-action authorization, exact conversation migration compatibility, complete/server-verified financial context, durable action/import retry identities and concurrency/lost-ack checks. Obtain an isolated staging shop and test identity for hosted journeys; establish consistent encrypted backups and rehearse restore before release. See [the remaining-work list](OVERHAUL_PROGRESS.md). A skipped Supabase Preview does not validate database integration.
