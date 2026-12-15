/**
 * Ownashop app shell service worker.
 *
 * What it caches: the application itself - the HTML shell, JS, CSS, fonts and
 * images - so a trader can open the app after a reload with no connection.
 *
 * What it deliberately never caches: API responses and webhooks. They carry
 * customer names, balances and payment data, and this device may be shared.
 * Saved offline payments already live in localStorage under the trader's own
 * user id; nothing else is persisted here.
 *
 * Strategy:
 * - Navigations: network first, falling back to the cached shell. That keeps
 *   the app fresh when online and usable when not.
 * - Static assets: cache first. Vite fingerprints them, so a cached file is
 *   immutable.
 */

const VERSION = "ownashop-v1";
const SHELL_CACHE = `${VERSION}-shell`;
const ASSET_CACHE = `${VERSION}-assets`;
const SHELL_URL = "/";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      // `reload` bypasses the HTTP cache so the shell is genuinely current.
      .then((cache) => cache.add(new Request(SHELL_URL, { cache: "reload" })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !key.startsWith(VERSION))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

const isCacheableAsset = (request, url) =>
  url.origin === self.location.origin &&
  request.method === "GET" &&
  !url.pathname.startsWith("/api/") &&
  !url.pathname.startsWith("/webhooks/") &&
  ["script", "style", "font", "image", "manifest"].includes(
    request.destination,
  );

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Personal data: never store it, not even for a moment.
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/webhooks/"))
    return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches
              .open(SHELL_CACHE)
              .then((cache) => cache.put(SHELL_URL, copy));
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(SHELL_URL);
          return cached || Response.error();
        }),
    );
    return;
  }

  if (!isCacheableAsset(request, url)) return;

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          void caches
            .open(ASSET_CACHE)
            .then((cache) => cache.put(request, copy));
        }
        return response;
      });
    }),
  );
});
