// Money Log service worker: the app shell is precached, so it opens and works offline. It never touches the saved data.
const VERSION = "v1.1.0"; // bump on every deploy (with APP_V in app.js) so installed apps pick up the new files
const PRE = "moneylog-shell-", SHELL = PRE + VERSION; // other apps share this origin: only ever delete our own caches
const FILES = ["./", "index.html", "app.css", "core.js", "sync.js", "app.js", "manifest.webmanifest", "fonts/figtree.woff2",
  "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith(PRE) && k !== SHELL).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.endsWith("/sync-endpoint.json")) return; // the sync address changes: always from the network
  const hit = caches.open(SHELL).then(c => c.match(req.mode === "navigate" ? "index.html" : req, { ignoreSearch: true }));
  e.respondWith(hit.then(r => r || fetch(req)));
});
