# Isolated interactive review

This separate Vite entry builds the existing business-book components and financial SQL against an in-browser PGlite **synthetic test database**. It is for reviewing the new workflow without provisioning a paid database or connecting a preview to live Supabase.

- `envDir: false` and a non-VITE environment prefix exclude all production browser configuration. The build rejects either known live project reference.
- A build-only resolver substitutes the Auth/App context, Supabase transport, authoritative-read policy and staff-invitation service **only in this preview entry**. The normal app and its security boundary are unchanged. The preview uses synthetic owner claims from the same scaffold as the SQL regression suite; it does not implement real sign-in.
- Finance commands, reports, cancellation and receipt validation reuse the application service and SQL. Staff invitations are blocked; no email or external AI request can be sent.
- The fixture database exists in browser memory. Reloading starts a new synthetic shop ID; old preview drafts cannot post into the new sample books. No data is submitted to a hosted database.
- A persistent notice labels sample data, and printed documents carry a sample watermark. The original RPC result shapes are retained for UI compatibility; they are not evidence of a cloud snapshot in this environment.
- CSP allows same-origin assets and WebAssembly, with no Supabase or other external network origin. Browser checks verify a local sale, receipt, print watermark, mobile reports/layout, restart and absence of external requests.

Build with `npm run build:preview`; local server: `node scripts/serve_preview.mjs`. Run `npm run test:preview` (set `PREVIEW_USE_CHROME=1` only when using the installed local Chrome instead of Playwright Chromium).

Output is confined to ignored `backups/interactive-preview/static`. Publish only that static output to the dedicated review project, with the headers in `headers.mjs`. Never publish the repository, environment files, server API directory or local Supabase status. This sample preview supplements real isolated Auth/API CI and owner workflow review; hosted Auth, recovery and live cutover gates remain separate.
