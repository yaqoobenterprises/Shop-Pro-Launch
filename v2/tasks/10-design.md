# Task 10 design: app-shell service worker

## Files
- `src/sw/worker.js` — the hand-written worker. Plain JavaScript (it runs in the worker scope, not the app). Two placeholders: `__SHOP_PRO_VERSION__` and `__SHOP_PRO_PRECACHE__`.
- `src/sw/plugin.ts` — a small Vite build plugin. In `generateBundle` it lists every emitted file (`index.html`, `assets/*`) plus the public files (`welcome.html`, `theme.js`, `root-route.js`, `landing-auth.js`, `welcome.js`, `fonts/*`, `landing/img/*`), hashes their contents into a 12-character version, and emits `sw.js` from the template. No new dependency.
- `public/sw.js` (the kill switch) is deleted; the built `sw.js` takes its path, so v1 workers still update into it.
- `src/sw/register.ts` replaces `retire-service-workers.ts`. Production only.

## Cache
- One cache: `shop-pro-v2-<version>`. Nothing else is ever created.
- `install`: `cache.addAll` with `cache: "reload"` for the precache list. If no `shop-pro-v2-*` cache exists yet (first v2 worker, or replacing v1 or the kill switch) it calls `skipWaiting()` so v1 is evicted at once. Otherwise it waits for the user.
- `activate`: deletes every cache that is not the current one (old v2 builds and all v1 caches), then `clients.claim()`. If it deleted a cache that was not a v2 cache (that is, v1), it reloads open windows once with `client.navigate`, as the kill switch did, so stale v1 tabs come back as v2.
- `message: SKIP_WAITING` → `skipWaiting()`.

## Fetch
- Ignored entirely (no `respondWith`): non-GET, cross-origin (Supabase included), and `/sw.js`.
- Navigations: network first with a 3 s timeout. On failure or timeout: cached `welcome.html` for `/welcome` and `/welcome.html`, otherwise cached `index.html`. `/` then runs `root-route.js` as usual, so the signed-out redirect to `/welcome` still works offline.
- Everything else that is same-origin: cache first, then network. A network response is stored only if it is a 200, basic (same-origin) response under `/assets/`.

## Updates
`register.ts` registers `/sw.js` with `updateViaCache: "none"` and checks for updates hourly and when the tab becomes visible. When a new worker reaches `installed` while a controller exists, it shows a persistent toast "A new version of Shop Pro is ready" with **Reload**. Reload posts `SKIP_WAITING`; the page reloads once on `controllerchange`, and only after that click. Nothing reloads by itself, so typed input is never lost. Pending entries live in IndexedDB and survive the reload anyway.

## Headers
`vercel.json` CSP gains `worker-src 'self'`. `sw.js` keeps `Cache-Control: no-cache` through the catch-all rule.
