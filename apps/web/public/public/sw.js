/* Hand-written service worker: app shell only (/offline, static assets, icons, fonts). */
const params = new URL(self.location.href).searchParams;
const SHELL_VERSION = params.get("v") || "v2";
const SHELL_CACHE = `gaps-shell-v2-${SHELL_VERSION}`;

const PRECACHE_URLS = [
  "/offline",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-192.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
  "/icons/logo-256.png",
];

const NEVER_CACHE_PREFIXES = [
  "/api/",
  "/console",
  "/teacher",
  "/login",
  "/signup",
  "/welcome",
  "/profile",
  "/session",
  "/home",
  "/worlds",
  "/join",
  "/account",
];

function isNeverCachePath(pathname) {
  return NEVER_CACHE_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix));
}

function isStaticShellAsset(pathname) {
  if (isNeverCachePath(pathname)) return false;
  if (pathname.startsWith("/_next/static/")) return true;
  if (pathname.startsWith("/icons/")) return true;
  if (pathname.endsWith(".woff2")) return true;
  return pathname === "/offline";
}

function isCacheableResponse(pathname, response) {
  if (!response || !response.ok || response.status !== 200) return false;
  if (isNeverCachePath(pathname)) return false;
  if (response.headers.has("Set-Cookie")) return false;
  const cc = (response.headers.get("Cache-Control") || "").toLowerCase();
  if (cc.includes("private") || cc.includes("no-store")) return false;
  return isStaticShellAsset(pathname);
}

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(PRECACHE_URLS)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== SHELL_CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (data.type === "CLEAR_NON_SHELL_CACHES") {
    event.waitUntil(
      caches
        .keys()
        .then((keys) =>
          Promise.all(keys.filter((k) => k !== SHELL_CACHE).map((k) => caches.delete(k))),
        ),
    );
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (isNeverCachePath(url.pathname)) {
    if (request.mode === "navigate") {
      event.respondWith(
        fetch(request).catch(async () => {
          const cachedOffline = await caches.match("/offline");
          return cachedOffline || new Response("Offline", { status: 503 });
        }),
      );
    }
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cachedOffline = await caches.match("/offline");
        return cachedOffline || new Response("Offline", { status: 503 });
      }),
    );
    return;
  }

  if (isStaticShellAsset(url.pathname)) {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (isCacheableResponse(url.pathname, response)) {
          await cache.put(request, response.clone());
        }
        return response;
      }),
    );
  }
});
