/* SwingDanceSpot service worker: installability + basic offline fallback.
   HTML navigations and /api/* are always network-first so updates are never stale;
   only hashed /assets/* bundles and static icons/manifest are cache-first.
   /api/admin and /api/admin/* are never cached (they carry private contact/admin data);
   only public read-only GET endpoints are cached for offline fallback. */
const VERSION = "v2";
const STATIC_CACHE = `sds-static-${VERSION}`;
const PAGE_CACHE = `sds-pages-${VERSION}`;
const KEEP = [STATIC_CACHE, PAGE_CACHE];

const PRECACHE = [
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
  "/apple-touch-icon.png",
  "/favicon-32.png",
  "/favicon-192.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k.startsWith("sds-") && !KEEP.includes(k)).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

async function networkFirst(request, cacheName, fallbackKey) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === "basic") {
      cache.put(fallbackKey || request, response.clone()).catch(() => {});
    }
    return response;
  } catch (err) {
    const cached = (await cache.match(fallbackKey || request)) || (fallbackKey ? await cache.match(request) : undefined);
    if (cached) return cached;
    throw err;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok && response.type === "basic") {
    cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}

const PUBLIC_API_PATHS = new Set(["/api/venues", "/api/bands", "/api/regions", "/api/stats", "/api/health"]);

const STATIC_PATHS = new Set([...PRECACHE, "/swingdancespot-logo.png"]);

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    // Always try the network for HTML; fall back to the last good page (or "/") offline.
    event.respondWith(networkFirst(request, PAGE_CACHE, url.pathname.startsWith("/admin") ? undefined : "/"));
    return;
  }
  if (url.pathname === "/api/admin" || url.pathname.startsWith("/api/admin/")) {
    // Never cache admin responses: go straight to the network, no cache read or write.
    event.respondWith(fetch(request));
    return;
  }
  if (url.pathname.startsWith("/api/")) {
    if (PUBLIC_API_PATHS.has(url.pathname)) {
      event.respondWith(networkFirst(request, PAGE_CACHE));
    }
    // Other API routes: default browser handling (network, never cached).
    return;
  }
  if (url.pathname.startsWith("/assets/") || STATIC_PATHS.has(url.pathname)) {
    event.respondWith(cacheFirst(request));
  }
  // Everything else: default browser handling (network).
});
