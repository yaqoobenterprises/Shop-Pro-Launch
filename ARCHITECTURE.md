# Shop Pro application architecture

The app uses React, TypeScript, Vite and Tailwind. The current UI uses Radix-backed controls, Lucide icons, TanStack Table, Motion and ECharts. Vercel hosts the PWA and the LedgerMate API.

| Layer | Responsibility |
| --- | --- |
| `src/App.tsx` and `src/context/` | Auth and region providers, workspace gates, preferences and offline queue coordination |
| `src/components/layout/` | Route labels and lazy view composition, feature visibility, search, shell, mobile navigation and overlays |
| `src/design-system/` and `src/components/ui/` | Generated tokens and theme, shared stylesheet entry, interaction primitives |
| `src/components/common/` and `src/components/tables/` | Financial metric, dialog, receipt and register components |
| `src/components/<feature>/` | Screen composition, presentational state and feature controls |
| `src/services/`, `src/lib/`, `src/regional/` | Authoritative reads and posting, local queues, calculations and regional formatters |

The signed-in workspace resolves supported views through `navigation.ts`. Overview, Cashbook, Entries, Inventory, Accounts, Settings, Reports and LedgerMate load on demand. Inventory's stock register, contact directories and due books share the stock service, document register and detail dialog. The demo swaps in a read-only inventory source. PostgreSQL row-level security and RPCs enforce tenant access, payment settlement and posting idempotency.

Cashbook uses a single structured form and account review before posting. Parser and entry preference code remains available to its compatibility paths. The ledger service owns synchronization and server-backed balances. `local_posting` identifies a queue projection in the UI and receipts. It is a presentation field and is absent from database writes. The worker caches only public shell assets and waits for existing tabs to close before activation.

LedgerMate requires a working connected session and server-provided context for authoritative queries. The app presents connection and conversation storage status separately and uses the existing confirmation flow for changes.

The `languageUr` and `regionSettings` flags are staged. The visible Cashbook uses the structured form. LedgerMate follows its configured feature flag. Inventory and inventory-backed contacts and obligations follow `VITE_ENABLE_INVENTORY`. The [standalone credit book work](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/141) has a separate backend and release path.

See [Database](DATABASE.md), [Sync](SYNC.md), [Security](SECURITY.md) and the [legacy compatibility audit](docs/legacy-audit.md) for domain contracts.
