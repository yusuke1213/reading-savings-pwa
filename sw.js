// Service Worker: アプリ本体をキャッシュしてオフラインでも起動できるようにする。
//
// 【更新の手順】ファイルを変更して公開するときは VERSION を上げる（js/version.js も同じ値に）。
//   → sw.js の中身が変わるのでブラウザが新しい SW をインストール
//   → 新しいキャッシュ rs-shell-<VERSION> に最新ファイルを取得（HTTP キャッシュを使わない）
//   → 画面に「新しいバージョンがあります［更新］」→ 押すと切り替わって再読み込み
//   → 古い rs-shell-* は削除
const VERSION = "1.6.0";
const SHELL_CACHE = `rs-shell-${VERSION}`;
const CDN_CACHE = "rs-cdn-v1"; // バージョン付き URL（中身が変わらない）なので版をまたいで使い回す
const COVER_CACHE = "rs-covers-v1";
const MAX_COVERS = 300;

// アプリ本体。ファイルを追加したらここにも足す（tests/pwa.test.mjs で漏れを検出）
const SHELL_FILES = [
  "./",
  "index.html",
  "style.css",
  "app.js",
  "manifest.json",
  "js/ai.js",
  "js/backup.js",
  "js/db.js",
  "js/icons.js",
  "js/lookup.js",
  "js/model.js",
  "js/pwa.js",
  "js/scanner.js",
  "js/stats.js",
  "js/ui.js",
  "js/version.js",
  "js/views/book-form.js",
  "js/views/bookshelf.js",
  "js/views/charts.js",
  "js/views/dashboard.js",
  "js/views/detail.js",
  "js/views/librarian.js",
  "js/views/passbook.js",
  "js/views/rec-detail.js",
  "js/views/register.js",
  "js/views/scan-view.js",
  "js/views/settings.js",
  "icons/apple-touch-icon.png",
  "icons/favicon-32.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
];

const CDN_HOSTS = ["cdn.jsdelivr.net"];
const COVER_HOSTS = ["img.hanmoto.com"]; // CORS 対応なので、容量を正しく数えられる形でキャッシュできる

/* ---------- install / activate ---------- */

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_FILES.map((url) => new Request(url, { cache: "reload" })))),
  );
  // skipWaiting はしない。画面の「更新」ボタンで切り替える（使用中に中身が入れ替わらないように）
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([SHELL_CACHE, CDN_CACHE, COVER_CACHE]);
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith("rs-") && !keep.has(n)).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
  if (event.data?.type === "GET_VERSION") event.ports[0]?.postMessage(VERSION);
});

/* ---------- fetch ---------- */

async function fromShell(request) {
  const cache = await caches.open(SHELL_CACHE);
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;
  // 画面遷移（#passbook など）は index.html を返す
  if (request.mode === "navigate") {
    const index = await cache.match("index.html");
    if (index) return index;
  }
  return fetch(request);
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

async function trimCovers(cache) {
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_COVERS)).map((k) => cache.delete(k)));
}

/** 表紙: キャッシュがあれば即返し、裏で取り直す（stale-while-revalidate）。404（表紙なし）はキャッシュしない */
async function cover(request) {
  const cache = await caches.open(COVER_CACHE);
  const hit = await cache.match(request.url);
  const refresh = fetch(request.url, { mode: "cors", credentials: "omit" })
    .then(async (res) => {
      if (res.ok) {
        await cache.put(request.url, res.clone());
        trimCovers(cache);
      }
      return res;
    })
    .catch(() => null);
  if (hit) return hit;
  return (await refresh) || fetch(request); // CORS で取れなければ通常の読み込みに任せる
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin === self.location.origin) return event.respondWith(fromShell(request));
  if (CDN_HOSTS.includes(url.hostname)) return event.respondWith(cacheFirst(request, CDN_CACHE));
  if (COVER_HOSTS.includes(url.hostname)) return event.respondWith(cover(request));
  // openBD / Google Books の API などはキャッシュせず、そのままネットワークへ
});
