/* SkyProperty PWA service worker — network-first for navigations, cache-first for icons */
const CACHE_NAME = "skyproperty-v4";
const PRECACHE_URLS = [
  "/",
  "/manifest.webmanifest",
  "/manifest.json",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
  "/icons/apple-touch-icon.png",
  "/favicon.png",
  "/sky-logo.png",
  "/logo.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
      .catch((err) => console.warn("[SW] precache failed", err))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept API / auth — avoid stale auth and API data
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/_next/")
  ) {
    return;
  }

  /*
   * NEVER CACHE A PATH WHOSE URL IS ITSELF THE SECRET (18 November 2026).
   *
   * `/reservation-link/<token>` and `/auth/invitation/<token>` put a one-time token IN THE PATH. The
   * navigation handler below is network-first and calls `cache.put(request, …)`, and the request's
   * URL is the cache KEY — so opening one of these links wrote the live token into the Cache Storage
   * of the holder's phone, where it outlives the page, the tab and the link's own expiry.
   *
   * There is nothing in the cached document worth having: the page fetches its own data and the shell
   * holds none. So the whole value of caching it was a faster second view of a page that is opened
   * once, against leaving a secret on a device after it stopped being valid.
   *
   * Found by the builder of the reservation-link page, which it could not fix from inside the page.
   * The equivalent exposure through the SMS and WhatsApp message logs is a separate, larger question
   * and is with the owner.
   */
  if (
    url.pathname.startsWith("/reservation-link/") ||
    url.pathname.startsWith("/auth/invitation/")
  ) {
    return;
  }

  // Navigations: network-first, fall back to cached shell
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(() =>
          caches.match(request).then((cached) => cached || caches.match("/"))
        )
    );
    return;
  }

  // Static icons / images: cache-first
  if (
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/favicon.ico" ||
    url.pathname === "/favicon.png" ||
    url.pathname === "/apple-touch-icon.png" ||
    url.pathname === "/logo.png" ||
    url.pathname === "/sky-logo.png"
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            return response;
          })
      )
    );
  }
});
