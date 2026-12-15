const CACHE_NAME = "strada-fulfillment-static-v3";
const STATIC_ASSETS = [
  "/brand/fulfillment-dna.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys
        .filter((key) => key.startsWith("strada-fulfillment-static-") && key !== CACHE_NAME)
        .map((key) => caches.delete(key)),
    )).then(() => self.clients.claim()),
  );
});

function isPublicStaticResponse(response) {
  if (!response || response.status !== 200 || response.redirected) return false;
  const control = response.headers.get("Cache-Control") ?? "";
  if (/(?:^|,)\s*(?:private|no-store)(?:\s*(?:=|,|$))/i.test(control)) return false;
  const type = (response.headers.get("Content-Type") ?? "").split(";")[0].trim();
  return /^(?:text\/(?:javascript|css)|application\/(?:javascript|wasm|font[-\w]*)|image\/[\w.+-]+|font\/[\w.+-]+)$/i.test(type);
}

async function publicStaticResponse(request) {
  // CacheStorage.match searches every app on this origin. Only read our own
  // namespace, and distrust old or malformed entries just like network writes.
  const cache = await caches.open(CACHE_NAME).catch(() => undefined);
  const cached = await cache?.match(request).catch(() => undefined);
  if (isPublicStaticResponse(cached)) return cached;

  // Unavailable storage must not break the network. An unavailable network
  // without a valid asset remains a real failure, never an offline success.
  const response = await fetch(request);
  if (cache && isPublicStaticResponse(response)) {
    await cache.put(request, response.clone()).catch(() => undefined);
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.mode === "navigate" || new URL(request.url).origin !== self.location.origin) return;

  const url = new URL(request.url);
  if (!url.pathname.startsWith("/_next/static/") && !url.pathname.startsWith("/brand/")) return;

  event.respondWith(publicStaticResponse(request));
});
