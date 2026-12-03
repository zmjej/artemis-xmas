// 离线缓存：首次打开时把页面与 3D 素材（.spz / .glb / 贴图）落到手机本地，
// 之后断网或电脑关机也能直接开，不用再下 15MB。
const CACHE = 'artemis-christmas-v1';
const SHELL = ['./', './index.html', './manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // 逐个塞，单个失败不影响整体安装
      await Promise.all(SHELL.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {})));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
      await self.clients.claim();
    })(),
  );
});

const lookup = async (request) => {
  const cache = await caches.open(CACHE);
  return (
    (await cache.match(request, { ignoreVary: true })) ||
    (await cache.match(request.url, { ignoreVary: true })) ||
    null
  );
};

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Range 请求（分段拉取大文件）不缓存，避免把半截响应当成完整文件
  if (request.headers.has('range')) return;

  if (request.mode === 'navigate') {
    // 页面本身走「网络优先」，保证能拿到新版本；断网 / 源站挂了 / 502 都回落到缓存
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        try {
          const response = await fetch(request);
          if (response && response.ok) {
            cache.put(request, response.clone());
            return response;
          }
          const cached = (await lookup(request)) || (await cache.match('./index.html', { ignoreVary: true }));
          return cached || response;
        } catch {
          const cached = (await lookup(request)) || (await cache.match('./index.html', { ignoreVary: true }));
          if (cached) return cached;
          throw new Error('offline and nothing cached');
        }
      })(),
    );
    return;
  }

  // 素材、脚本、贴图一律缓存优先：命中就本地出，不再走网络
  event.respondWith(
    (async () => {
      const cached = await lookup(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response && response.status === 200 && response.type === 'basic') {
        const cache = await caches.open(CACHE);
        cache.put(request, response.clone());
      }
      return response;
    })(),
  );
});
