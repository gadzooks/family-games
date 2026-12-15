// Service worker: lets the app open with no network, so solo play against computers works
// offline (the room then runs on the phone: src/net/local-room.ts). Hand-written rather than
// a build plugin, because the app is small: one HTML page and the /assets/ files it names.
//
// A service worker is a script the browser keeps between visits and runs beside the page.
// Once installed it sees every request the page makes (the `fetch` event) and may answer
// from its own cache. It's registered in src/main.tsx, in production builds only.
//
// - Pages (navigations): network first, so a new deploy shows at once; offline, the cached
//   app shell. Every page is the same index.html (the Worker's SPA fallback).
// - /assets/*: cache first. Vite puts a content hash in each name, so a cached one is never
//   stale. Each fresh shell caches the assets it names and drops the ones it no longer does.
// - /api/*: never touched. Rooms, sign-in and scores need the server.
// - Anything else (icons, manifest): network first, the cache when offline.

const CACHE = "fg-app-v1";
const SHELL = "/";
const STATIC = ["/favicon.svg", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png"];

/** The /assets/… files a page of HTML loads. */
const assetsIn = (html) => [...new Set(html.match(/\/assets\/[^"'\s)]+/g) ?? [])];

/** Keep `html` as the app shell, with every asset it needs, and drop assets no longer used. */
async function keepShell(html) {
  const cache = await caches.open(CACHE);
  const assets = assetsIn(html);
  const missing = [];
  for (const path of assets) if (!(await cache.match(path))) missing.push(path);
  await cache.addAll(missing);
  await cache.put(
    SHELL,
    new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } }),
  );
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname;
    if (path.startsWith("/assets/") && !assets.includes(path)) await cache.delete(req);
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const res = await fetch(SHELL, { cache: "no-cache" });
      await keepShell(await res.text());
      await (await caches.open(CACHE)).addAll(STATIC);
      // Take over from an older worker now, rather than after every tab is closed.
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      // Control the page that registered us too, not only pages opened later.
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) {
    return; // the browser handles it as if we weren't here
  }
  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const res = await fetch(req);
          // Only the app's page is a shell: opening /manifest.webmanifest or an icon in a
          // tab is a navigation too.
          if (res.ok && res.headers.get("Content-Type")?.startsWith("text/html")) {
            const html = await res.clone().text();
            event.waitUntil(keepShell(html).catch(() => {}));
          }
          return res;
        } catch {
          return (await caches.match(SHELL)) ?? Response.error();
        }
      })(),
    );
    return;
  }
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      (async () => {
        const hit = await caches.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) {
          const copy = res.clone();
          event.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)));
        }
        return res;
      })(),
    );
    return;
  }
  event.respondWith(
    (async () => {
      try {
        return await fetch(req);
      } catch {
        return (await caches.match(req)) ?? Response.error();
      }
    })(),
  );
});
