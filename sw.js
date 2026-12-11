const CACHE = 'rovno-shell-v3';
const shellFiles = [
  './', './index.html', './style.css', './app.js', './finance.js',
  './manifest.webmanifest', './icon-192.png', './icon-512.png', './InterVariable.woff2'
];
const shell = new Set(shellFiles.map(file => new URL(file, self.registration.scope).href));

self.addEventListener('install', event => {
  const requests = shellFiles.map(file => new Request(file, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(requests)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('rovno-shell-') && key !== CACHE)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (event.request.mode === 'navigate' &&
      [self.registration.scope, new URL('./index.html', self.registration.scope).href]
        .includes(url.origin + url.pathname)) {
    event.respondWith(caches.open(CACHE).then(cache => cache.match('./')));
  } else if (shell.has(url.href)) {
    event.respondWith(caches.open(CACHE).then(cache => cache.match(url.href)));
  }
});
