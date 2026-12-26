(() => {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const statusLabels = {
    pending: 'En attente', review: 'En étude', scheduled: 'Planifiée',
    in_progress: 'En cours', completed: 'Terminée', cancelled: 'Annulée'
  };
  const quoteLabels = { none: 'Aucun', draft: 'Brouillon', sent: 'Envoyé', accepted: 'Accepté', declined: 'Refusé' };
  const state = { chartPoints: [], chartBusy: false, timer: null, lastUpdated: null };
  const show = (message) => {
    const alert = $('#admin-alert');
    if (!alert) return;
    alert.textContent = message;
    alert.className = 'alert-box alert-error';
    alert.hidden = false;
  };
  const cell = (row, value) => {
    const td = document.createElement('td');
    td.textContent = value ?? '—';
    row.appendChild(td);
  };
  const input = (label, type, value = '') => {
    const wrap = document.createElement('div');
    const caption = document.createElement('label');
    caption.className = 'sr-only';
    caption.textContent = label;
    const element = document.createElement('input');
    element.className = 'input';
    element.type = type;
    element.value = value ?? '';
    element.setAttribute('aria-label', label);
    wrap.append(caption, element);
    return { wrap, el: element };
  };
  const numberFormat = (value) => Number(value || 0).toLocaleString('fr-FR');

  async function loadStats() {
    const data = await window.NT.api('/api/admin/stats');
    $('#stat-users').textContent = numberFormat(data.clients);
    $('#stat-pending-comments').textContent = numberFormat(data.pendingComments);
    const badge = $('#pending-comments-badge'); if (badge) { badge.textContent = data.pendingComments; badge.hidden = !data.pendingComments; }
    $('#stat-open-requests').textContent = numberFormat(data.openRequests);
    $('#stat-completed').textContent = numberFormat(data.completed);
    $('#stat-alerts').textContent = numberFormat(data.alerts);
    $('#stat-revenue').textContent = numberFormat(data.revenueXof);
  }

  function svgElement(tag, attributes = {}, text) {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, String(value)));
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function interpolateValues(from, to, progress) {
    if (!from.length) return to;
    const source = to.map((_, index) => {
      const position = to.length <= 1 ? 0 : index * (from.length - 1) / (to.length - 1);
      const left = Math.floor(position);
      const right = Math.min(from.length - 1, left + 1);
      const ratio = position - left;
      return from[left] + (from[right] - from[left]) * ratio;
    });
    const eased = 1 - Math.pow(1 - progress, 3);
    return to.map((value, index) => source[index] + (value - source[index]) * eased);
  }

  function fillCalendarSeries(rows, period, updatedAt) {
    const source = new Map((Array.isArray(rows) ? rows : []).map((row) => [String(row.bucket), Math.max(0, Number(row.requests) || 0)]));
    const reference = updatedAt ? new Date(updatedAt) : new Date();
    const points = [];
    if (period === '12m') {
      const month = new Date(Date.UTC(reference.getUTCFullYear(), reference.getUTCMonth(), 1));
      for (let offset = 11; offset >= 0; offset -= 1) {
        const date = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() - offset, 1));
        const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
        points.push({ bucket: key, requests: source.get(key) || 0 });
      }
    } else {
      const days = ({ '7d': 7, '30d': 30, '90d': 90 })[period] || 30;
      const today = new Date(Date.UTC(reference.getUTCFullYear(), reference.getUTCMonth(), reference.getUTCDate()));
      for (let offset = days - 1; offset >= 0; offset -= 1) {
        const date = new Date(today);
        date.setUTCDate(date.getUTCDate() - offset);
        const key = date.toISOString().slice(0, 10);
        points.push({ bucket: key, requests: source.get(key) || 0 });
      }
    }
    return points;
  }

  function drawActivityChart(rows) {
    const host = $('#request-activity-chart');
    if (!host) return;
    const points = (Array.isArray(rows) ? rows : []).map((row) => ({
      label: String(row.bucket || ''),
      value: Math.max(0, Number(row.requests) || 0)
    }));
    if (!points.length) {
      state.chartPoints = [];
      host.className = 'nt-chart-empty';
      host.textContent = 'Aucune demande enregistrée sur cette période.';
      $('#request-chart-summary').textContent = 'Aucune donnée à représenter.';
      return;
    }

    host.className = '';
    host.replaceChildren();
    const width = 860, height = 290;
    const pad = { left: 58, right: 22, top: 22, bottom: 48 };
    const plotWidth = width - pad.left - pad.right;
    const plotHeight = height - pad.top - pad.bottom;
    const maxValue = Math.max(1, ...points.map((point) => point.value));
    const upper = Math.max(1, Math.ceil(maxValue * 1.18));
    const xAt = (index) => points.length === 1 ? pad.left + plotWidth / 2 : pad.left + (index / (points.length - 1)) * plotWidth;
    const yAt = (value) => pad.top + plotHeight - (value / upper) * plotHeight;
    const createPath = (values) => values.map((value, index) => `${index ? 'L' : 'M'} ${xAt(index).toFixed(2)} ${yAt(value).toFixed(2)}`).join(' ');
    const areaPath = (values) => `${createPath(values)} L ${xAt(values.length - 1).toFixed(2)} ${(pad.top + plotHeight).toFixed(2)} L ${xAt(0).toFixed(2)} ${(pad.top + plotHeight).toFixed(2)} Z`;

    const svg = svgElement('svg', { class: 'nt-chart-svg', viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': 'Évolution du nombre de demandes enregistrées par période' });
    const defs = svgElement('defs');
    const gradient = svgElement('linearGradient', { id: 'nt-chart-fill', x1: '0', x2: '0', y1: '0', y2: '1' });
    gradient.append(svgElement('stop', { offset: '0%', 'stop-color': 'var(--accent-2)', 'stop-opacity': '.42' }));
    gradient.append(svgElement('stop', { offset: '100%', 'stop-color': 'var(--accent-2)', 'stop-opacity': '0' }));
    defs.appendChild(gradient); svg.appendChild(defs);

    for (let tick = 0; tick <= 4; tick += 1) {
      const value = upper * tick / 4;
      const y = yAt(value);
      svg.append(svgElement('line', { x1: pad.left, x2: width - pad.right, y1: y, y2: y, class: 'nt-chart-gridline' }));
      svg.append(svgElement('text', { x: pad.left - 12, y: y + 4, 'text-anchor': 'end', class: 'nt-chart-axis' }, numberFormat(value)));
    }
    const from = state.chartPoints.length ? state.chartPoints.map((point) => point.value) : points.map(() => 0);
    const to = points.map((point) => point.value);
    const area = svgElement('path', { class: 'nt-chart-area', d: areaPath(from) });
    const line = svgElement('path', { class: 'nt-chart-line', d: createPath(from) });
    svg.append(area, line);
    const markerGroup = svgElement('g', { class: 'nt-chart-markers' });
    const labelIndices = new Set([0, Math.floor((points.length - 1) / 2), points.length - 1]);
    points.forEach((point, index) => {
      if (labelIndices.has(index)) {
        const label = points.length > 60 ? point.label.slice(5) : point.label;
        svg.append(svgElement('text', { x: xAt(index), y: height - 17, 'text-anchor': 'middle', class: 'nt-chart-axis' }, label));
      }
    });
    svg.appendChild(markerGroup);
    host.appendChild(svg);

    const drawFrame = (values) => {
      line.setAttribute('d', createPath(values));
      area.setAttribute('d', areaPath(values));
    };
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      drawFrame(to);
    } else {
      const started = performance.now();
      const duration = 680;
      const frame = (now) => {
        const progress = Math.min(1, (now - started) / duration);
        drawFrame(interpolateValues(from, to, progress));
        if (progress < 1) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }
    points.forEach((point, index) => {
      const circle = svgElement('circle', { cx: xAt(index), cy: yAt(point.value), r: points.length > 60 ? 2.8 : 4.2, class: 'nt-chart-point', tabindex: '0', role: 'img', 'aria-label': `${point.label} : ${point.value} demande(s)` });
      circle.appendChild(svgElement('title', {}, `${point.label} : ${numberFormat(point.value)} demande(s)`));
      markerGroup.appendChild(circle);
    });
    state.chartPoints = points;
    const total = points.reduce((sum, point) => sum + point.value, 0);
    $('#request-chart-summary').textContent = `${numberFormat(total)} demande(s) enregistrée(s) sur ${points.length} période(s).`;
  }

  function openRequestsWithStatus(status) {
    const tab = $('.admin-tab[data-target="requests-panel"]');
    const filter = $('#request-filter');
    if (!filter || !Object.hasOwn(statusLabels, status)) return;
    if (tab && !tab.classList.contains('active')) tab.click();
    filter.value = status;
    filter.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function drawStatusChart(rows) {
    const host = $('#request-status-chart');
    if (!host) return;
    host.replaceChildren();
    const statuses = (Array.isArray(rows) ? rows : []).filter((row) => Object.hasOwn(statusLabels, row.status));
    if (!statuses.length) {
      host.className = 'nt-chart-empty';
      host.textContent = 'Aucune demande à répartir pour le moment.';
      return;
    }
    host.className = '';
    const list = document.createElement('ul');
    list.className = 'nt-chart-status-list';
    const maxTotal = Math.max(1, ...statuses.map((row) => Math.max(0, Number(row.total) || 0)));
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    statuses.forEach((row) => {
      const total = Math.max(0, Number(row.total) || 0);
      const ratio = Math.max(0, Math.min(100, (total / maxTotal) * 100));
      const item = document.createElement('li');
      item.className = 'nt-chart-status-item';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'nt-chart-status-button';
      button.setAttribute('aria-label', `${statusLabels[row.status]} : ${numberFormat(total)} demande(s), ouvrir le filtre`);
      button.addEventListener('click', () => openRequestsWithStatus(row.status));
      const heading = document.createElement('span');
      heading.className = 'nt-chart-status-heading';
      const label = document.createElement('span');
      label.className = 'nt-chart-status-label';
      const dot = document.createElement('span');
      dot.className = `nt-chart-status-dot nt-status-${row.status}`;
      const title = document.createElement('span');
      title.textContent = statusLabels[row.status];
      label.append(dot, title);
      const value = document.createElement('strong');
      value.className = 'nt-chart-status-value';
      value.textContent = numberFormat(total);
      heading.append(label, value);
      const track = document.createElement('span');
      track.className = 'nt-chart-status-track';
      track.setAttribute('aria-hidden', 'true');
      const fill = document.createElement('span');
      fill.className = 'nt-chart-status-fill';
      fill.style.width = reducedMotion ? `${ratio}%` : '0%';
      track.appendChild(fill);
      button.append(heading, track);
      item.appendChild(button);
      list.appendChild(item);
      if (!reducedMotion) requestAnimationFrame(() => { fill.style.width = `${ratio}%`; });
    });
    host.appendChild(list);
  }

  async function loadCharts() {
    if (state.chartBusy) return;
    state.chartBusy = true;
    const period = $('#chart-period')?.value || '30d';
    const refreshButton = $('#charts-refresh');
    if (refreshButton) refreshButton.disabled = true;
    try {
      const data = await window.NT.api(`/api/admin/stats/timeline?period=${encodeURIComponent(period)}`);
      const completeSeries = fillCalendarSeries(data.activity, data.period || period, data.updatedAt);
      drawActivityChart(completeSeries.map((point) => ({ bucket: point.bucket, requests: point.requests })));
      drawStatusChart(data.statuses);
      const updated = data.updatedAt ? new Date(data.updatedAt) : new Date();
      state.lastUpdated = updated;
      $('#charts-updated').textContent = `Mis à jour à ${updated.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
      $('#charts-updated').dataset.state = 'fresh';
    } catch (error) {
      $('#charts-updated').textContent = 'Données momentanément indisponibles ; dernière vue conservée.';
      $('#charts-updated').dataset.state = 'stale';
      console.warn('[ADMIN CHARTS]', error.message);
    } finally {
      state.chartBusy = false;
      if (refreshButton) refreshButton.disabled = false;
    }
  }

  async function refreshDashboard() {
    await Promise.allSettled([loadStats(), loadCharts()]);
  }

  async function loadUsers() {
    const items = await window.NT.api('/api/admin/clients');
    const body = $('#users-table-body');
    body.replaceChildren();
    items.forEach((client) => {
      const row = document.createElement('tr');
      cell(row, client.clientCode); cell(row, client.name); cell(row, client.phone || '—'); cell(row, client.city || '—');
      cell(row, client.requestCount); cell(row, client.createdAt ? new Date(client.createdAt).toLocaleString('fr-FR') : '—');
      body.appendChild(row);
    });
  }

  async function loadRequests() {
    const items = await window.NT.api('/api/admin/requests');
    const filter = $('#request-filter').value;
    const needle = ($('#request-search').value || '').trim().toLowerCase();
    const body = $('#requests-table-body');
    body.replaceChildren();
    items.filter((item) => (filter === 'all' || item.status === filter) && (!needle || [item.requesterName, item.requesterEmail, item.clientCode, item.trackingCode, item.service, item.city, item.quarter, item.addressDetails, item.phone].join(' ').toLowerCase().includes(needle))).forEach((item) => {
      const row = document.createElement('tr');
      cell(row, item.trackingCode);
      cell(row, `${item.requesterName}\n${item.clientCode || ''}`);
      cell(row, item.service); cell(row, [[item.city, item.quarter].filter(Boolean).join(' — '), item.addressDetails].filter(Boolean).join('\n'));
      const statusCell = document.createElement('td');
      const statusSelect = document.createElement('select');
      statusSelect.className = 'select'; statusSelect.setAttribute('aria-label', `Statut de la demande ${item.id}`);
      Object.entries(statusLabels).forEach(([value, label]) => {
        const option = document.createElement('option'); option.value = value; option.textContent = label; option.selected = value === item.status; statusSelect.appendChild(option);
      });
      statusCell.appendChild(statusSelect); row.appendChild(statusCell);
      const appointment = document.createElement('td');
      const date = input(`Date du rendez-vous ${item.id}`, 'date', item.scheduledDate || '');
      const time = input(`Heure du rendez-vous ${item.id}`, 'time', item.scheduledTime || '');
      appointment.append(date.wrap, time.wrap); row.appendChild(appointment);
      const quote = document.createElement('td');
      const quoteAmount = input(`Montant du devis ${item.id}`, 'number', item.quoteAmount ?? '');
      quoteAmount.el.min = '0'; quoteAmount.el.step = '1';
      const quoteStatus = document.createElement('select'); quoteStatus.className = 'select'; quoteStatus.setAttribute('aria-label', `Statut du devis ${item.id}`);
      Object.entries(quoteLabels).forEach(([value, label]) => {
        const option = document.createElement('option'); option.value = value; option.textContent = label; option.selected = value === (item.quoteStatus || 'none'); quoteStatus.appendChild(option);
      });
      quote.append(quoteAmount.wrap, quoteStatus); row.appendChild(quote);
      const invoice = document.createElement('td');
      const invoiceAmount = input(`Montant de la facture ${item.id}`, 'number', item.invoiceAmount ?? '');
      invoiceAmount.el.min = '0'; invoiceAmount.el.step = '1';
      const invoiceNumber = document.createElement('small'); invoiceNumber.className = 'form-help'; invoiceNumber.textContent = item.invoiceNumber || '';
      invoice.append(invoiceAmount.wrap, invoiceNumber); row.appendChild(invoice);
      const noteCell = document.createElement('td');
      const note = input(`Note interne ${item.id}`, 'text', item.adminNote || ''); note.el.maxLength = 2000;
      noteCell.appendChild(note.wrap); row.appendChild(noteCell);
      const actionCell = document.createElement('td');
      const save = document.createElement('button'); save.className = 'btn btn-primary'; save.type = 'button'; save.textContent = 'Enregistrer';
      save.addEventListener('click', async () => {
        save.disabled = true;
        try {
          await window.NT.api(`/api/admin/requests/${item.id}`, {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: statusSelect.value, adminNote: note.el.value, scheduledDate: date.el.value, scheduledTime: time.el.value, quoteAmount: quoteAmount.el.value, quoteStatus: quoteStatus.value, invoiceAmount: invoiceAmount.el.value })
          });
          await Promise.all([loadRequests(), refreshDashboard()]);
        } catch (error) { show(error.message); }
        finally { save.disabled = false; }
      });
      actionCell.appendChild(save); row.appendChild(actionCell); body.appendChild(row);
    });
  }

  async function loadLogs() {
    const items = await window.NT.api('/api/admin/logs');
    const body = $('#logs-table-body');
    body.replaceChildren();
    items.forEach((item) => {
      const row = document.createElement('tr');
      cell(row, item.date ? new Date(item.date).toLocaleString('fr-FR') : '—');
      cell(row, item.type); cell(row, item.user); cell(row, item.ip || '—'); cell(row, item.status);
      body.appendChild(row);
    });
  }


  const kindLabels = { photo: 'Photo', video: 'Vidéo' };
  const flash = (id, message, ok = false) => { const box = $(id); if (!box) return; box.textContent = message; box.className = `alert-box ${ok ? 'alert-success' : 'alert-error'}`; box.hidden = !message; };
  const textEl = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };

  async function loadGallery() {
    const items = await window.NT.api('/api/admin/gallery');
    const host = $('#gallery-admin-list');
    host.replaceChildren();
    if (!items.length) { host.appendChild(textEl('p', 'form-help', 'Aucun élément pour le moment.')); return; }
    items.forEach((item) => {
      const card = textEl('article', 'glass-card nt-gallery-admin-card');
      let media;
      if (item.kind === 'photo') { media = document.createElement('img'); media.src = item.url; media.alt = item.title; media.loading = 'lazy'; }
      else { media = document.createElement('video'); media.src = item.url; media.controls = true; media.preload = 'none'; media.playsInline = true; }
      const title = input(`Titre ${item.id}`, 'text', item.title); title.el.maxLength = 120;
      const description = input(`Description ${item.id}`, 'text', item.description || ''); description.el.maxLength = 500;
      const position = input(`Ordre ${item.id}`, 'number', item.position); position.el.min = '0';
      const published = document.createElement('label'); published.className = 'nt-inline-check';
      const check = document.createElement('input'); check.type = 'checkbox'; check.checked = item.published;
      published.append(check, document.createTextNode(' Visible sur le site'));
      const meta = textEl('small', 'form-help', `${kindLabels[item.kind]} · ${(item.sizeBytes / 1048576).toFixed(1)} Mo`);
      const actions = textEl('div', 'actions');
      const save = textEl('button', 'btn btn-primary', 'Enregistrer'); save.type = 'button';
      const replaceInput = document.createElement('input'); replaceInput.type = 'file'; replaceInput.hidden = true;
      replaceInput.accept = item.kind === 'photo' ? 'image/jpeg,image/png,image/webp' : 'video/mp4,video/webm';
      const replace = textEl('button', 'btn btn-secondary', 'Remplacer le fichier'); replace.type = 'button';
      const remove = textEl('button', 'btn btn-secondary', 'Supprimer'); remove.type = 'button';
      save.addEventListener('click', async () => {
        save.disabled = true;
        try {
          await window.NT.api(`/api/admin/gallery/${item.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: title.el.value, description: description.el.value, position: Number(position.el.value || 0), published: check.checked }) });
          flash('#gallery-alert', 'Modifications enregistrées.', true);
        } catch (error) { flash('#gallery-alert', error.message); } finally { save.disabled = false; }
      });
      replace.addEventListener('click', () => replaceInput.click());
      replaceInput.addEventListener('change', async () => {
        if (!replaceInput.files[0]) return;
        const body = new FormData(); body.append('file', replaceInput.files[0]);
        replace.disabled = true;
        try { await window.NT.api(`/api/admin/gallery/${item.id}/replace`, { method: 'POST', body }); flash('#gallery-alert', 'Fichier remplacé.', true); await loadGallery(); }
        catch (error) { flash('#gallery-alert', error.message); } finally { replace.disabled = false; }
      });
      remove.addEventListener('click', async () => {
        if (!window.confirm(`Supprimer « ${item.title} » définitivement ?`)) return;
        try { await window.NT.api(`/api/admin/gallery/${item.id}`, { method: 'DELETE' }); await loadGallery(); }
        catch (error) { flash('#gallery-alert', error.message); }
      });
      actions.append(save, replace, replaceInput, remove);
      card.append(media, title.wrap, description.wrap, position.wrap, published, meta, actions);
      host.appendChild(card);
    });
  }

  function initGalleryForm() {
    const form = $('#gallery-form'); if (!form) return;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const file = form.elements.file.files[0];
      if (file && file.size > 50 * 1024 * 1024) { flash('#gallery-alert', 'Fichier trop lourd (50 Mo maximum).'); return; }
      const button = form.querySelector('button[type="submit"]'); button.disabled = true; flash('#gallery-alert', 'Envoi en cours…', true);
      try {
        await window.NT.api('/api/admin/gallery', { method: 'POST', body: new FormData(form) });
        form.reset(); flash('#gallery-alert', 'Élément ajouté à la galerie.', true); await loadGallery();
      } catch (error) { flash('#gallery-alert', error.message); } finally { button.disabled = false; }
    });
  }

  const serviceCategories = [
    ['tv', 'TV & paraboles'], ['informatique', 'Informatique & réseau'],
    ['documents', 'Documents & formation'], ['autre', 'Autres services']
  ];
  let selectedService = null;
  let serviceItems = [];

  function showServiceEditor(item, scroll = true) {
    selectedService = item;
    const editor = $('#service-editor');
    const form = $('#service-edit-form');
    if (!editor || !form) return;
    form.elements.title.value = item.title || '';
    form.elements.category.value = item.category || 'autre';
    form.elements.description.value = item.description || '';
    form.elements.comment.value = item.comment || '';
    form.elements.position.value = item.position ?? 0;
    form.elements.active.checked = Boolean(item.active);
    const preview = $('#service-edit-image-preview');
    preview.src = item.imageUrl || '/logo.webp';
    preview.alt = `Photo : ${item.title}`;
    $('#service-edit-image-help').textContent = item.imagePath ? 'Photo personnalisée enregistrée.' : 'Aucune photo personnalisée ; le logo par défaut est utilisé.';
    $('#service-remove-image').disabled = !item.imagePath;
    $('#service-delete').disabled = false;
    $('#service-editor-title').textContent = item.title;
    $('#service-editor-subtitle').textContent = `${item.categoryLabel || 'Service'} · ${item.active ? 'Publié' : 'Masqué'}`;
    $('#service-edit-image-file').value = '';
    editor.hidden = false;
    $$('#services-admin-list .nt-service-admin-card').forEach((card) => {
      card.setAttribute('aria-pressed', String(Number(card.dataset.serviceId) === Number(item.id)));
    });
    if (scroll) editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function closeServiceEditor() {
    selectedService = null;
    const editor = $('#service-editor');
    if (editor) editor.hidden = true;
    $$('#services-admin-list .nt-service-admin-card').forEach((card) => card.setAttribute('aria-pressed', 'false'));
  }

  function renderServiceCards() {
    const host = $('#services-admin-list');
    const count = $('#services-count');
    if (!host) return;
    const query = ($('#service-search')?.value || '').trim().toLocaleLowerCase('fr-FR');
    const category = $('#service-category-filter')?.value || 'all';
    const sort = $('#service-sort')?.value || 'position';
    const visible = serviceItems.filter((item) => {
      const haystack = [item.title, item.description, item.comment, item.categoryLabel].join(' ').toLocaleLowerCase('fr-FR');
      return (category === 'all' || item.category === category) && (!query || haystack.includes(query));
    }).sort((left, right) => {
      if (sort === 'name-asc' || sort === 'name-desc') {
        const comparison = String(left.title || '').localeCompare(String(right.title || ''), 'fr', { sensitivity: 'base' });
        return sort === 'name-desc' ? -comparison : comparison;
      }
      return (Number(left.position) || 0) - (Number(right.position) || 0) || Number(left.id) - Number(right.id);
    });
    host.replaceChildren();
    if (count) count.textContent = String(visible.length);
    if (!visible.length) {
      host.appendChild(textEl('p', 'form-help', serviceItems.length ? 'Aucun service ne correspond à votre recherche.' : 'Aucun service enregistré. Utilisez « Ajouter un service » pour créer la première fiche.'));
      return;
    }
    visible.forEach((item) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'glass-card nt-service-admin-card';
      card.dataset.serviceId = String(item.id);
      card.setAttribute('aria-pressed', String(Number(selectedService?.id) === Number(item.id)));
      card.setAttribute('aria-label', `Modifier le service ${item.title}${item.active ? '' : ', masqué'}`);
      const image = document.createElement('img');
      image.className = 'nt-service-admin-image'; image.src = item.imageUrl || '/logo.webp'; image.alt = '';
      image.loading = 'lazy'; image.decoding = 'async';
      const details = textEl('span', 'nt-service-admin-details');
      details.append(
        textEl('strong', 'nt-service-admin-title', item.title),
        textEl('span', 'nt-service-admin-description', item.description || 'Aucune description.'),
        textEl('span', `nt-service-admin-state${item.active ? ' is-active' : ''}`, item.active ? 'Publié' : 'Masqué')
      );
      card.append(image, details);
      card.addEventListener('click', () => showServiceEditor(item));
      host.appendChild(card);
    });
  }

  async function loadServices() {
    const host = $('#services-admin-list');
    const count = $('#services-count');
    if (host) {
      host.replaceChildren(textEl('p', 'form-help', 'Chargement des services disponibles…'));
      host.setAttribute('aria-busy', 'true');
    }
    if (count) count.textContent = '…';
    try {
      serviceItems = await window.NT.api('/api/admin/services');
      if (host) host.removeAttribute('aria-busy');
      renderServiceCards();
      if (selectedService) {
        const fresh = serviceItems.find((item) => Number(item.id) === Number(selectedService.id));
        if (fresh) showServiceEditor(fresh, false);
        else closeServiceEditor();
      }
      return serviceItems;
    } catch (error) {
      if (host) {
        host.replaceChildren(textEl('p', 'form-help', error.message || 'Impossible de charger les services.'));
        host.removeAttribute('aria-busy');
      }
      if (count) count.textContent = '0';
      throw error;
    }
  }

  async function loadServiceStats() {
    const body = $('#service-stats-body');
    const total = $('#service-stats-total');
    if (!body) return;
    body.replaceChildren();
    body.appendChild(Object.assign(document.createElement('tr'), { innerHTML: '<td colspan="5">Chargement des statistiques…</td>' }));
    try {
      const data = await window.NT.api('/api/admin/services/stats');
      const rows = Array.isArray(data.services) ? data.services : [];
      if (total) total.textContent = `${numberFormat(data.totalViews)} consultation(s)`;
      body.replaceChildren();
      if (!rows.length) {
        body.appendChild(Object.assign(document.createElement('tr'), { innerHTML: '<td colspan="5">Aucune consultation enregistrée pour le moment.</td>' }));
        return;
      }
      rows.forEach((item, index) => {
        const row = document.createElement('tr');
        cell(row, index + 1); cell(row, item.title); cell(row, item.categoryLabel);
        cell(row, item.active ? 'Publié' : 'Masqué'); cell(row, numberFormat(item.views));
        body.appendChild(row);
      });
    } catch (error) {
      body.replaceChildren(Object.assign(document.createElement('tr'), { innerHTML: '<td colspan="5">Statistiques momentanément indisponibles.</td>' }));
      if (total) total.textContent = 'Indisponible';
    }
  }

  function initServiceForm() {
    const form = $('#service-form'); if (!form) return;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const file = form.elements.file.files[0];
      if (file && file.size > 5 * 1024 * 1024) { flash('#services-alert', 'Photo trop lourde (5 Mo maximum).'); return; }
      const button = form.querySelector('button[type="submit"]'); button.disabled = true;
      try {
        const created = await window.NT.api('/api/admin/services', { method: 'POST', body: new FormData(form) });
        form.reset();
        const details = $('.nt-service-add'); if (details) details.open = false;
        flash('#services-alert', 'Service ajouté au catalogue.', true);
        const items = await loadServices();
        const fresh = items.find((item) => Number(item.id) === Number(created.id));
        if (fresh) showServiceEditor(fresh);
      } catch (error) { flash('#services-alert', error.message); } finally { button.disabled = false; }
    });

    const editor = $('#service-edit-form');
    editor?.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!selectedService || !editor.reportValidity()) return;
      const save = $('#service-edit-save'); save.disabled = true;
      try {
        await window.NT.api(`/api/admin/services/${selectedService.id}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: editor.elements.title.value, category: editor.elements.category.value,
            description: editor.elements.description.value, comment: editor.elements.comment.value,
            position: Number(editor.elements.position.value || 0), active: editor.elements.active.checked
          })
        });
        flash('#services-alert', 'Fiche service mise à jour.', true);
        await loadServices();
      } catch (error) { flash('#services-alert', error.message); } finally { save.disabled = false; }
    });

    $('#service-edit-cancel')?.addEventListener('click', closeServiceEditor);
    const existingServices = $('.nt-service-edit-existing');
    existingServices?.addEventListener('toggle', () => {
      if (existingServices.open) loadServices().catch((error) => flash('#services-alert', error.message));
    });
    $('#service-search')?.addEventListener('input', renderServiceCards);
    $('#service-category-filter')?.addEventListener('change', renderServiceCards);
    $('#service-sort')?.addEventListener('change', renderServiceCards);
    $('#service-show-all')?.addEventListener('click', async () => {
      const search = $('#service-search');
      const category = $('#service-category-filter');
      const sort = $('#service-sort');
      if (search) search.value = '';
      if (category) category.value = 'all';
      if (sort) sort.value = 'position';
      if (!serviceItems.length) {
        try { await loadServices(); } catch (error) { flash('#services-alert', error.message); return; }
      }
      renderServiceCards();
    });
    $('#service-edit-image-file')?.addEventListener('change', async (event) => {
      const fileInput = event.currentTarget;
      const file = fileInput.files[0]; if (!file || !selectedService) return;
      if (file.size > 5 * 1024 * 1024) { flash('#services-alert', 'Photo trop lourde (5 Mo maximum).'); fileInput.value = ''; return; }
      const body = new FormData(); body.append('file', file);
      fileInput.disabled = true;
      try {
        await window.NT.api(`/api/admin/services/${selectedService.id}/image`, { method: 'POST', body });
        flash('#services-alert', 'Photo du service remplacée.', true);
        await loadServices();
      } catch (error) { flash('#services-alert', error.message); }
      finally { fileInput.disabled = false; fileInput.value = ''; }
    });
    $('#service-remove-image')?.addEventListener('click', async () => {
      if (!selectedService?.imagePath) return;
      if (!window.confirm(`Supprimer la photo personnalisée de « ${selectedService.title} » ? Le logo par défaut sera utilisé.`)) return;
      const button = $('#service-remove-image'); button.disabled = true;
      try {
        await window.NT.api(`/api/admin/services/${selectedService.id}/image`, { method: 'DELETE' });
        flash('#services-alert', 'Photo personnalisée supprimée.', true);
        await loadServices();
      } catch (error) { flash('#services-alert', error.message); }
      finally { button.disabled = false; }
    });
    $('#service-delete')?.addEventListener('click', async () => {
      if (!selectedService) return;
      if (!window.confirm(`Supprimer « ${selectedService.title} » ? Les anciennes demandes conserveront leur libellé.`)) return;
      const button = $('#service-delete'); button.disabled = true;
      try {
        await window.NT.api(`/api/admin/services/${selectedService.id}`, { method: 'DELETE' });
        flash('#services-alert', 'Service supprimé.', true);
        closeServiceEditor();
        await loadServices();
      } catch (error) { flash('#services-alert', error.message); button.disabled = false; }
    });
  }

  async function loadComments() {
    const status = $('#comment-filter')?.value || '';
    const items = await window.NT.api(`/api/admin/comments${status ? `?status=${status}` : ''}`);
    const host = $('#comments-admin-list');
    host.replaceChildren();
    if (!items.length) { host.appendChild(textEl('p', 'form-help', 'Aucun commentaire dans cette catégorie.')); return; }
    const labels = { pending: 'En attente', approved: 'Validé', rejected: 'Refusé' };
    items.forEach((item) => {
      const card = textEl('article', 'glass-card nt-comment-admin');
      const head = textEl('div', 'nt-comment-head');
      head.append(textEl('strong', '', item.authorName), textEl('span', `status-pill status-${item.status}`, labels[item.status]));
      if (item.rating) head.appendChild(textEl('span', 'nt-comment-stars', '★'.repeat(item.rating)));
      const date = textEl('small', 'form-help', new Date(item.createdAt).toLocaleString('fr-FR'));
      const actions = textEl('div', 'actions');
      const make = (label, cls, handler) => { const b = textEl('button', `btn ${cls}`, label); b.type = 'button'; b.addEventListener('click', async () => { b.disabled = true; try { await handler(); await Promise.all([loadComments(), loadStats()]); } catch (error) { show(error.message); b.disabled = false; } }); return b; };
      const setStatus = (value) => () => window.NT.api(`/api/admin/comments/${item.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: value }) });
      if (item.status !== 'approved') actions.appendChild(make('Valider', 'btn-primary', setStatus('approved')));
      if (item.status !== 'rejected') actions.appendChild(make('Refuser', 'btn-secondary', setStatus('rejected')));
      actions.appendChild(make('Supprimer', 'btn-secondary', async () => { if (window.confirm('Supprimer ce commentaire définitivement ?')) await window.NT.api(`/api/admin/comments/${item.id}`, { method: 'DELETE' }); }));
      card.append(head, textEl('p', '', item.message), date, actions);
      host.appendChild(card);
    });
  }

  async function logout() {
    try { await window.NT.api('/api/auth/logout', { method: 'POST' }); } catch (_) {}
    location.href = '/admin-login.html';
  }

  function initTabs() {
    $$('.admin-tab').forEach((tab) => tab.addEventListener('click', () => {
      $$('.admin-tab').forEach((element) => { element.classList.remove('active'); element.setAttribute('aria-selected', 'false'); });
      $$('.admin-panel').forEach((panel) => { panel.hidden = true; });
      tab.classList.add('active'); tab.setAttribute('aria-selected', 'true');
      const panel = $(`#${tab.dataset.target}`);
      if (panel) panel.hidden = false;
      if (tab.dataset.target === 'dashboard') refreshDashboard();
      if (tab.dataset.target === 'gallery-panel') loadGallery().catch((error) => show(error.message));
      if (tab.dataset.target === 'services-panel') { loadServices().catch((error) => flash('#services-alert', error.message)); loadServiceStats(); }
      if (tab.dataset.target === 'comments-panel') loadComments().catch((error) => show(error.message));
    }));
  }

  document.addEventListener('DOMContentLoaded', async () => {
    initTabs();
    initGalleryForm();
    initServiceForm();
    $('#admin-logout')?.addEventListener('click', logout);
    $('#comment-filter')?.addEventListener('change', () => loadComments().catch((error) => show(error.message)));
    $('#request-filter').addEventListener('change', () => loadRequests().catch((error) => show(error.message)));
    $('#request-search').addEventListener('input', () => loadRequests().catch((error) => show(error.message)));
    $('#chart-period')?.addEventListener('change', loadCharts);
    $('#charts-refresh')?.addEventListener('click', refreshDashboard);
    $('#service-stats-refresh')?.addEventListener('click', loadServiceStats);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !$('#dashboard')?.hidden) refreshDashboard();
    });
    state.timer = window.setInterval(() => {
      if (!document.hidden && !$('#dashboard')?.hidden) refreshDashboard();
    }, 60000);
    try {
      const me = await window.NT.api('/api/auth/me');
      if (!me.authenticated || !me.owner) { location.href = '/admin-login.html'; return; }
      await Promise.all([refreshDashboard(), loadUsers(), loadRequests(), loadLogs()]);
    } catch (error) {
      show(error.message);
      setTimeout(() => { location.href = '/admin-login.html'; }, 1000);
    }
  });
})();
