# Shop Pro

Shop Pro is a cashbook and inventory workspace for small shops. Open the [live app](https://shop-pro-launch.vercel.app/) or select **Try demo** to work with disposable sample data.

| Workspace | What it supports |
| --- | --- |
| Overview and Cashbook | Current account balances, period income and expenses, and a single form for cashbook entries |
| Entries and Accounts | Filter and export Cashbook entries, review receipts, and manage cash, bank and wallet accounts |
| Inventory | Items and services, stock movements and counts, stock sales and purchases, document settlement and reversals |
| Customers and Suppliers | Inventory-linked contacts and their posted document history |
| Receivables and Payables | Outstanding inventory sales and purchases, document-level amounts due and due dates |
| Reports | Scoped Cashbook summaries, exact chart data, report register and Excel export |
| LedgerMate | Connected ledger questions and separately confirmed actions |
| Settings | Profile, security, appearance, and data recovery |

Inventory screens depend on the existing deployment flag and the shop's cloud access. The demo uses a read-only inventory fixture. The broader standalone credit books and advances are in [development](https://github.com/yaqoobenterprises/Shop-Pro-Launch/pull/141).

Cashbook net result is active income minus operating expenses in the selected period. Opening balances, owner movements, inventory settlements and internal transfers have separate meanings. Customer and supplier screens show the stock documents for those contacts. Offline entries can appear as pending until the server confirms posting.

## Run locally

Use Node.js 22 or 24 with npm. CI runs the existing application and accounting jobs on Node 22. Vercel builds on Node 24.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000/). Use the demo without credentials. To test a connected development shop, copy `.env.example` to `.env` and use its public Supabase URL and publishable key. Keep server credentials out of Vite variables. See [Development](DEVELOPMENT.md) for browser and accounting verification.

## Repository guide

- [Design standards](DESIGN.md) and [screen acceptance](docs/WORKSPACE_MATRIX.md)
- [Application architecture](ARCHITECTURE.md) and [development](DEVELOPMENT.md)
- [Database](DATABASE.md), [offline sync](SYNC.md), and [security](SECURITY.md)
- [Inventory behavior](docs/inventory.md), [release gates](docs/ROLLOUT.md), and [documentation index](docs/README.md)
