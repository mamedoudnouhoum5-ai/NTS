(() => {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const THEMES = new Set(['light', 'aurora', 'dark']);
  const DEFAULT_ACCENT = '#176b4e';
  const WIDGET_IDS = ['stat-users', 'stat-open-requests', 'stat-completed', 'stat-alerts', 'stat-revenue', 'client-total', 'client-open', 'client-completed', 'client-unread'];
  const state = { authenticated: false, admin: false, preferences: null, searchAbort: null, searchTimer: null, motion: null };

  function validAccent(value) { return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value); }
  function safeStorageGet(key) { try { return localStorage.getItem(key); } catch (_) { return null; } }
  function safeStorageSet(key, value) { try { localStorage.setItem(key, value); } catch (_) {} }

  function contrastText(hex) {
    const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const linear = rgb.map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
    const l = linear[0] * .2126 + linear[1] * .7152 + linear[2] * .0722;
    const white = 1.05 / (l + .05);
    const black = (l + .05) / .05;
    return white >= black ? '#ffffff' : '#101712';
  }

  function applyAccent(value, persist = false) {
    const color = validAccent(value) ? value : DEFAULT_ACCENT;
    const root = document.documentElement;
    root.style.setProperty('--accent', color);
    root.style.setProperty('--accent-2', color);
    root.style.setProperty('--text-on-accent', contrastText(color));
    root.style.setProperty('--focus-ring', color);
    root.style.setProperty('--user-accent', color);
    if (persist) safeStorageSet('nt-accent', color);
    document.dispatchEvent(new CustomEvent('nt:accentchange', { detail: { accentColor: color } }));
  }

  async function persistPreferences(patch = {}) {
    const current = state.preferences || {};
    const next = {
      theme: document.documentElement.dataset.theme || 'light',
      accentColor: validAccent(safeStorageGet('nt-accent')) ? safeStorageGet('nt-accent') : DEFAULT_ACCENT,
      widgetLayout: current.widgetLayout || [],
      introSeen: Boolean(current.introSeen),
      ...patch
    };
    state.preferences = next;
    if (next.introSeen) safeStorageSet('nt-intro-seen', '1');
    if (!state.authenticated || !window.NT?.api) return;
    try {
      const result = await window.NT.api('/api/profile/preferences', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next)
      });
      if (result?.preferences) state.preferences = result.preferences;
    } catch (error) {
      console.warn('[V6.1.1] Préférences non synchronisées :', error.message);
    }
  }

  function addAccentPicker() {
    const topbar = $('.nt-topbar');
    if (!topbar || $('.nt-accent-control', topbar)) return;
    const wrap = document.createElement('label');
    wrap.className = 'nt-accent-control';
    wrap.title = 'Personnaliser la couleur d’accentuation';
    const text = document.createElement('span');
    text.textContent = 'Accent';
    const input = document.createElement('input');
    input.type = 'color';
    input.value = validAccent(safeStorageGet('nt-accent')) ? safeStorageGet('nt-accent') : DEFAULT_ACCENT;
    input.setAttribute('aria-label', 'Choisir la couleur d’accentuation');
    input.addEventListener('input', () => applyAccent(input.value, true));
    input.addEventListener('change', () => persistPreferences({ accentColor: input.value }));
    wrap.append(text, input);
    const searchButton = document.createElement('button');
    searchButton.type = 'button';
    searchButton.className = 'nt-search-trigger';
    searchButton.setAttribute('aria-label', 'Ouvrir la recherche avancée');
    searchButton.innerHTML = '<span aria-hidden="true">⌕</span><span class="nt-search-trigger-label">Rechercher</span><kbd>Ctrl K</kbd>';
    searchButton.addEventListener('click', openSearch);
    topbar.append(wrap, searchButton);
  }

  const searchIndex = [
    { title: 'Accueil', detail: 'Présentation de NOUH-TECH SERVICE', href: '/index.html', terms: 'home accueil' },
    { title: 'Services', detail: 'Tous les services informatiques et numériques', href: '/services1.html', terms: 'services informatique dépannage réseau' },
    { title: 'Installation et maintenance', detail: 'Paraboles, décodeurs et équipements', href: '/services2.html', terms: 'antenne parabole decodeur installation' },
    { title: 'Demande de service', detail: 'Déposer une nouvelle demande', href: '/demande.html', terms: 'demande intervention devis' },
    { title: 'Suivre une demande', detail: 'Consulter le statut avec une référence', href: '/suivre-ma-demande.html', terms: 'suivi référence tracking' },
    { title: 'Mes demandes', detail: 'Historique des demandes du compte', href: '/mes-demandes.html', terms: 'historique demandes client' },
    { title: 'Mon profil', detail: 'Coordonnées et préférences', href: '/profil.html', terms: 'profil compte paramètres' },
    { title: 'Réalisations', detail: 'Exemples de travaux', href: '/realisations.html', terms: 'portfolio galerie travaux' },
    { title: 'FAQ', detail: 'Questions fréquentes', href: '/faq.html', terms: 'aide questions' },
    { title: 'Contact', detail: 'Contacter NOUH-TECH SERVICE', href: '/contact.html', terms: 'contact téléphone email' }
  ];

  function openSearch() {
    let layer = $('#nt-command-layer');
    if (!layer) layer = createSearchLayer();
    layer.hidden = false;
    document.body.classList.add('nt-command-open');
    const input = $('input', layer);
    input.value = '';
    renderSearchResults('', layer);
    input.focus();
  }

  function createSearchLayer() {
    const layer = document.createElement('div');
    layer.id = 'nt-command-layer';
    layer.className = 'nt-command-layer';
    layer.hidden = true;
    const dialog = document.createElement('section');
    dialog.className = 'nt-command-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'nt-command-title');
    const heading = document.createElement('h2');
    heading.id = 'nt-command-title';
    heading.textContent = 'Recherche avancée';
    const input = document.createElement('input');
    input.type = 'search';
    input.className = 'input nt-command-input';
    input.placeholder = 'Rechercher une page, un service, une demande…';
    input.setAttribute('aria-label', 'Rechercher dans NOUH-TECH SERVICE');
    input.autocomplete = 'off';
    const hint = document.createElement('p');
    hint.className = 'nt-command-hint';
    hint.textContent = '↑ ↓ pour naviguer · Entrée pour ouvrir · Échap pour fermer';
    const results = document.createElement('div');
    results.className = 'nt-command-results';
    results.setAttribute('role', 'listbox');
    results.setAttribute('aria-label', 'Résultats de recherche');
    dialog.append(heading, input, results, hint);
    layer.appendChild(dialog);
    document.body.appendChild(layer);
    let active = 0;
    input.addEventListener('input', () => {
      active = 0;
      renderSearchResults(input.value, layer);
      clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(() => searchPrivateRecords(input.value, layer), 220);
    });
    dialog.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab') return;
      const focusable = $$('input, a[href], button:not([disabled])', dialog).filter((node) => !node.hidden);
      if (!focusable.length) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
    input.addEventListener('keydown', (event) => {
      const buttons = $$('.nt-command-result', results);
      if (event.key === 'ArrowDown' && buttons.length) { event.preventDefault(); active = (active + 1) % buttons.length; buttons[active].focus(); }
      if (event.key === 'ArrowUp' && buttons.length) { event.preventDefault(); active = (active - 1 + buttons.length) % buttons.length; buttons[active].focus(); }
      if (event.key === 'Escape') closeSearch(layer);
    });
    results.addEventListener('keydown', (event) => {
      const buttons = $$('.nt-command-result', results);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const current = buttons.indexOf(document.activeElement);
        const next = event.key === 'ArrowDown' ? (current + 1) % buttons.length : (current - 1 + buttons.length) % buttons.length;
        buttons[next]?.focus();
      }
      if (event.key === 'Escape') closeSearch(layer);
    });
    layer.addEventListener('click', (event) => { if (event.target === layer) closeSearch(layer); });
    return layer;
  }

  function closeSearch(layer = $('#nt-command-layer')) {
    if (!layer) return;
    layer.hidden = true;
    document.body.classList.remove('nt-command-open');
    $('.nt-search-trigger')?.focus();
  }

  function addSearchResult(container, title, detail, href, category = 'Navigation') {
    const link = document.createElement('a');
    link.className = 'nt-command-result';
    link.href = href;
    link.setAttribute('role', 'option');
    const main = document.createElement('span');
    main.className = 'nt-command-result-main';
    const strong = document.createElement('strong');
    strong.textContent = title;
    const small = document.createElement('small');
    small.textContent = detail;
    main.append(strong, small);
    const type = document.createElement('span');
    type.className = 'nt-command-category';
    type.textContent = category;
    link.append(main, type);
    container.appendChild(link);
  }

  function renderSearchResults(query, layer) {
    const results = $('.nt-command-results', layer);
    results.replaceChildren();
    const normalized = query.trim().toLocaleLowerCase('fr');
    const entries = [...searchIndex, ...(state.admin ? [{ title: 'Administration', detail: 'Tableau de bord et gestion', href: '/admin.html', terms: 'administration admin sécurité clients' }] : [])].filter((item) => !normalized || `${item.title} ${item.detail} ${item.terms}`.toLocaleLowerCase('fr').includes(normalized));
    entries.slice(0, 12).forEach((item) => addSearchResult(results, item.title, item.detail, item.href));
    if (state.admin) {
      const adminLink = searchIndex.find((item) => item.href === '/admin.html');
      if (!normalized && !adminLink) addSearchResult(results, 'Administration', 'Tableau de bord et gestion', '/admin.html', 'Commande');
    }
    if (!entries.length) {
      const empty = document.createElement('p');
      empty.className = 'nt-command-empty';
      empty.textContent = 'Aucun résultat local. Les données de votre compte seront recherchées si vous êtes connecté.';
      results.appendChild(empty);
    }
  }

  async function searchPrivateRecords(query, layer) {
    const term = query.trim();
    if (term.length < 2 || !state.authenticated || !window.NT?.api) return;
    if (state.searchAbort) state.searchAbort.abort();
    state.searchAbort = new AbortController();
    try {
      const endpoint = state.admin ? '/api/admin/search' : '/api/profile/search';
      const data = await window.NT.api(`${endpoint}?q=${encodeURIComponent(term)}`, { signal: state.searchAbort.signal });
      if (layer.hidden || $('.nt-command-input', layer).value.trim() !== term) return;
      const results = $('.nt-command-results', layer);
      const separator = document.createElement('p');
      separator.className = 'nt-command-section-label';
      separator.textContent = 'Résultats de votre espace';
      results.appendChild(separator);
      (data.requests || []).forEach((row) => addSearchResult(results, `Demande #${row.id}`, `${row.service} · ${row.city} · ${row.status}`, state.admin ? '/admin.html#requests-panel' : '/mes-demandes.html', 'Demande'));
      (data.users || []).forEach((row) => addSearchResult(results, row.username, row.city || 'Compte utilisateur', '/admin.html#users-panel', 'Client'));
      if (!(data.requests || []).length && !(data.users || []).length) {
        const empty = document.createElement('p');
        empty.className = 'nt-command-empty';
        empty.textContent = 'Aucun enregistrement correspondant.';
        results.appendChild(empty);
      }
    } catch (error) {
      if (error.name !== 'AbortError') console.warn('[V6.1.1] Recherche privée indisponible :', error.message);
    }
  }

  function installCounterObserver() {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const observed = new WeakMap();
    const format = (value) => Math.round(value).toLocaleString('fr-FR');
    const readValue = (text) => {
      const normalized = String(text).replace(/[\s\u00a0\u202f]/g, '').replace(/[^0-9-]/g, '');
      if (!normalized || normalized === '-') return null;
      const value = Number(normalized);
      return Number.isSafeInteger(value) ? value : null;
    };
    const animate = (element, target, sourceText) => {
      if (element.dataset.ntCounterRunning === '1') return;
      if (element.dataset.ntCounterSource === sourceText) return;
      const previous = Number.isSafeInteger(Number(element.dataset.ntCounterValue)) ? Number(element.dataset.ntCounterValue) : 0;
      element.dataset.ntCounterSource = sourceText;
      element.dataset.ntCounterValue = String(target);
      if (reducedMotion.matches || !Number.isFinite(previous) || previous === target) {
        element.textContent = format(target);
        return;
      }
      element.dataset.ntCounterRunning = '1';
      const started = performance.now();
      const duration = 820;
      const step = (now) => {
        const progress = Math.min(1, (now - started) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        element.textContent = format(previous + (target - previous) * eased);
        if (progress < 1) requestAnimationFrame(step);
        else {
          element.textContent = format(target);
          delete element.dataset.ntCounterRunning;
        }
      };
      requestAnimationFrame(step);
    };
    const inspect = (element) => {
      if (!(element instanceof Element) || !element.matches('.stat-number,[data-nt-counter]')) return;
      if (element.dataset.ntCounterRunning === '1') return;
      const sourceText = element.textContent.trim();
      const value = readValue(sourceText);
      if (value === null) return;
      animate(element, value, sourceText);
    };
    document.querySelectorAll('.stat-number,[data-nt-counter]').forEach(inspect);
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        const element = record.target.nodeType === Node.TEXT_NODE ? record.target.parentElement : record.target;
        inspect(element instanceof Element ? element.closest('.stat-number,[data-nt-counter]') : null);
      }
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    return () => observer.disconnect();
  }

  function installKeyboardShortcut() {
    document.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        openSearch();
      }
      if (event.key === 'Escape' && !$('#nt-command-layer')?.hidden) closeSearch();
    });
  }

  function setupWidgets() {
    const grid = $('.stats-grid') || $('.nt-client-widget-grid');
    if (!grid) return;
    const dashboard = $('#dashboard');
    const isAdminGrid = grid.classList.contains('stats-grid');
    const revenue = isAdminGrid ? $('.kpi-panel', dashboard || document) : null;
    if (revenue && revenue.parentElement !== grid) grid.appendChild(revenue);
    if (isAdminGrid) {
      WIDGET_IDS.slice(0, 5).forEach((id) => {
        const node = $(`#${id}`);
        const card = node?.closest('.stat-card') || (id === 'stat-revenue' ? revenue : null);
        if (card) card.dataset.widgetId = id;
      });
    }
    const widgets = $$(':scope > [data-widget-id]', grid).filter((card) => WIDGET_IDS.includes(card.dataset.widgetId));
    widgets.forEach((card) => {
      card.draggable = true;
      card.classList.add('nt-widget-sortable');
      if (!$('.nt-widget-open', card)) {
        const openButton = document.createElement('button');
        openButton.type = 'button';
        openButton.className = 'nt-widget-open';
        openButton.textContent = 'Voir détails';
        openButton.addEventListener('click', () => {
          const id = card.dataset.widgetId;
          if (id.startsWith('client-')) {
            const filter = ({ 'client-total': 'all', 'client-open': 'open', 'client-completed': 'completed' })[id];
            if (filter) document.dispatchEvent(new CustomEvent('nt:request-filter', { detail: { filter } }));
            const target = id === 'client-unread' ? $('#notifications-list') : $('#requests-list');
            target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            return;
          }
          const target = ({
            'stat-users': 'users-panel',
            'stat-open-requests': 'requests-panel',
            'stat-completed': 'requests-panel',
            'stat-alerts': 'logs-panel',
            'stat-revenue': 'requests-panel'
          })[id];
          $(`.admin-tab[data-target="${target}"]`)?.click();
          if (id === 'stat-completed') {
            const filter = $('#request-filter');
            if (filter) { filter.value = 'completed'; filter.dispatchEvent(new Event('change', { bubbles: true })); }
          }
        });
        card.appendChild(openButton);
      }
      if (!$('.nt-widget-grip', card)) {
        const grip = document.createElement('button');
        grip.type = 'button';
        grip.className = 'nt-widget-grip';
        grip.textContent = '↕';
        grip.setAttribute('aria-label', `Réorganiser le widget ${card.dataset.widgetId}`);
        grip.title = 'Utilisez les flèches haut et bas pour déplacer ce widget';
        grip.addEventListener('keydown', (event) => {
          if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
          event.preventDefault();
          const siblings = [...grid.querySelectorAll(':scope > [data-widget-id]')];
          const index = siblings.indexOf(card);
          const target = siblings[index + (event.key === 'ArrowUp' ? -1 : 1)];
          if (!target) return;
          if (event.key === 'ArrowUp') grid.insertBefore(card, target); else grid.insertBefore(target, card);
          saveWidgetLayout();
          grip.focus();
        });
        card.appendChild(grip);
      }
      if (!$('.nt-widget-controls', card)) {
        const controls = document.createElement('div');
        controls.className = 'nt-widget-controls';
        [['up', '↑', 'Déplacer vers le haut'], ['down', '↓', 'Déplacer vers le bas']].forEach(([direction, glyph, label]) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'nt-widget-move';
          button.textContent = glyph;
          button.setAttribute('aria-label', `${label} : ${card.dataset.widgetId}`);
          button.addEventListener('click', () => {
            const siblings = [...grid.querySelectorAll(':scope > [data-widget-id]')];
            const index = siblings.indexOf(card);
            const target = siblings[index + (direction === 'up' ? -1 : 1)];
            if (!target) return;
            if (direction === 'up') grid.insertBefore(card, target); else grid.insertBefore(target, card);
            saveWidgetLayout();
          });
          controls.appendChild(button);
        });
        card.appendChild(controls);
      }
      card.addEventListener('dragstart', (event) => {
        card.classList.add('is-dragging');
        event.dataTransfer?.setData('text/plain', card.dataset.widgetId);
        if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
      });
      card.addEventListener('dragend', () => { card.classList.remove('is-dragging'); saveWidgetLayout(); });
      card.addEventListener('dragover', (event) => {
        event.preventDefault();
        const dragging = $('.is-dragging', grid);
        if (!dragging || dragging === card) return;
        const rect = card.getBoundingClientRect();
        const after = event.clientY > rect.top + rect.height / 2;
        grid.insertBefore(dragging, after ? card.nextSibling : card);
      });
    });
    if (state.preferences?.widgetLayout?.length) applyWidgetLayout(state.preferences.widgetLayout);
  }

  function applyWidgetLayout(layout) {
    const grid = $('.stats-grid') || $('.nt-client-widget-grid');
    if (!grid || !Array.isArray(layout)) return;
    layout.forEach((id) => {
      const node = $(`[data-widget-id="${CSS.escape(id)}"]`, grid);
      if (node) grid.appendChild(node);
    });
  }

  function saveWidgetLayout() {
    const grid = $('.stats-grid') || $('.nt-client-widget-grid');
    if (!grid) return;
    const layout = $$(':scope > [data-widget-id]', grid).map((node) => node.dataset.widgetId).filter((id) => WIDGET_IDS.includes(id));
    persistPreferences({ widgetLayout: layout });
  }

  async function loadPreferences() {
    const localTheme = safeStorageGet('nt-theme');
    const localAccent = safeStorageGet('nt-accent');
    if (validAccent(localAccent)) applyAccent(localAccent);
    try {
      const me = await fetch('/api/auth/me', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      const meData = await me.json();
      state.authenticated = Boolean(me.ok && meData.authenticated);
      state.admin = state.authenticated && ['admin', 'owner'].includes(meData.role);
      if (state.authenticated) {
        const result = await window.NT.api('/api/profile/preferences');
        state.preferences = result.preferences || {};
        if (!result.hasSaved) {
          state.preferences = {
            ...state.preferences,
            theme: THEMES.has(localTheme) ? localTheme : 'light',
            accentColor: validAccent(localAccent) ? localAccent : DEFAULT_ACCENT,
            introSeen: safeStorageGet('nt-intro-seen') === '1'
          };
          await persistPreferences(state.preferences);
        }
        if (THEMES.has(state.preferences.theme) && state.preferences.theme !== document.documentElement.dataset.theme) {
          document.documentElement.dataset.theme = state.preferences.theme;
          safeStorageSet('nt-theme', state.preferences.theme);
          document.documentElement.style.colorScheme = state.preferences.theme === 'light' ? 'light' : 'dark';
          const color = ({ light: '#F3F7F4', aurora: '#071411', dark: '#111418' })[state.preferences.theme];
          $$('meta[name="theme-color"]').forEach((meta) => meta.setAttribute('content', color));
        }
        if (validAccent(state.preferences.accentColor)) {
          applyAccent(state.preferences.accentColor);
          safeStorageSet('nt-accent', state.preferences.accentColor);
        }
        if (!state.preferences.introSeen && safeStorageGet('nt-intro-seen') === '1') {
          await persistPreferences({ introSeen: true });
        }
      } else {
        state.preferences = { theme: THEMES.has(localTheme) ? localTheme : 'light', accentColor: validAccent(localAccent) ? localAccent : DEFAULT_ACCENT, widgetLayout: [], introSeen: safeStorageGet('nt-intro-seen') === '1' };
      }
    } catch (_) {
      state.authenticated = false;
      state.preferences = { theme: THEMES.has(localTheme) ? localTheme : 'light', accentColor: validAccent(localAccent) ? localAccent : DEFAULT_ACCENT, widgetLayout: [], introSeen: safeStorageGet('nt-intro-seen') === '1' };
    }
    setupWidgets();
  }

  function showIntro() {
    const path = location.pathname;
    if (!['/', '/index.html'].includes(path)) return;
    const alreadySeen = state.authenticated ? Boolean(state.preferences?.introSeen) : safeStorageGet('nt-intro-seen') === '1';
    if (alreadySeen) return;
    const layer = document.createElement('div');
    layer.className = 'nt-intro-layer';
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-label', 'Présentation de NOUH-TECH SERVICE');
    const emblem = document.createElement('div');
    emblem.className = 'nt-intro-emblem';
    emblem.setAttribute('aria-hidden', 'true');
    const emblemOrbit = document.createElement('span');
    emblemOrbit.className = 'nt-intro-emblem-orbit';
    const mark = document.createElement('img');
    mark.className = 'nt-intro-logo';
    mark.src = '/logo.webp';
    mark.alt = 'Emblème NOUH-TECH SERVICE';
    emblem.append(emblemOrbit, mark);
    const title = document.createElement('p');
    title.className = 'nt-intro-title';
    title.textContent = 'NOUH-TECH SERVICE';
    const subtitle = document.createElement('p');
    subtitle.className = 'nt-intro-subtitle';
    subtitle.textContent = 'Solutions techniques & numériques';
    const skip = document.createElement('button');
    skip.type = 'button';
    skip.className = 'nt-intro-skip';
    skip.textContent = 'Passer l’introduction';
    layer.append(emblem, title, subtitle, skip);
    document.body.appendChild(layer);
    let completed = false;
    const finish = () => {
      if (completed) return;
      completed = true;
      layer.classList.add('is-leaving');
      safeStorageSet('nt-intro-seen', '1');
      persistPreferences({ introSeen: true });
      setTimeout(() => layer.remove(), 700);
    };
    skip.addEventListener('click', finish);
    layer.addEventListener('click', (event) => { if (event.target === layer) finish(); });
    if (window.NTMotion?.playIntro) window.NTMotion.playIntro(layer, finish);
    else setTimeout(finish, 2500);
    window.addEventListener('keydown', function onKey(event) {
      if (event.key === 'Escape' && !completed) { finish(); window.removeEventListener('keydown', onKey); }
    });
  }

  function mountSceneHosts() {
    const path = location.pathname;
    const targets = [];
    if (['/', '/index.html'].includes(path)) {
      const hero = $('.hero-visual') || $('.hero');
      if (hero) targets.push([hero, 'home']);
    }
    if (['/services1.html', '/services2.html'].includes(path)) {
      const hero = $('.page-hero');
      if (hero) targets.push([hero, 'services']);
    }
    if (path === '/admin.html') {
      const dashboard = $('#dashboard');
      if (dashboard) targets.push([dashboard, 'dashboard']);
    }
    targets.forEach(([host, name]) => {
      if (!host.dataset.ntThreeScene) host.dataset.ntThreeScene = name;
      host.classList.add('nt-three-host');
    });
    $$('.main .section, main .page-hero, #dashboard .stat-card, #dashboard .kpi-panel').forEach((element) => element.classList.add('nt-reveal'));
  }

  async function loadMotion() {
    const needsMotion = Boolean($('[data-nt-three-scene]') || ['/', '/index.html'].includes(location.pathname));
    if (!needsMotion) return;
    const installMotion = (module) => {
      state.motion = module.default || window.NTMotion || null;
      window.NTMotion = state.motion || window.NTMotion;
      window.NTMotion?.initReveal?.();
      window.NTMotion?.initPageTransitions?.();
      $$('[data-nt-three-scene]').forEach((element) => window.NTMotion?.initScene?.(element));
    };
    try {
      installMotion(await import('/assets/v611-motion.bundle.js'));
    } catch (_) {
      try {
        installMotion(await import('/assets/v611-motion.js'));
      } catch (_) {
        document.documentElement.classList.add('nt-motion-fallback');
      }
    }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    installCounterObserver();
    addAccentPicker();
    installKeyboardShortcut();
    document.addEventListener('nt:themechange', (event) => persistPreferences({ theme: event.detail.theme }));
    await loadPreferences();
    mountSceneHosts();
    await loadMotion();
    showIntro();
  });
})();
