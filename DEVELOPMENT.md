# Development

## Local setup

1. Use Node.js 22 or 24 and run `npm ci`.
2. Start the public app and demo with `npm run dev`.
3. Use a disposable Supabase project for connected work. Copy `.env.example` and supply only the public URL and publishable key in Vite variables. `VITE_ENABLE_INVENTORY=true` exposes Inventory and its contact and due-book views.

The repository retains Arabic font and locale support for user-entered data and staged preferences. New interface labels use the English dictionary. Use existing regional money and business-date helpers.

## Verification

```sh
npm run tokens:generate
npm run check:tokens
npm run lint
npm run typecheck
npm run check:strict
npm test -- --reporter=dot
npm run check:size
npm audit --audit-level=high
npm run build
npx playwright install chromium
npm run test:browser
```

The build reports initial executable JavaScript against the checked-in compressed budget. Browser tests start a separate credential-free server with disposable demo data. Browser traces land in `backups/playwright`. The existing isolated Auth/accounting job runs `bash scripts/verify_isolated_inventory.sh` with Docker and a disposable Supabase stack.

Run the checks against the final merge candidate. Compare visual changes at phone, tablet and desktop sizes in both themes. Use actual field values, complete dialog flows and exact exports as evidence. Historical reviews and screenshots are indexed in [docs](docs/README.md).
