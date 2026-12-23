'use strict';
// Service worker — mode invité hors-ligne.
//
// Principe : l'App NOUH-TECH doit s'ouvrir et se parcourir sans connexion,
// comme un invité qui consulte le catalogue. Les pages publiques visitées
// (services, accueil, galerie, FAQ…) sont mises en cache au premier passage
// en ligne, puis servies depuis le cache quand le réseau disparaît.
//
// Limites volontaires :
// - jamais d'interception de l'API (/api/), ni du panel (/admin), ni des
//   envois (POST, formulaires) : sans connexion, une demande ne peut pas
//   être envoyée, elle n'est jamais mise en file d'attente silencieusement ;
// - la page de demande et les pages liées à un identifiant client ne sont
//   pas précachées : hors-ligne, elles affichent le mode invité avec le
//   message « connexion requise pour envoyer » ;
// - les réponses privées ou d'erreur ne sont jamais mises en cache.

const CACHE = 'nts-guest-v7-1';

// Pages publiques précachées dès l'installation : la page d'ouverture de
// l'App et l'accueil doivent fonctionner même à la toute première ouverture
// hors-ligne après l'installation.
const SHELL = [
  '/offline/index.html',
  '/offline/offline.css',
  '/services1.html',
  '/services2.html',
  '/index.html',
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
  '/mentions-legales.html',
  '/politique-confidentialite.html'
]);

// Pages qui exigent le réseau : sans connexion, le mode invité explique
// qu'elles ne sont pas disponibles, au lieu d'une erreur du navigateur.
const ONLINE_ONLY_PAGES = new Set([
  '/demande.html',
  '/mes-demandes.html',
  '/suivre-ma-demande.html',
  '/merci.html',
  '/admin.html',
  '/admin-login.html'
]);

const STATIC_ASSET = /\.(?:css|js|webp|png|jpg|jpeg|svg|woff2)$/i;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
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

  // Jamais d'interception : envois, API, panel, autres origines.
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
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
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request, { ignoreSearch: true }))
    );
  }
});
