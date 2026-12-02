// Service worker des applis installables (gestion, proposer, vie scolaire).
// Toujours le réseau d'abord (pour avoir la dernière version) ; la copie gardée ne sert que hors connexion.
const CACHE = 'hall-mexique-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;   // le script Google passe en direct
  e.respondWith(
    fetch(r, { cache: 'no-store' })
      .then((res) => { if (res.ok) { const c = res.clone(); caches.open(CACHE).then((k) => k.put(r, c)); } return res; })
      .catch(() => caches.match(r, { ignoreSearch: r.mode === 'navigate' }))
  );
});
