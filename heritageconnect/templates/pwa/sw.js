{% load static %}// HeritageConnect service worker (the "offline helper" of the PWA).
// Django serves this file at /sw.js so it can control the whole site.
// It is a Django template so the static tag can write the current
// (fingerprinted) file names below. When the CSS or JS changes, this file
// changes too, and the browser installs the new version by itself.

const STATIC_CACHE = "heritage-static-v1";
const PAGE_CACHE = "heritage-pages-v1";
const DATA_CACHE = "heritage-data-v1";
const TILE_CACHE = "heritage-tiles-v1";
const ALL_CACHES = [STATIC_CACHE, PAGE_CACHE, DATA_CACHE, TILE_CACHE];

// Limits so the cache cannot fill up the phone.
const MAX_DATA_ITEMS = 60;
const MAX_TILE_ITEMS = 300;

// Our own files, saved when the service worker is installed.
const APP_FILES = [
    "/heritage/",
    "/heritage/trail/",
    "/manifest.webmanifest",
    "{% static 'css/heritage_styles.css' %}",
    "{% static 'js/map/setup.js' %}",
    "{% static 'js/map/shared.js' %}",
    "{% static 'js/map/artisans.js' %}",
    "{% static 'js/map/artisan-form.js' %}",
    "{% static 'js/map/controls.js' %}",
    "{% static 'js/map/routes.js' %}",
    "{% static 'js/map/layout.js' %}",
    "{% static 'js/map/heritage-nearby.js' %}",
    "{% static 'js/map/directions.js' %}",
    "{% static 'js/map/list-link.js' %}",
    "{% static 'js/map/trail.js' %}",
    "{% static 'js/map/insights.js' %}",
    "{% static 'js/map/pwa.js' %}",
    "{% static 'js/craft_trail.js' %}",
    "{% static 'images/icons/icon-192.png' %}",
    "{% static 'images/icons/icon-512.png' %}",
];

// Libraries loaded from CDNs (also saved so the map works offline).
const LIBRARY_FILES = [
    "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css",
    "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js",
    "https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.css",
    "https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.Default.css",
    "https://unpkg.com/leaflet.markercluster@1.5.3/dist/leaflet.markercluster.js",
    "https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css",
];

const LIBRARY_HOSTS = ["unpkg.com", "cdn.jsdelivr.net"];

const TILE_HOSTS = [
    "tile.openstreetmap.org",
    "server.arcgisonline.com",
    "tile.opentopomap.org",
];

// These pages always need the server, so they are never cached.
const NEVER_CACHE = [
    "/admin/",
    "/accounts/",
    "/api/docs/",
    "/api/schema/",
    "/health/",
];

// Install: save the app files. A library that fails to download
// does not stop the install (allSettled), our own files must work.
self.addEventListener("install", (event) => {
    event.waitUntil(
        caches.open(STATIC_CACHE).then(async (cache) => {
            await cache.addAll(APP_FILES);
            await Promise.allSettled(
                LIBRARY_FILES.map((url) => cache.add(url))
            );
        })
    );
    // Use the new version straight away instead of waiting.
    self.skipWaiting();
});

// Activate: delete caches from older versions of this file.
self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys()
            .then((names) => Promise.all(
                names
                    .filter((name) => !ALL_CACHES.includes(name))
                    .map((name) => caches.delete(name))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener("fetch", (event) => {
    const request = event.request;

    // Only GET requests are cached. Adding, editing and deleting
    // artisans (POST/PUT/DELETE) always go straight to the server.
    if (request.method !== "GET") {
        return;
    }

    const url = new URL(request.url);
    const sameSite = url.origin === self.location.origin;

    if (sameSite && NEVER_CACHE.some((path) => url.pathname.startsWith(path))) {
        return;
    }

    // Pages: fresh from the server, saved copy when offline.
    if (request.mode === "navigate") {
        event.respondWith(
            networkFirst(request, PAGE_CACHE)
                .catch(() => offlinePage(request))
        );
        return;
    }

    // The manifest (app name and icons) is also needed offline.
    if (sameSite && url.pathname === "/manifest.webmanifest") {
        event.respondWith(networkFirst(request, STATIC_CACHE));
        return;
    }

    // API data: fresh when online, last loaded data when offline.
    if (sameSite && url.pathname.startsWith("/api/v1/")) {
        event.respondWith(networkFirst(request, DATA_CACHE, MAX_DATA_ITEMS));
        return;
    }

    // Static files with a fingerprint in the name (e.g. app.3f9a1c2b7d4e.js)
    // never change, so the saved copy can be used first.
    // Files without a fingerprint (while developing) are checked online first.
    if (sameSite && url.pathname.startsWith("/static/")) {
        const fingerprinted = /\.[0-9a-f]{12}\.\w+$/.test(url.pathname);
        event.respondWith(
            fingerprinted
                ? cacheFirst(request, STATIC_CACHE)
                : networkFirst(request, STATIC_CACHE)
        );
        return;
    }

    // Libraries from the CDNs use a version in the URL, so cache first.
    if (LIBRARY_HOSTS.includes(url.hostname)) {
        event.respondWith(cacheFirst(request, STATIC_CACHE));
        return;
    }

    // Map tiles: areas already viewed still show when offline.
    if (TILE_HOSTS.some((host) => url.hostname.endsWith(host))) {
        event.respondWith(cacheFirst(request, TILE_CACHE, MAX_TILE_ITEMS));
    }
});

// Try the network first and save a copy. If that fails, use the copy.
// Offline page: the trail page works with any ?stops= (its script reads
// the link), so a saved copy of /heritage/trail/ is used for all of them.
async function offlinePage(request) {
    if (new URL(request.url).pathname === "/heritage/trail/") {
        const trailPage = await caches.match("/heritage/trail/");
        if (trailPage) {
            return trailPage;
        }
    }
    return caches.match("/heritage/");
}

async function networkFirst(request, cacheName, maxItems) {
    const cache = await caches.open(cacheName);

    try {
        const response = await fetch(request);
        if (response.ok) {
            await cache.put(request, response.clone());
            if (maxItems) {
                await trimCache(cache, maxItems);
            }
        }
        return response;
    } catch (error) {
        const saved = await cache.match(request);
        if (saved) {
            return saved;
        }
        throw error;
    }
}

// Use the saved copy if there is one, otherwise download and save it.
async function cacheFirst(request, cacheName, maxItems) {
    const cache = await caches.open(cacheName);
    const saved = await cache.match(request);
    if (saved) {
        return saved;
    }

    const response = await fetch(request);
    if (response.ok) {
        await cache.put(request, response.clone());
        if (maxItems) {
            await trimCache(cache, maxItems);
        }
    }
    return response;
}

// Remove the oldest saved items when there are too many.
async function trimCache(cache, maxItems) {
    const keys = await cache.keys();
    const extra = keys.length - maxItems;
    for (let i = 0; i < extra; i++) {
        await cache.delete(keys[i]);
    }
}
