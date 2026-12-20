# Task 07 design — books and settings

Base `a104f3a` on `v2-foundation`, including merged PR #200. Branch
`v2/07-books`. All work stays in v2; no new dependency is planned.

## Audit and decisions

The daily forms, durable RPC outbox, exact engine, virtual table, CSV helpers
and authentication boundary are reusable. Nine navigation destinations still
render placeholders. Initial JS is 240.6 KB gzip against 250 KB. Every new
page, drawer and security implementation will load through a lazy route/module.
Only minimal routing/type changes may affect the initial graph; verify manifest
imports and report initial and total sizes.

Items have no persisted note today. Add a nullable note column and extend the
effective save_item RPC in an additive v2 migration, preserving membership/MFA,
tenant lock, idempotency, empty search_path and grants. Test against the full
active migration sequence in PGlite and isolated local Supabase; no production
migration is authorized. Existing master restrictions remain server-owned.

The engine and SQL intentionally permit negative inventory (including older
adjustments). Do not rewrite historical costing or financial records. A new
engine adjustment-preview helper runs Book on a copy and rejects a resulting
negative quantity for this drawer, returning an EngineError under qty as the
task requires. Posting still uses the existing balanced RPC path.

## Affected files and flows

- `src/engine/books-reports.ts`: exact item summaries/adjustment previews,
  ageing totals/oldest unpaid charge, journal totals, ledger summaries, account
  subtotals, P&L shares and balance-sheet reconciliation. Screens consume these
  helpers and existing reports rather than summing financial lines.
- `src/app/books/` and lazy pages: Items and stock card, shared dues page,
  Journal and its drawer, Ledger, Accounts and its drawer, Profit and Balance.
  Reuse describeEntry, pending clocks, report notes, query periods and Table.
  Retain draft IDs, submission locks, field errors and five-second Undo.
- `src/app/App.tsx`: replace all placeholders with lazy routes. Settings keeps
  the previous screen mounted underneath a Dialog xl, including on Back; a
  direct settings URL uses Overview underneath. Tabs remain in the URL.
- `src/app/daily/ItemDrawer.tsx`: reuse one lazy full item drawer for both daily
  entry and Items. Add note/edit/archive/restore. Quick-entry URL prefills gain
  amount, mode and item without resetting partially typed input on query edits.
- `src/data/auth-security.ts`: lazy security operations. TOTP removal verifies
  a current code before unenrolling; password change sends current_password to
  the installed SDK/server contract without replacing an existing MFA session.
  Add tested Auth methods delegating to this module.
- `src/app/books/SettingsPage.tsx`: Profile and Business queued RPC saves;
  Security enrol/verify/remove/password with inline errors; online-only closing
  confirmations; tenant-only synced-row JSON backup and journal CSV; Appearance.
  Never include pending drafts, outbox credentials, another tenant or a restore
  control in the backup. Never log MFA secrets or password fields.
- `src/styles/books.css`, development fixture/stories, tests, shots and review/07:
  token styling, three-month synthetic data, required screenshots and report.

## Acceptance and verification

Cover exact +2.5 × Rs 120 adjustment (30000 paisa), negative-quantity error and
stock-card parity; 30/31/90/91-day ageing and prefilled settlements; disabled
unbalanced journal, exact three-line post, required control person, edit/delete
and Undo; asset/liability ledger identities; assigned bank codes, system locks
and account subtotals; P&L and balanced sheets at five dates including close and
reopen; queued settings saves, offline closing denial, rejected backdates,
tenant-only backup, MFA and password calls/errors.

Run v2 typecheck, npm test, token/build/size gates, screenshot/axe matrix at both
required sizes and themes, and local test:live including enrol in Settings,
sign-out/sign-in and the MFA step. Inspect the final diff, publish one draft PR
to v2-foundation with screenshots and the short AGENTS report, and check CI.
Do not merge without Claude approval.

Task precedence removes prototype-only photos, opening-item controls, default
account settings, sample loading and restore. The task's six Settings tabs and
as-of dates supersede the older prototype. Quantities and count KPI cells must
render as quantities/counts, without an Rs prefix.
