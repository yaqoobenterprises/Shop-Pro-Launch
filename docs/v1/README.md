# Shop Pro v1 (the old app)

> This is the README of the old app, which is frozen. The live app is v2: see the [README at the root](../../README.md).
> Commands below run from the repository root, and the folders it names are there.

**A practical financial workspace for small shops.**

Shop Pro is a **React 19 + TypeScript progressive web app (PWA)** for recording daily income, expenses, credit, and settlements. Supabase stores each shop's financial records; Quick Entry keeps routine work simple while the accounting workspaces expose the underlying accounts and journals.

> [!IMPORTANT]
> The production application includes Quick Entry, Cash Book, Transactions, People, Chart of Accounts, General Ledger, Journal Entry, and Reports. Financial postings and balances are governed by the deployed Supabase schema. See [Database](../../DATABASE.md), [Security](../../SECURITY.md), and [Production rollout](../ROLLOUT.md) before changing posting rules.

[Getting started](#getting-started) · [Current features](#current-features) · [Architecture](#architecture) · [AI and privacy](#ledgermate-ai-and-privacy) · [Engineering checks](#engineering-checks) · [Roadmap](#product-direction)

## Current features

| Workspace | What it does now |
| --- | --- |
| **Overview** | Daily/period financial summaries, selected cashbook trends, account snapshots, and expense breakdowns. |
| **Cash Book / Transactions** | Record, filter, inspect, and export daily activity. |
| **Quick Entry** | Record income or expense as cash, online, or credit; settle credit from the relevant account ledger. |
| **People** | Review receivables, payables, and a person's activity. |
| **Chart of Accounts** | Browse coded accounts and open an account ledger. |
| **General Ledger / Journal Entry** | Review account movements and the accounting entries behind transactions. |
| **Reports** | Income/expense analysis, selected period filters, and spreadsheet exports. |
| **Settings** | Supported account, category, identity, preference, and data-management controls. |

Additional capabilities include Supabase authentication, role-aware cloud access, multi-device records, a PWA shell, demo/local compatibility paths, and IndexedDB-backed pending work. **Offline queueing does not mean every operation or report is complete while disconnected.** Corrections and authoritative reporting can require a cloud session.

Shop Pro separates operating income and expense from owner capital, drawings, openings, and internal transfers. Credit settlements clear receivables or payables without recording income or expense again.

## Getting started

### Requirements

- **Node.js 24 LTS** and npm (match `.node-version`, CI and the Vercel runtime; use the checked-in `package-lock.json`).
- A Supabase project **only if you need authenticated cloud features**.
- No paid AI API is needed for the basic cashbook UI. LedgerMate Cloud AI requires separately configured server-side credentials.

### Run locally

```bash
git clone https://github.com/yaqoobenterprises/Shop-Pro-Launch.git
cd Shop-Pro-Launch
npm ci
```

Copy the environment template. On **Windows Command Prompt**:

```cmd
copy .env.example .env
```

On **macOS/Linux**:

```bash
cp .env.example .env
```

Set the browser-safe values in `.env` when using cloud access:

```dotenv
VITE_SUPABASE_URL=your_supabase_project_url
VITE_SUPABASE_PUBLISHABLE_KEY=your_public_publishable_key
```

Then:

```bash
npm run dev
```

Open **http://localhost:3000**. You can inspect the UI without cloud credentials, but actual cloud sign-in, synchronization, and authoritative financial reads need a correctly configured project.

> [!CAUTION]
> **Never put a service-role key, database password, Groq key, or other secret into a `VITE_` variable.** Vite injects such variables into browser-delivered code. Keep `.env` untracked. The legacy `VITE_SUPABASE_ANON_KEY` is still accepted as a public-key compatibility alias.

For setup details, see [Development](../../DEVELOPMENT.md).

## Architecture

```text
React / TypeScript / Vite PWA
  ├─ Workspace: Overview, Cash Book, Transactions, People, Chart of Accounts,
  │             General Ledger, Journal Entry, Reports, Settings
  ├─ Authentication, shop identity, feature flags, locale
  ├─ Quick Entry → posting service
  │    ├─ Supabase PostgreSQL: RLS, RPC posting, journals and ledgers
  │    └─ IndexedDB: local drafts and pending operations
  └─ Optional Vercel /api/ai-chat: Supabase token check → Groq inference
```

**Stack:** React 19, TypeScript, Vite 6, Tailwind CSS 4, Lucide, Supabase Auth/PostgreSQL, Vercel serverless functions, Vitest, and PGlite database tests.

- **Database source of truth:** Cloud-posted entries, account movements, and balances live in Supabase PostgreSQL. Browser pending work is not automatically a confirmed posting.
- **Money:** Ledger amounts use integer minor units (e.g., paisa for PKR). Review conversions and business-date behavior before changing financial code.
- **Security:** Database row-level security, grants, and RPC checks—not hidden UI buttons—must enforce access.
- **Compatibility:** Some older SQLite/Tauri, retail, and demo modules remain reachable. Do not delete them based on filenames alone.

Read [Architecture](../../ARCHITECTURE.md), [Database](../../DATABASE.md), [Offline sync](../../SYNC.md), and [Legacy compatibility audit](../legacy-audit.md) for implementation boundaries.

## LedgerMate AI and privacy

LedgerMate's current cloud path uses **Groq** behind the authenticated Vercel function `/api/ai-chat`; the default model configuration is `openai/gpt-oss-20b`. The model does **not** connect directly to the database or receive privileged Supabase credentials. Shop Pro prepares allowed data/context through its own signed-in services. Any supported transaction-changing action must be reviewed and confirmed through the application; the assistant's text itself is never proof that an entry posted.

Cloud AI sends selected chat messages and financial context to the inference provider. Do not include passwords, API keys, identity-document numbers, or unrelated personal information. Groq plan limits apply.

Set `GROQ_API_KEY` and the optional `GROQ_MODEL` as server-only Vercel variables. Enable `LEDGERMATE_ENABLED=true` after the hosted entitlement, usage limits and provider checks pass. See [Groq setup](../GROQ_AI_SETUP.md).

## Engineering checks

Use the repository lockfile and run checks before proposing a merge:

| Command | Purpose |
| --- | --- |
| `npm run lint` | ESLint, with warnings treated as errors. |
| `npm run typecheck` | Main TypeScript project. |
| `npm run check:strict` | Additional strict TypeScript coverage. |
| `npm test -- --reporter=dot` | Vitest, including relevant financial/DB fixtures. |
| `npm run check:size` | Source size guardrail. |
| `npm run build` | Typecheck and Vite production bundle. |
| `npm audit --audit-level=high` | High/critical dependency advisory gate. |

GitHub Actions runs these checks in [CI](../../.github/workflows/ci.yml). PGlite tests validate selected local SQL behavior; **they do not by themselves verify the effective deployed Supabase schema**.

### Contribution and change safety

1. Create a task-specific branch from current `main` and open a pull request.
2. Keep financial rules, schema changes, UI redesign, and housekeeping in **separate PRs**.
3. For accounting changes, capture acceptance fixtures and regression tests before implementation.
4. Validate shop-scoped authorization, idempotency, offline replay, report completeness, and audit history for each affected path.
5. Never push migration changes to production, rewrite existing transactions, or force-push shared work without an approved rollout and backup.
6. Do not automatically merge ongoing Codex/local work by pulling into a different working branch.

See [Security](../../SECURITY.md) and [Production rollout](../ROLLOUT.md) before enabling new financial features.

## Deployment and recovery

The web app deploys from `main` to Vercel as a **Vite** application (`npm run build`, output `dist`). `vercel.json` handles SPA routing and the AI endpoint. Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and the server-only `GROQ_API_KEY` in the appropriate Vercel environments. Configure the deployed domain in Supabase Auth redirect settings.

**Database migrations are not applied by importing the Vercel project.** Check the connected migration ledger, effective permissions, and staging results before any schema rollout; pending authorization and AI-chat migrations require separate review.

The on-demand workflow exports all 52 current public application tables, including retained accounting/party records and Inventory documents, payments and reversals. Version 5 validates complete composite keys; versions 2–4 remain readable. It requires protected GitHub Actions secrets and a separate private repository. Archive validation checks table coverage, counts, checksums and application relationships. This export reads tables separately and excludes private state, Auth and Storage. Use a consistent PostgreSQL snapshot plus Auth/Storage coverage for disaster recovery and rehearse the restore in isolation. [Application archive workflow](../../.github/workflows/daily-backup.yml)

## Repository layout

```text
src/components/          Screens, shared controls, dialogs
src/context/             Auth and application state
src/services/            Ledger, AI context, local persistence, sync
src/parser/              Text normalization and classification
src/lib/                 Money, dates, reporting, security utilities
src/regional/, src/i18n/ Regional and language support
api/                     Vercel API endpoint for Groq
supabase/migrations/     Active SQL migration sequence
supabase/migration-history/  Archived migration history (not to reapply)
tests/                   Unit, UI, and PGlite test fixtures
local-ai/                Optional experimental Ollama bridge
scripts/                 Verification, icons, backup validation
docs/                    Engineering, rollout, historical notes
```

Feature flags are defined in [`src/config/features.ts`](../../src/config/features.ts). Currently LedgerMate's `chatQueries` flag is enabled, while regional settings, Urdu language UI, and alternate entry modes are staged off. Source code for a staged feature does not guarantee it is available to users.

## Product direction

Keep daily entry fast and accounting automatic. Future changes must preserve shop isolation, historical source records, balanced postings, and recoverable data.

## Documentation index

- [Development setup](../../DEVELOPMENT.md) · [Architecture](../../ARCHITECTURE.md) · [Database](../../DATABASE.md)
- [Security and release blockers](../../SECURITY.md) · [Production rollout](../ROLLOUT.md) · [Offline sync](../../SYNC.md)
- [Current design guidance](../../DESIGN.md) · [Legacy compatibility audit](../legacy-audit.md)
- [Groq AI setup](../GROQ_AI_SETUP.md) · [Local AI scaffold](../../local-ai/README.md)

> **Documentation standard:** Use the current source, CI results, reconciled financial tests, and deployed schema as release evidence. Historical reports remain available in Git history.
