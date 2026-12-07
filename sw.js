// Lets the phone install Desk Display as an app, and still open it with a weak connection.
// The page's own files: network first, saved copy if offline. Everything else (scores,
// weather, Spotify, logos) passes straight through.
const CACHE = 'desk-display-v2';
const SHELL = ['./', 'index.html', 'styles.css', 'icons.js', 'sports.js', 'data.js', 'spotify.js', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'teams.json'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./')))
  );
});
