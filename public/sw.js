'use strict';
// Service worker — mode invité hors-ligne.
//
// Principe : l'App NOUH-TECH doit s'ouvrir et se parcourir sans connexion,
// comme un invité qui consulte le catalogue. Les pages FAQ, réalisations,
// galerie, services et leurs données publiques sont préchargées ou mises en
// cache après une première visite, puis servies sans réseau.
//
// Limites volontaires :
// - aucune donnée privée n'est mise en cache par le service worker ; les
//   demandes en attente sont conservées séparément dans IndexedDB sur l'appareil ;
// - les envois sont synchronisés dès le retour du réseau, sans réponse API en cache ;
// - les réponses privées ou d'erreur ne sont jamais mises en cache.

importScripts('/js/offline-requests.js');

const CACHE = 'nts-guest-v10-offline-requests';

// Pages publiques précachées dès l'installation : la page d'ouverture de
// l'App et l'accueil doivent fonctionner même à la toute première ouverture
// hors-ligne après l'installation.
const SHELL = [
  '/offline/index.html',
  '/offline/offline.css',
  '/services1.html',
  '/services2.html',
  '/demande.html',
  '/mes-demandes.html',
  '/index.html',
  '/faq.html',
  '/realisations.html',
  '/galerie.html',
  '/js/services.js',
  '/js/services.js?v=2',
  '/js/request-form.js',
  '/js/requests.js',
  '/js/offline-requests.js',
  '/js/app.js?v=6.3-dark1',
  '/js/gallery.js',
  '/js/v611.js?v=6.2-bento1',
  '/assets/v611-motion.js',
  '/js/consent.js',
  '/css/style.css?v=6.4-admin2',
  '/css/public-refresh.css?v=4',
  '/images/antenne-parabolique-bg.webp',
  '/logo-192.png',
  '/logo-512.png',
  '/logo.webp'
];

// Pages publiques de consultation : mises en cache après la première visite
// en ligne, puis servies hors-ligne en lecture seule.
const GUEST_PAGES = new Set([
  '/',
  '/index.html',
  '/services1.html',
  '/services2.html',
  '/realisations.html',
  '/comment-ca-marche.html',
  '/faq.html',
  '/zones-intervention.html',
  '/ressources.html',
  '/a-propos.html',
  '/galerie.html',
  '/contact.html',
  '/demande.html',
  '/mes-demandes.html',
  '/mentions-legales.html',
  '/politique-confidentialite.html'
]);

// Pages qui exigent le réseau : sans connexion, le mode invité explique
// qu'elles ne sont pas disponibles, au lieu d'une erreur du navigateur.
const ONLINE_ONLY_PAGES = new Set([
  '/suivre-ma-demande.html',
  '/merci.html',
  '/admin.html',
  '/admin-login.html'
]);

const STATIC_ASSET = /\.(?:css|js|webp|png|jpg|jpeg|svg|woff2)$/i;

async function syncOfflineRequests() {
  return self.NTSOfflineRequests.flushPending(async (payload, submissionId) => {
    const csrfResponse = await fetch('/api/csrf', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (!csrfResponse.ok) throw new Error('Impossible de préparer la synchronisation.');
    const { csrfToken } = await csrfResponse.json();
    const response = await fetch('/api/requests', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      body: JSON.stringify({ ...payload, submissionId })
    });
    let data = null;
    try { data = await response.json(); } catch (_) {}
    if (!response.ok) {
      const error = new Error(data?.error || data?.message || 'Une erreur est survenue.');
      error.status = response.status;
      throw error;
    }
    return data;
  });
}

self.addEventListener('sync', (event) => {
  if (event.tag === 'nts-request-sync') event.waitUntil(syncOfflineRequests());
});

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(async (cache) => {
        await Promise.allSettled([cache.add('/api/gallery'), cache.add('/api/services')]);
        try {
          const response = await fetch('/api/gallery');
          if (!response.ok) return;
          await cache.put('/api/gallery', response.clone());
          const gallery = await response.json();
          const photos = (Array.isArray(gallery.photos) ? gallery.photos : []).slice(0, 8);
          await Promise.allSettled(photos.map(async (photo) => {
            if (typeof photo.url !== 'string' || !photo.url.startsWith('/media/gallery/')) return;
            const image = await fetch(photo.url);
            const size = Number(image.headers.get('content-length') || 0);
            if (image.ok && size > 0 && size <= 2621440) await cache.put(photo.url, image);
          }));
        } catch (_) {}
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function guestFallback(pathname) {
  const page = encodeURIComponent(pathname);
  return caches.match(`/offline/index.html?from=${page}`).then((cached) => cached || caches.match('/offline/index.html'));
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // Aucune mutation ni donnée privée n'est mise en cache. Catalogue et galerie sont publics.
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname === '/api/services' || url.pathname === '/api/gallery') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => (await caches.match(request)) || new Response(JSON.stringify({ error: 'Contenu hors ligne indisponible.' }), {
          status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8' }
        }))
    );
    return;
  }
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin')) return;

  if (request.mode === 'navigate') {
    const pathname = url.pathname === '' ? '/' : url.pathname;

    // Pages en ligne uniquement : hors-ligne, mode invité explicatif.
    if (ONLINE_ONLY_PAGES.has(pathname)) {
      event.respondWith(
        fetch(request).catch(() => guestFallback(pathname))
      );
      return;
    }

    // Pages publiques de consultation : réseau d'abord (contenu à jour),
    // puis cache hors-ligne (mode invité), puis page invité générique.
    if (GUEST_PAGES.has(pathname)) {
      event.respondWith(
        fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(async () => {
            const cached = await caches.match(request, { ignoreSearch: true });
            return cached || guestFallback(pathname);
          })
      );
      return;
    }
    return;
  }

  // Ressources statiques (CSS, JS, images) : réseau d'abord, cache ensuite.
  if (STATIC_ASSET.test(url.pathname)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const isGalleryImage = url.pathname.startsWith('/media/gallery/') && /\.(?:jpg|jpeg|png|webp)$/i.test(url.pathname);
          const size = Number(response.headers.get('content-length') || 0);
          if (response.ok && (!isGalleryImage || (size > 0 && size <= 2621440))) {
            const copy = response.clone();
            caches.open(CACHE).then(async (cache) => {
              await cache.put(request, copy);
              if (isGalleryImage) {
                const mediaKeys = (await cache.keys()).filter((key) => new URL(key.url).pathname.startsWith('/media/gallery/'));
                while (mediaKeys.length > 50) await cache.delete(mediaKeys.shift());
              }
            });
          }
          return response;
        })
        .catch(() => caches.match(request, { ignoreSearch: true }))
    );
  }
});
