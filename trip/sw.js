/* Offline support for /trip/: the page, its data, the photos, the fonts and the map tiles seen recently.
   Bump VERSION when the file list changes. */
var VERSION = "trip-v10";
var SHELL = VERSION + "-shell", TILES = "trip-tiles", WEATHER = "trip-weather", PHOTOS = "trip-photos";
var FILES = ["./", "trip.css", "trip.js", "leaflet.js", "leaflet.css", "data.json", "trip-routes.json", "routes.resolved.json", "id.json"];
var MAX_TILES = 1500;

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(SHELL).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf("-shell") > 0 && k !== SHELL; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// Network first (so edits to data.json show up), cache if the network is slow or gone.
function networkFirst(req, cacheName, wait) {
  return caches.open(cacheName).then(function (cache) {
    return new Promise(function (resolve) {
      var done = false;
      var fallback = function () {
        cache.match(req, { ignoreSearch: true }).then(function (hit) {
          if (hit && !done) { done = true; resolve(hit); }
        });
      };
      var timer = setTimeout(fallback, wait);
      fetch(req).then(function (res) {
        clearTimeout(timer);
        if (res && res.ok) cache.put(req, res.clone());
        if (!done) { done = true; resolve(res); }
      }).catch(function () {
        clearTimeout(timer);
        cache.match(req, { ignoreSearch: true }).then(function (hit) {
          if (!done) { done = true; resolve(hit || Response.error()); }
        });
      });
    });
  });
}

function trimTiles(cache) {
  cache.keys().then(function (keys) {
    if (keys.length > MAX_TILES) {
      keys.slice(0, keys.length - MAX_TILES).forEach(function (k) { cache.delete(k); });
    }
  });
}

// Tiles, photos and fonts: cache first; fetch and keep the ones not seen yet.
function cacheFirst(req, name) {
  return caches.open(name).then(function (cache) {
    return cache.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && (res.ok || res.type === "opaque")) { cache.put(req, res.clone()); if (name === TILES) trimTiles(cache); }
        return res;
      });
    });
  });
}

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin === self.location.origin && (url.pathname.indexOf("/trip/img/") === 0 || url.pathname.indexOf("/trip/fonts/") === 0)) {
    e.respondWith(cacheFirst(req, PHOTOS));
  } else if (url.origin === self.location.origin && url.pathname.indexOf("/trip/") === 0) {
    e.respondWith(networkFirst(req, SHELL, 3500));
  } else if (/^tile\.openstreetmap\.org$/.test(url.hostname)) {
    e.respondWith(cacheFirst(req, TILES));
  } else if (url.hostname === "api.open-meteo.com") {
    e.respondWith(networkFirst(req, WEATHER, 6000));
  }
});
