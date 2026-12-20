# Task 10: open the app offline (app-shell service worker)

Branch: `v2/10-offline-shell`, one PR into `v2-foundation`. Write `tasks/10-design.md` first. Do this before or after task 09; they don't touch the same files.

## Why
The production smoke test failed at "reload while offline": `ERR_INTERNET_DISCONNECTED`. The data layer works offline, but the browser can't load the page itself. Task 08 shipped only a kill-switch `sw.js` to evict v1.

The behaviour guide still requires: "Opening or reloading: no blank page; last data shows instantly from the device".

## What
1. **Service worker at `/sw.js`.** Same path, so it replaces the kill switch and still evicts v1. Hand-written, with no new dependency unless the report justifies one.
   - **Precache:** at build time, generate the list of built files (`index.html`, every `/assets/*` file, fonts, `theme.js`) from the Vite manifest, with a cache name that includes the build hash.
   - **Navigation requests:** network-first with a 3 s timeout. On failure or timeout, serve the cached `index.html`.
   - **`/assets/*`:** cache-first, since files are content-hashed and immutable.
   - **Never cache** cross-origin requests, Supabase (`*.supabase.co`), any non-GET request, or any response that isn't 200.
   - **On `activate`:** delete every cache not created by the current build, including all v1 caches, then `clients.claim()`.
2. **Registration in `main.tsx`,** production only. It replaces `retireServiceWorkers`, and v1 still gets evicted through step 1.
   - **Updates:** when a new worker is waiting, show a toast: "A new version of Shop Pro is ready" with a **Reload** button. Reload posts `SKIP_WAITING` and reloads once.
   - Never reload by itself while the user is typing or has unsent form input.
3. **Headers:** `sw.js` keeps `Cache-Control: no-cache`. The CSP still passes: the worker is same-origin, and `default-src 'self'` covers `worker-src`. Add `worker-src 'self'` explicitly to `vercel.json` and its test.

## Landing page (added after task 11)
`/` runs `root-route.js` before the app: a signed-out visitor goes to `/welcome` (`welcome.html`, `welcome.js`, `landing-auth.js`, `/landing/img/*`, `/fonts/*`). The worker must keep this behaviour: precache these files too, serve the cached `welcome.html` for `/welcome` when offline, and never break the root redirect.

## Tests
- **Playwright against the production build** (`vite preview` with `vercel.json` headers):
  1. Load the app and sign in with the fake runtime, then set the context offline and reload. The shell and the last data render, with no blank page.
  2. Posting offline shows the pending clock. Going online syncs it.
- **Update flow:** build A is registered, then build B is deployed. The toast appears and Reload switches to B. Nothing reloads by itself.
- **No API caching:** the cache contents after a session contain only same-origin build files.
- **v1 eviction still works:** a page controlled by a fake v1 worker with v1 caches ends with only v2's cache.
- The existing go-live header tests are updated.

## Done when
All gates pass. The PR has the offline-reload Playwright run, and the report lists the cache names and the precache size.
