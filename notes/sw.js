// 只快取程式本身，沒網路也能開。記事存在手機的 localStorage，不經過這裡。
const V = "notes-v2";
const SHELL = ["./", "index.html", "style.css?v=2", "parse.js?v=2", "app.js?v=2", "manifest.webmanifest", "icons/icon-180.png", "icons/icon-192.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("notes-v") && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, {cache: "no-cache"}).then(r => {
    if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(V).then(x => x.put(e.request, c))); }
    return r;
  }).catch(() => caches.match(e.request, {ignoreSearch: e.request.mode === "navigate"})));
});
