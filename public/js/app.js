(() => {
  'use strict';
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
    if (!response.ok) throw new Error(data?.error || data?.message || 'Une erreur est survenue.');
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
    close: '<path d="m18 6-12 12M6 6l12 12"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>',
    sparkle: '<path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-2-5.8L4 11l6-2.2L12 3Z"/><path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"/>',
    moon: '<path d="M20.5 14A8.5 8.5 0 0 1 10 3.5 8.5 8.5 0 1 0 20.5 14Z"/>'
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

  function createThemeSwitcher() {
    const wrap = document.createElement('div');
    wrap.className = 'nt-theme-switcher';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'nt-theme-toggle';
    toggle.setAttribute('aria-haspopup', 'true');
    toggle.setAttribute('aria-controls', 'nt-theme-menu');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Choisir le thème d’affichage');
    const current = document.documentElement.dataset.theme || 'aurora';
    toggle.appendChild(icon(current === 'dark' ? 'moon' : 'sparkle'));
    const toggleLabel = document.createElement('span');
    toggleLabel.className = 'nt-theme-toggle-label';
    toggleLabel.textContent = `Thème : ${themeLabel(current)}`;
    toggle.appendChild(toggleLabel);

    const menu = document.createElement('div');
    menu.id = 'nt-theme-menu';
    menu.className = 'nt-theme-menu';
    menu.setAttribute('role', 'radiogroup');
    menu.hidden = true;
    menu.setAttribute('aria-label', 'Thèmes disponibles');
    const options = [
      { value: 'aurora', label: 'Stylé', detail: 'Identité Aurora', glyph: 'sparkle' },
      { value: 'dark', label: 'Sombre', detail: 'Contraste nocturne', glyph: 'moon' }
    ];
    options.forEach((option) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'nt-theme-option';
      button.dataset.theme = option.value;
      button.setAttribute('role', 'radio');
      button.setAttribute('aria-checked', String(option.value === current));
      button.appendChild(icon(option.glyph));
      const copy = document.createElement('span');
      copy.className = 'nt-theme-option-copy';
      const name = document.createElement('strong');
      name.textContent = option.label;
      const detail = document.createElement('small');
      detail.textContent = option.detail;
      copy.append(name, detail);
      button.appendChild(copy);
      const check = document.createElement('span');
      check.className = 'nt-theme-check';
      check.textContent = '✓';
      check.setAttribute('aria-hidden', 'true');
      button.appendChild(check);
      button.addEventListener('click', () => {
        applyTheme(option.value, true);
        toggleLabel.textContent = `Thème : ${themeLabel(option.value)}`;
        toggle.replaceChildren(icon(option.glyph), toggleLabel);
        $$('.nt-theme-option', menu).forEach((candidate) => candidate.setAttribute('aria-checked', String(candidate.dataset.theme === option.value)));
        menu.hidden = true;
        toggle.setAttribute('aria-expanded', 'false');
        toggle.focus();
      });
      menu.appendChild(button);
    });
    const positionMenu = () => {
      const rect = toggle.getBoundingClientRect();
      const mobile = window.matchMedia('(max-width: 640px)').matches;
      const margin = 14;
      menu.style.position = 'fixed';
      menu.style.top = `${Math.max(8, Math.round(rect.bottom + 10))}px`;
      menu.style.boxSizing = 'border-box';
      if (mobile) {
        menu.style.left = '50%';
        menu.style.right = 'auto';
        menu.style.width = `min(390px, calc(100vw - ${margin * 2}px))`;
        menu.style.maxWidth = `calc(100vw - ${margin * 2}px)`;
        menu.style.transform = 'translateX(-50%)';
      } else {
        menu.style.left = 'auto';
        menu.style.right = `${Math.max(margin, Math.round(window.innerWidth - rect.right))}px`;
        menu.style.width = '270px';
        menu.style.maxWidth = `calc(100vw - ${margin * 2}px)`;
        menu.style.transform = 'none';
      }
    };
    const repositionMenu = () => { if (!menu.hidden) positionMenu(); };
    window.addEventListener('resize', repositionMenu, { passive: true });
    window.addEventListener('scroll', repositionMenu, { passive: true, capture: true });
    toggle.addEventListener('click', () => {
      const open = menu.hidden;
      if (open) positionMenu();
      menu.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      if (open) $('.nt-theme-option[aria-checked="true"]', menu)?.focus();
    });
    document.addEventListener('click', (event) => {
      if (!wrap.contains(event.target) && !menu.contains(event.target)) {
        menu.hidden = true;
        toggle.setAttribute('aria-expanded', 'false');
      }
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !menu.hidden) {
        menu.hidden = true;
        toggle.setAttribute('aria-expanded', 'false');
        toggle.focus();
      }
    });
    wrap.append(toggle);
    document.body.appendChild(menu);
    return wrap;
  }

  function themeLabel(theme) {
    return ({ aurora: 'Stylé', dark: 'Sombre' })[theme] || 'Stylé';
  }

  function applyTheme(theme, persist = false) {
    const allowed = ['aurora', 'dark'];
    const selected = allowed.includes(theme) ? theme : 'aurora';
    document.documentElement.dataset.theme = selected;
    document.documentElement.style.colorScheme = 'dark';
    const color = ({ aurora: '#071411', dark: '#111418' })[selected];
    $$('meta[name="theme-color"]').forEach((meta) => meta.setAttribute('content', color));
    if (persist) {
      try { localStorage.setItem('nt-theme', selected); } catch (_) { /* Fonctionne sans persistance si le stockage est bloqué. */ }
    }
    document.dispatchEvent(new CustomEvent('nt:themechange', { detail: { theme: selected } }));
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

    const themeSlot = $('[data-nt-theme-slot]');
    if (themeSlot) themeSlot.replaceWith(createThemeSwitcher());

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
      try { ['nt-theme', 'nt-accent', 'nt-intro-seen'].forEach((key) => localStorage.removeItem(key)); } catch (_) {}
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
    applyTheme(document.documentElement.dataset.theme || 'aurora');
    buildNavigation();
    initLogout();
    refreshSessionUI();
  });
})();
