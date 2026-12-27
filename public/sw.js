// Hält die Oberfläche auf dem Gerät vor, damit die App auch bei schlechtem
// Empfang sofort aufgeht. Signale (/api/) laufen nie über den Zwischenspeicher.
const CACHE = "ampel-1";
const SHELL = [
  "/", "/style.css", "/app.js", "/manifest.webmanifest", "/icons/192.png",
  "/fonts/barlow-semi-condensed-latin-500-normal.woff2",
  "/fonts/barlow-semi-condensed-latin-600-normal.woff2",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== location.origin) return;
  if (!SHELL.includes(url.pathname)) return;

  const cached = caches.match(url.pathname);
  const fresh = fetch(event.request).then(async (response) => {
    if (response.ok) await (await caches.open(CACHE)).put(url.pathname, response.clone());
    return response;
  });
  event.waitUntil(fresh.catch(() => {}));
  event.respondWith(cached.then((hit) => hit ?? fresh));
});
