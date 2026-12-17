/* MizanHSE — offline app-shell service worker.
   Caches the app shell after first load so F5 works offline. localStorage data is unaffected.
   Live AI / Supabase / Netlify calls are never cached: they always go to the network. */

const SHELL_CACHE = "siteready-shell-v112";
const CDN_CACHE = "siteready-cdn-v1";
const SHELL_FILES = [
  "./",
  "./index.html",
  "./styles.css?v=114",
  "./region-presets.js?v=114",
  "./app.js?v=114",
  "./assets/favicon.svg",
  "./manifest.webmanifest",
];
const CDN_ORIGINS = ["https://cdn.jsdelivr.net"];

// Pure routing decision, mirrored in gate_test.js. Returns "shell" | "cdn" | "network".
function routeRequest(method, url, scopeUrl) {
  if (method !== "GET") return "network";
  const u = new URL(url);
  if (CDN_ORIGINS.indexOf(u.origin) >= 0) return "cdn";
  if (!url.startsWith(scopeUrl)) return "network";
  if (u.pathname.indexOf("/netlify/") >= 0 || u.pathname.indexOf("/.netlify/") >= 0) return "network";
  if (/\.(supabase\.co)$/.test(u.hostname)) return "network";
  return "shell";
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((c) => Promise.all(SHELL_FILES.map((url) => c.add(url).catch(() => null)))).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL_CACHE && k !== CDN_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const route = routeRequest(event.request.method, event.request.url, self.registration.scope);
  if (route === "network") return;

  if (route === "cdn") {
    // Opaque cross-origin script: cache whatever comes back, serve from cache when offline.
    event.respondWith(
      caches.open(CDN_CACHE).then((cache) =>
        cache.match(event.request).then((hit) => {
          const net = fetch(event.request).then((res) => { if (res && (res.ok || res.type === "opaque")) { cache.put(event.request, res.clone()); } return res; }).catch(() => hit || Response.error());
          return hit || net;
        })
      )
    );
    return;
  }

  // Shell: network first (fresh deploys win when online), cached copy when offline.
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(SHELL_CACHE).then((c) => c.put(event.request, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(event.request, { ignoreSearch: true }).then((hit) => {
          if (hit) return hit;
          if (event.request.mode === "navigate") return caches.match("./index.html").then((fb) => fb || fetch(event.request).catch(() => Response.error()));
          return fetch(event.request).catch(() => Response.error());
        })
      )
  );
});
