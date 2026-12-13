# Shop Pro Inventory and credit-book sample

Same original theme, animations and real application screens, with Inventory, Customers and Suppliers. Stock and credit books use their real SQL in isolated browser-memory PostgreSQL with fictional records. Sample party settlements also refresh the existing demo payment-account display. Other original cashbook/account tools remain the separate local demo; this is not a hosted financial integration test. No live Supabase endpoints, environment values or credentials are included. Reload resets the sample. The bootstrap contains synthetic identities only. Build with `npm run build:preview`; test with `npm run test:preview`. Publish only the guarded static output in the dedicated sample project; this task has not published it.

The browser stories cover original Inventory controls; a Rs 1,000 credit sale paid Rs 400 then Rs 600; a partial supplier payment; and mobile advance application/unapplication and document cancellation in the dark theme. They assert rendered balances, sample cash-account effects, no page errors, desktop external-request isolation and mobile page width. Evidence images are generated in `backups/preview-browser-evidence/`.
## Workspace review branch

This worktree applies the shared shell, Inter tokens and statement composition to the staged customer and supplier books from PR #141. The preview runs with a disposable browser database and uses the real staged document, settlement and credit workflows. Start it with `npm run build:preview` followed by `node scripts/serve_preview.mjs`. Set `SHOP_PRO_STAGED_PORT` to use a different local port.

The staged stack has its own release requirements and should be reviewed independently of the production Inventory interface.
