(() => {
  'use strict';

  // Écran de démarrage local : ne jamais afficher la page technique du fournisseur pendant le chargement.
  const bootSplash = document.createElement('div');
  bootSplash.id = 'nt-boot-splash';
  bootSplash.setAttribute('role', 'status');
  bootSplash.setAttribute('aria-label', 'Chargement de NOUH-TECH SERVICE');
  bootSplash.innerHTML = '<img src="/logo.webp" alt="NOUH-TECH SERVICE">';
  if (document.body) document.body.prepend(bootSplash);
  else document.addEventListener('DOMContentLoaded', () => document.body?.prepend(bootSplash), { once: true });
  const dismissBootSplash = () => {
    bootSplash.classList.add('is-ready');
    window.setTimeout(() => bootSplash.remove(), 260);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', dismissBootSplash, { once: true });
  else dismissBootSplash();
  let csrfToken = null;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  async function getCsrf(force = false) {
    if (csrfToken && !force) return csrfToken;
    const response = await fetch('/api/csrf', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error('Impossible d’initialiser la sécurité du formulaire.');
    csrfToken = (await response.json()).csrfToken;
    return csrfToken;
  }

  async function api(url, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const headers = { Accept: 'application/json', ...(options.headers || {}) };
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) headers['X-CSRF-Token'] = await getCsrf();
    let response = await fetch(url, { credentials: 'same-origin', ...options, headers });
    if (response.status === 403 && headers['X-CSRF-Token']) {
      csrfToken = null;
      headers['X-CSRF-Token'] = await getCsrf(true);
      response = await fetch(url, { credentials: 'same-origin', ...options, headers });
    }
    let data = null;
    try { data = await response.json(); } catch (_) {}
    if (!response.ok) {
      const error = new Error(data?.error || data?.message || 'Une erreur est survenue.');
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function popup({ type = 'info', title = 'Information', message = '', reference = '', actions = [] } = {}) {
    $('#nt-popup-root')?.remove();
    const root = document.createElement('div');
    root.id = 'nt-popup-root';
    root.className = 'nt-popup-backdrop';
    root.setAttribute('role', 'presentation');
    const card = document.createElement('section');
    card.className = 'nt-popup';
    card.setAttribute('role', type === 'error' ? 'alertdialog' : 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'nt-popup-title');
    const safe = (value) => String(value || '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
    const icon = { success: '✓', error: '!', info: 'i', loading: '…' }[type] || 'i';
    card.innerHTML = `<button class="nt-popup-close" type="button" aria-label="Fermer">×</button><div class="nt-popup-icon nt-popup-${safe(type)}" aria-hidden="true">${icon}</div><span class="eyebrow">NOUH-TECH SERVICE</span><h2 id="nt-popup-title">${safe(title)}</h2><p>${safe(message)}</p>${reference ? `<div class="nt-popup-reference"><span>Référence</span><strong>${safe(reference)}</strong></div>` : ''}<div class="nt-popup-actions"></div>`;
    root.appendChild(card);
    document.body.appendChild(root);
    const close = () => root.remove();
    $('.nt-popup-close', card).addEventListener('click', close);
    const actionBox = $('.nt-popup-actions', card);
    (actions || []).forEach((action) => {
      const link = document.createElement('a');
      link.className = `btn ${action.primary ? 'btn-primary' : 'btn-secondary'}`;
      link.href = action.href || '#';
      link.textContent = action.label || 'Continuer';
      actionBox.appendChild(link);
    });
    root.addEventListener('click', (event) => { if (event.target === root) close(); });
    document.addEventListener('keydown', function onEscape(event) {
      if (event.key === 'Escape') { close(); document.removeEventListener('keydown', onEscape); }
    });
    $('.nt-popup-close', card).focus();
  }

  window.NT = Object.freeze({ api, getCsrf, popup });

  window.NTSOfflineRequestsReady = new Promise((resolve, reject) => {
    if (window.NTSOfflineRequests) { resolve(window.NTSOfflineRequests); return; }
    const script = document.createElement('script');
    script.src = '/js/offline-requests.js';
    script.onload = () => resolve(window.NTSOfflineRequests);
    script.onerror = () => reject(new Error('Le stockage des demandes hors-ligne n’a pas pu être chargé.'));
    document.head.appendChild(script);
  }).then((storage) => {
    const send = (payload, submissionId) => api('/api/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, submissionId })
    });
    const syncQueued = async () => {
      if (!navigator.onLine) return;
      try {
        const result = await storage.flushPending(send);
        if (result.completed.length) window.dispatchEvent(new CustomEvent('nts:requests-synced', { detail: result }));
      } catch (error) {
        if (!error.syncPending) console.error('[OFFLINE REQUESTS]', error.message);
      }
    };
    window.addEventListener('online', syncQueued);
    if (navigator.onLine) syncQueued();
    return storage;
  });

  const iconPaths = {
    home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
    services: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 9h8M8 13h5M8 17h8"/>',
    request: '<path d="M12 5v14M5 12h14"/><circle cx="12" cy="12" r="9"/>',
    profile: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3 6 1 1 2-2m-3 7 1 1 2-2m-3 7 1 1 2-2"/>',
    route: '<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h3a3 3 0 0 0 3-3V9a3 3 0 0 1 3-3"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="m21 15-5-5L5 20"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9a2.5 2.5 0 1 1 4.5 1.5c-.9 1.1-2.1 1.3-2.1 3M12 17.5h.01"/>',
    pin: '<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
    book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22z"/><path d="M4 5v17M8 7h8M8 11h8"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5h.01"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    login: '<path d="M10 17l5-5-5-5M15 12H3"/><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/>',
    shield: '<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/>',
    logout: '<path d="M10 17l5-5-5-5M15 12H3"/><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.7 6.8-4.4m-6.8 7 6.8 4.4"/>',
    close: '<path d="m18 6-12 12M6 6l12 12"/>',
    sparkle: '<path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-2-5.8L4 11l6-2.2L12 3Z"/><path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"/>',
  };

  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '21');
    svg.setAttribute('height', '21');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = iconPaths[name] || iconPaths.info;
    return svg;
  }

  const navigation = [
    { label: 'Accueil', href: '/index.html', icon: 'home', group: 'main' },
    { label: 'Services', href: '/services1.html', icon: 'services', group: 'main' },
    { label: 'Demande de service', href: '/demande.html', icon: 'request', group: 'main' },
    { label: 'Mes demandes', href: '/mes-demandes.html', icon: 'list', group: 'account' },
    { label: 'Suivre une demande', href: '/suivre-ma-demande.html', icon: 'route', group: 'account' },
    { label: 'Galerie', href: '/galerie.html', icon: 'image', group: 'discover' },
    { label: 'Réalisations', href: '/realisations.html', icon: 'image', group: 'discover' },
    { label: 'Comment ça marche', href: '/comment-ca-marche.html', icon: 'help', group: 'discover' },
    { label: 'FAQ', href: '/faq.html', icon: 'help', group: 'discover' },
    { label: 'Zones d’intervention', href: '/zones-intervention.html', icon: 'pin', group: 'discover' },
    { label: 'Ressources', href: '/ressources.html', icon: 'book', group: 'discover' },
    { label: 'À propos', href: '/a-propos.html', icon: 'info', group: 'discover' },
    { label: 'Contact', href: '/contact.html', icon: 'mail', group: 'discover' },
    { label: 'Panel administratif', href: '/admin.html', icon: 'shield', group: 'account' }
  ];

  const pageTitle = () => {
    const path = location.pathname.replace(/\/$/, '') || '/index.html';
    const item = navigation.find((entry) => entry.href === path || (entry.label === 'Services' && ['/services1.html', '/services2.html'].includes(path)));
    return item?.label || document.title.split('—')[0].trim() || 'Espace NOUH-TECH';
  };

  function isActive(item) {
    const path = location.pathname.replace(/\/$/, '') || '/index.html';
    if (item.href === '/index.html') return path === '/index.html' || path === '/';
    if (item.href === '/services1.html') return ['/services1.html', '/services2.html'].includes(path);
    if (item.href === '/demande.html') return path === '/demande.html';
    return path === item.href;
  }

  function makeNavLink(item, className) {
    const link = document.createElement('a');
    link.href = item.href;
    link.className = `${className} ${item.auth || ''}`.trim();
    link.setAttribute('aria-label', item.label);
    link.setAttribute('data-tooltip', item.label);
    link.title = item.label;
    if (className === 'nt-mobile-link') {
      const iconWrap = document.createElement('span');
      iconWrap.className = 'nt-mobile-icon';
      iconWrap.appendChild(icon(item.icon));
      const label = document.createElement('span');
      label.textContent = item.label === 'Demande de service' ? 'Demandes' : item.label;
      link.append(iconWrap, label);
    } else {
      link.appendChild(icon(item.icon));
    }
    if (isActive(item)) {
      link.classList.add('is-active');
      link.setAttribute('aria-current', 'page');
    }
    return link;
  }

  function buildNavigation() {
    const authPage = document.body.classList.contains('nt-auth-page') || Boolean($('.auth-wrapper'));
    const isDocument = location.pathname === '/document.html';
    document.body.classList.add('nt-v61-page');
    if (authPage) document.body.classList.add('nt-auth-page');
    if (isDocument) document.body.classList.add('nt-document-page');

    // Le shell V6.1 est désormais rendu directement dans le HTML. L'ancien header
    // est uniquement conservé comme compatibilité source puis retiré ici.
    $$('.navbar').forEach((header) => header.remove());

    // Le menu « Plus » reste dynamique : il n'est construit que sur les pages
    // qui exposent la barre mobile, sans retarder le premier rendu de navigation.
    const mobile = $('.nt-mobile-nav');
    const moreButton = $('.nt-more-trigger', mobile || document);
    if (!mobile || !moreButton || authPage || isDocument) return;

    const layer = document.createElement('div');
    layer.className = 'nt-more-layer';
    layer.hidden = true;
    layer.innerHTML = '<section class="nt-more-panel" role="dialog" aria-modal="true" aria-labelledby="nt-more-title"><header class="nt-more-header"><div><span class="eyebrow">NOUH-TECH SERVICE</span><h2 id="nt-more-title">Toute la navigation</h2></div><button class="nt-more-close" type="button" aria-label="Fermer la navigation"></button></header><nav class="nt-more-grid" aria-label="Toutes les pages"></nav></section>';
    $('.nt-more-close', layer).appendChild(icon('close'));
    const moreGrid = $('.nt-more-grid', layer);
    navigation.forEach((item) => {
      const link = document.createElement('a');
      link.href = item.href;
      link.className = `nt-more-link ${item.auth || ''}`.trim();
      if (item.auth && /user-only|admin-only/.test(item.auth)) link.hidden = true;
      if (item.auth === 'guest-only') link.dataset.sessionVisibility = 'guest';
      if (isActive(item)) link.setAttribute('aria-current', 'page');
      link.appendChild(icon(item.icon));
      const label = document.createElement('span');
      label.textContent = item.label;
      link.appendChild(label);
      moreGrid.appendChild(link);
    });
    const shareButton = document.createElement('button');
    shareButton.type = 'button';
    shareButton.className = 'nt-more-link nt-share-app';
    shareButton.append(icon('share'), Object.assign(document.createElement('span'), { textContent: 'Partager l’application' }));
    moreGrid.appendChild(shareButton);
    shareButton.addEventListener('click', async () => {
      const url = new URL('/services1.html', location.origin).href;
      const title = 'NOUH-TECH SERVICE';
      const text = 'Découvrez l’application NOUH-TECH SERVICE et ses prestations.';
      if (navigator.share) {
        try {
          await navigator.share({ title, text, url });
          return;
        } catch (error) {
          if (error.name === 'AbortError') return;
        }
      }
      const message = `${text} ${url}`;
      window.NT?.popup({
        title: 'Partager l’application',
        message: 'Choisissez comment envoyer le lien de l’application.',
        actions: [
          { label: 'WhatsApp', href: `https://wa.me/?text=${encodeURIComponent(message)}`, primary: true },
          { label: 'Telegram', href: `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}` },
          { label: 'E-mail', href: `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(message)}` }
        ]
      });
    });
    const closeMore = () => {
      layer.hidden = true;
      document.body.classList.remove('nt-menu-open');
      moreButton.setAttribute('aria-expanded', 'false');
      moreButton.focus();
    };
    moreButton.addEventListener('click', () => {
      layer.hidden = false;
      document.body.classList.add('nt-menu-open');
      moreButton.setAttribute('aria-expanded', 'true');
      $('.nt-more-close', layer).focus();
    });
    $('.nt-more-close', layer).addEventListener('click', closeMore);
    layer.addEventListener('click', (event) => { if (event.target === layer) closeMore(); });
    layer.addEventListener('keydown', (event) => {
      if (event.key === 'Tab') {
        const focusable = $$('a:not([hidden]),button:not([hidden])', layer).filter((element) => !element.hasAttribute('disabled') && element.getClientRects().length);
        if (!focusable.length) return;
        const first = focusable[0], last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    });
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !layer.hidden) closeMore(); });
    document.body.appendChild(layer);
  }

  async function handleLogout(event) {
    event.preventDefault();
    try { await api('/api/auth/logout', { method: 'POST' }); } catch (_) {}
    finally {
      try { ['nt-accent', 'nt-intro-seen'].forEach((key) => localStorage.removeItem(key)); } catch (_) {}
      location.href = '/index.html';
    }
  }

  function initLogout() {
    $$('.logout-link').forEach((link) => link.addEventListener('click', handleLogout));
  }

  // Plus de comptes clients : seul le panel administratif demande une connexion.
  function refreshSessionUI() { document.body.dataset.authenticated = 'false'; }

  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));

  document.addEventListener('DOMContentLoaded', () => {
    buildNavigation();
    initLogout();
    refreshSessionUI();
  });
})();
