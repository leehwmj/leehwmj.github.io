/* 공수 계산기 service worker
 * - HTML / index.html: network-first (온라인이면 항상 최신, 오프라인이면 캐시)
 * - 아이콘 · manifest: stale-while-revalidate (캐시 즉시 응답 + 뒤에서 갱신)
 * - 새 버전은 skipWaiting + clients.claim 으로 바로 적용
 */
const CACHE_NAME = "gongsu-calc-v1";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          CORE_ASSETS.map((url) =>
            cache.add(new Request(url, { cache: "reload" })).catch(() => null)
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

function isHtmlRequest(request, url) {
  if (request.mode === "navigate") return true;
  const accept = (request.headers.get("accept") || "").toLowerCase();
  if (accept.includes("text/html")) return true;
  if (url.pathname.endsWith("/") || url.pathname.endsWith(".html")) return true;
  return false;
}

function putInCache(request, response) {
  if (!response || !response.ok || response.status === 206 || response.type !== "basic") return;
  const copy = response.clone();
  // navigation 요청은 그대로 Cache.put 하지 않고 같은 URL의 일반 GET 요청 키로 저장
  const key = request.mode === "navigate" ? new Request(request.url, { method: "GET" }) : request;
  caches
    .open(CACHE_NAME)
    .then((cache) => cache.put(key, copy))
    .catch(() => {});
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  let url;
  try {
    url = new URL(request.url);
  } catch (_) {
    return;
  }
  if (url.origin !== self.location.origin) return;

  // HTML: network-first, 실패(오프라인) 시 캐시에서 제공
  if (isHtmlRequest(request, url)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          putInCache(request, response);
          return response;
        })
        .catch(() =>
          caches
            .match(request, { ignoreSearch: true })
            .then((cached) => cached || caches.match("./index.html"))
            .then((cached) => cached || caches.match("./"))
            .then((cached) => cached || Response.error())
        )
    );
    return;
  }

  // 정적 자산: stale-while-revalidate (캐시 우선 응답 + 뒤에서 최신 버전 갱신)
  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          putInCache(request, response);
          return response;
        })
        .catch(() => cached || Response.error());
      return cached || network;
    })
  );
});
