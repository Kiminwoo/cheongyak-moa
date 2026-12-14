// 버전 변경 시 화면 캐시만 교체합니다. API·개인정보는 절대 캐시하지 않습니다.
// 빌드할 때 __BUILD_ID__를 화면 코드 해시로 바꿔, 배포마다 브라우저가 새 버전을 감지하게 합니다.
const CACHE_PREFIX = 'cheongyak-moa-shell-';
const CACHE_NAME = CACHE_PREFIX + 'react-__BUILD_ID__';
const SHELL = [
  '/',
  '/app.js',
  '/style.css',
  '/responsive.css',
  '/favicon.svg',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/maskable-512.png',
  '/icons/apple-touch-icon.png',
];
const ALLOWED = new Set(SHELL);
self.addEventListener('install', (event) => {
  // 파일 하나가 실패해도 설치는 끝나게 합니다. 설치가 실패하면 알림을 켤 수 없습니다.
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          SHELL.map((path) =>
            fetch(path, { cache: 'no-store' }).then((response) =>
              response.ok ? cache.put(path, response) : undefined,
            ),
          ),
        ),
      )
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    !ALLOWED.has(url.pathname)
  )
    return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(url.pathname, copy)));
        }
        return response;
      })
      .catch(
        async () =>
          (await caches.match(url.pathname)) ||
          new Response('화면 파일을 불러올 수 없습니다. 서버 연결 후 다시 시도하세요.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          }),
      ),
  );
});

// 새 공고 알림. 이 서비스 안의 경로만 열고, 알림 내용은 화면에 보여줄 문구만 사용합니다.
const safePath = (value) => {
  try {
    const url = new URL(typeof value === 'string' ? value : '/', self.location.origin);
    return url.origin === self.location.origin ? url.pathname + url.search : '/';
  } catch {
    return '/';
  }
};
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const text = (value, fallback) => (typeof value === 'string' && value ? value : fallback);
  event.waitUntil(
    self.registration.showNotification(text(data.title, '청약모아'), {
      body: text(data.body, '새 청약 공고가 올라왔어요.'),
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: text(data.tag, 'new-notices'),
      lang: 'ko-KR',
      data: { url: safePath(data.url) },
    }),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = safePath(event.notification.data && event.notification.data.url);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
      if (open && 'navigate' in open)
        return open
          .navigate(path)
          .then((client) => (client || open).focus())
          .catch(() => self.clients.openWindow(path));
      return self.clients.openWindow(path);
    }),
  );
});
