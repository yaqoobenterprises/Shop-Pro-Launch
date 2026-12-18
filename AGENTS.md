# Shop Pro development guidelines

## Working in this repository

- Read `ARCHITECTURE.md`, `DEVELOPMENT.md`, `DATABASE.md`, `SYNC.md`, `SECURITY.md`, and the relevant feature documentation before changing a workflow. Check the current implementation and migration history against older documentation.
- Respect the requested scope and existing uncommitted work. For multi-step changes, audit the current behavior, document the design and acceptance criteria, and plan the affected files, data transitions, and checks before implementing. Use the relevant installed skills under the global workflow.
- Use Node.js 22 or newer and npm with the committed lockfile. Keep dependencies minimal. Follow the existing React 19, TypeScript, Vite, and Supabase conventions, and use the existing design system and primitives in `src/components/`, `src/design-system/`, and `src/i18n/`.
- Keep screen-specific behavior with its feature, reusable business logic in `src/lib/` or `src/services/`, and database responsibilities in PostgreSQL. Reuse existing contracts and helpers where they are correct. Keep modules cohesive and avoid parallel implementations of the same financial rule.
- Preserve the existing workspace navigation, feature-flag, regional-formatting, accessibility, responsive-layout, and localization conventions. Keep English and Urdu dictionaries aligned.

## Focus and verification

- Deliver the requested outcome with the smallest safe change. Reuse verified findings and existing tools. Read only what the decision requires and avoid repeated searches, oversized outputs, speculative research, and unrelated improvements that consume time and tokens.
- Keep verification proportional to risk. Run focused checks for the changed behavior and cover the normal user flow in the browser for visible changes. Run broader checks when the change affects shared behavior, financial data, security, or a production release.
- Report what changed, what you verified, and any concrete limitations. Keep progress updates concise and avoid repeating completed work.

## Financial and data integrity

- Represent money as integer minor units, with checked arithmetic and the shared money helpers. Preserve shop business dates, currency, time zone, and the distinction between effective date and creation time. Never silently round, truncate, or overflow amounts.
- Make the database the authority for financial postings and balances. Use transactional, tenant-scoped, role-authorized posting operations with stable idempotency keys. Keep drafts and pending offline work distinguishable from committed transactions. Preserve retry, replay, and recovery behavior.
- Preserve source records, immutable financial history, reversals, account identity, and reconciliation invariants. Treat account opening balances, capital, drawings, transfers, credit settlements, and operating income/expenses according to their distinct economic meaning.
- Treat `supabase/migrations/` as the active migration sequence and `supabase/migration-history/` as archived evidence. Inspect effective definitions and deployed history before planning schema changes. Use isolated database tests, additive migrations when possible, and explicit reconciliation before switching financial read or write paths. Preserve recoverable backups and verify restore readiness before any production migration.
- Enforce organization isolation and permissions in RLS and database functions. Preserve MFA and membership checks. Restrict privileged functions and grants, use safe search paths, and never expose secret keys, credentials, or private customer data in client code, logs, tests, or documentation.

## Verification and delivery

- Use existing Vitest, Testing Library, PGlite, and repository verification scripts. For feature and bug-fix work, add focused regression coverage for the changed behavior and its financial, authorization, concurrency, and recovery boundaries where relevant.
- Use `npm run typecheck`, `npm run check:strict`, `npm run lint`, `npm test -- --reporter=dot`, `npm run check:size`, `npm run check:tokens`, and `npm run build` as applicable to the requested change. Use the configured Playwright MCP server for browser verification.
- Distinguish local schema tests from live Supabase evidence. Record the exact checks performed, observed results, and remaining limitations. Check the diff before completion and keep changes scoped to the approved work.
- Do not apply production migrations, delete financial records, or perform live account/payment changes without the required user authorization and an appropriate verified recovery path.
