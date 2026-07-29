/* 오프라인 캐시. 파일을 고치면 VERSION 을 올려야 갱신된다. */
var VERSION = "mcgoal-v1";
var SHELL = [
  "./", "./index.html", "./styles.css", "./app.js", "./worker.js", "./mc.js",
  "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png",
  "./icons/icon-maskable-512.png", "./data/returns.json", "./data/returns.sample.json"
];

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(VERSION).then(function (c) {
      /* 데이터 파일이 아직 없어도 설치는 성공해야 한다 */
      return Promise.all(SHELL.map(function (u) {
        return c.add(u).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== VERSION; })
                             .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET") return;
  e.respondWith(
    caches.match(e.request).then(function (hit) {
      if (hit) {
        /* 캐시를 먼저 주고 뒤에서 조용히 갱신 */
        fetch(e.request).then(function (r) {
          if (r && r.ok) caches.open(VERSION).then(function (c) { c.put(e.request, r.clone()); });
        }).catch(function () {});
        return hit;
      }
      return fetch(e.request).then(function (r) {
        if (r && r.ok) { var cl = r.clone(); caches.open(VERSION).then(function (c) { c.put(e.request, cl); }); }
        return r;
      });
    })
  );
});
