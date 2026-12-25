// Sparky service worker. It keeps the page files in the browser cache so the
// page opens with no internet. Answers still need the internet.
// Change CACHE_NAME when a page file changes so the new files show up.
var CACHE_NAME = "sparky-v4";
var ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./history.js",
  "./app.js",
  "./manifest.webmanifest",
  "./icon.svg",
  "./icon-180.png",
  "./icon-192.png",
  "./icon-512.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(function (cache) {
        return cache.addAll(ASSETS);
      })
      .then(function () {
        return self.skipWaiting();
      })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      var jobs = [];
      for (var i = 0; i < keys.length; i++) {
        if (keys[i] !== CACHE_NAME) jobs.push(caches.delete(keys[i]));
      }
      return Promise.all(jobs);
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;
  var url = new URL(request.url);
  // The worker and other sites are never cached here.
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.match(request, { ignoreSearch: true }).then(function (cached) {
        if (cached) return cached;
        return fetch(request)
          .then(function (response) {
            if (response && response.ok && response.type === "basic") {
              cache.put(request, response.clone());
            }
            return response;
          })
          .catch(function () {
            if (request.mode === "navigate") return cache.match("./index.html");
            return new Response("", { status: 504, statusText: "Offline" });
          });
      });
    })
  );
});
