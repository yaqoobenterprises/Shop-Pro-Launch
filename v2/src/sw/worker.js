// Shop Pro app-shell service worker. Built into /sw.js by src/sw/plugin.ts; see tasks/10-design.md.
// It caches only this build's own files. Books data never passes through it: Supabase is cross-origin
// and the device copy lives in IndexedDB.
const VERSION = "__SHOP_PRO_VERSION__";
const PRECACHE = __SHOP_PRO_PRECACHE__;
const PREFIX = "shop-pro-v2-";
const CACHE = PREFIX + VERSION;
const NAVIGATION_TIMEOUT = 3000;

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const hadV2 = (await caches.keys()).some(name => name.startsWith(PREFIX) && name !== CACHE);
    const cache = await caches.open(CACHE);
    await cache.addAll(PRECACHE.map(url => new Request(url, { cache: "reload" })));
    // First v2 worker (or replacing v1 / the kill switch): take over now. A newer v2 build waits for the user.
    if (!hadV2) await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  const done = (async () => {
    let foreign = false;
    for (const name of await caches.keys()) {
      if (name === CACHE) continue;
      if (!name.startsWith(PREFIX)) foreign = true;
      await caches.delete(name);
    }
    await self.clients.claim();
    return foreign;
  })();
  event.waitUntil(done);
  // Tabs still showing v1 come back once as v2, as the kill switch did. This runs after activation:
  // the reload's own request needs this worker active, so waiting for it inside activate would deadlock.
  done.then(async foreign => {
    if (!foreign) return;
    const windows = await self.clients.matchAll({ type: "window" });
    await Promise.all(windows.map(client => client.navigate(client.url).catch(() => undefined)));
  }).catch(() => undefined);
});

self.addEventListener("message", event => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname === "/sw.js") return;
  if (request.mode === "navigate") { event.respondWith(navigation(request, url)); return; }
  event.respondWith(cacheFirst(request, url));
});

async function navigation(request, url) {
  const fallback = url.pathname === "/welcome" || url.pathname === "/welcome.html" ? "/welcome.html" : "/index.html";
  try {
    const response = await Promise.race([
      fetch(request),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), NAVIGATION_TIMEOUT)),
    ]);
    if (response.status < 500) return response;
    throw new Error("server error");
  } catch {
    const cached = await caches.match(fallback, { cacheName: CACHE, ignoreVary: true });
    if (cached) return cached;
    return Response.error();
  }
}

async function cacheFirst(request, url) {
  // ignoreVary: a precached file was fetched without an Origin header, a module script asks with one.
  const cached = await caches.match(request, { cacheName: CACHE, ignoreVary: true, ignoreSearch: !url.pathname.startsWith("/assets/") });
  if (cached) return cached;
  const response = await fetch(request);
  if (response.status === 200 && response.type === "basic" && url.pathname.startsWith("/assets/")) {
    const copy = response.clone();
    caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => undefined);
  }
  return response;
}
