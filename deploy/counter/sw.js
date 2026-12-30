// Service worker: keeps the pages and the list so they open with no network after one visit.
// Pages, scripts and data use the network first, so an update is picked up as soon as there is
// a connection. Brand files, which never change within a version, use the cache first. Calls to
// other origins (the AI provider, the partner site) are never touched.
const VERSION = "4c830d05d3d7";
const CACHE = `janaushadhi-${VERSION}`;
const PRECACHE = [
  "./",
  "./agent-manifest.json",
  "./counter.js",
  "./data/snapshot.json",
  "./favicon.svg",
  "./fonts/OFL-Inter.txt",
  "./fonts/OFL-Noto-Sans-Devanagari.txt",
  "./fonts/inter.woff2",
  "./fonts/noto-devanagari-400.woff2",
  "./fonts/noto-devanagari-700.woff2",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./index.html",
  "./jan_aushadhi_counter.network.json",
  "./js/basket.js",
  "./js/brands.js",
  "./js/counter-page.js",
  "./js/counter-view.js",
  "./js/i18n.js",
  "./js/links.js",
  "./js/matcher.js",
  "./js/partner.js",
  "./js/photo.js",
  "./js/snapshot.js",
  "./js/strings.js",
  "./links.json",
  "./manifest.webmanifest",
  "./site-actions.js",
  "./site.js",
  "./styles.css"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith("janaushadhi-") && name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) {
    return;
  }
  const brandFile = url.pathname.includes("/data/brands/");
  event.respondWith(brandFile ? cacheFirst(request) : networkFirst(request));
});

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) {
    return cached;
  }
  const response = await fetch(request);
  if (response.ok) {
    (await caches.open(CACHE)).put(request, response.clone());
  }
  return response;
}

async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      (await caches.open(CACHE)).put(request, response.clone());
    }
    return response;
  } catch (error) {
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) {
      return cached;
    }
    throw error;
  }
}
