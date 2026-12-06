# Interactive Shop Pro preview

The original PR/review package was not an interactive deployment. This separate sample preview was added after the owner reported that the preview did not open and requested direct Inventory/Customers/Suppliers sidebar entries.

## Owner review

- Open the [verified sample preview](https://shop-pro-preview-i0fjopr3w-only-me-5f44.vercel.app). No shop login is needed for this fictional sample.
- The desktop sidebar has separate **Inventory**, **Customers** and **Suppliers** shortcuts. Mobile has the Business section selector; the real app also exposes these shortcuts in its More menu. Manager/owner roles can access Inventory/Suppliers; cashiers have customer access.
- Try a stamp-paper sale plus typing, a partial customer payment, a purchase, supplier payment, job deposit and the reports/statements. All sample stock/money belongs to the test shop.
- Reload / Restart sample starts fresh sample books. Use fictional names and amounts. Printed documents are visibly watermarked as samples.
- Staff invitations, real cloud sign-in and AI are not connected in this sample. They remain covered by their separate isolated tests/release verification.

## Isolation and deployment

Dedicated Vercel project: `shop-pro-preview`, `prj_sR8e1rViSTK5GhMnUzvf3qXtaopZ`, team `team_4hXmcf8Pp025mdnXFoF1pwa9`. This is separate from the live application project. It has no Git auto-deployment connection, environment variables, server functions or hosted database. Public access serves only the sample client.

The preview uses the existing UI, financial service and SQL with an in-memory browser PGlite database and synthetic identity fixture. Its build has no `.env` loading, rejects the known live project references, and substitutes transport/identity only in this dedicated entry. CSP permits same-origin resources and the database WebAssembly; browser tests assert zero external requests.

Build: `npm run build:preview`. Browser check: `npm run test:preview`. Source and smoke checks must pass before `node scripts/prepare_sample_preview.mjs` stages a static Build Output API directory for the exact commit. The helper enforces both required Actions checks and the dedicated preview project ID. Inspect that project's CLI context before deployment. Later deployments can use `--prebuilt --environment preview`. Vercel requires the first deployment of a new project to have the `production` environment label: the initial sample used `--prebuilt --environment production --skip-domain` with the dedicated sample project ID and an additional source/target guard. This label belongs only to the sample project; it does not release the real application. Never use the live project's link, repository upload, environment pull or server/API files for this sample.

## Published verification — 6 December 2026

Deployment `dpl_GgUFMwQmM8ZWJctRLviwBpy41ecL` is READY from source `bb19f57aaaf1621e0be778044573446fa16a6772`. Both exact-source required Actions checks passed: [717 tests / 117 files](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/47628545326) and [isolated Auth/accounting/recovery/browser checks](https://github.com/yaqoobenterprises/Shop-Pro-Launch/actions/runs/47628545378). Anonymous HTTP returns 200 with the sample title and same-origin CSP. The same Playwright workflow passed against the published HTTPS URL in installed Chrome (15.3 seconds): direct record navigation, sale, invoice, print watermark, phone reports/layout and reset, with zero uncaught page errors or external-origin requests. The ignored deployment receipt and hashed static manifest are retained under `backups/`.

Publishing this sample does not migrate or release the real business system and does not waive the hosted Auth, verified backup, owner acceptance or opening-balance gates.
