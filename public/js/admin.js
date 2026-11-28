(() => {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const statusLabels = {
    pending: 'En attente', review: 'En étude', scheduled: 'Planifiée',
    in_progress: 'En cours', completed: 'Terminée', cancelled: 'Annulée'
  };
  const quoteLabels = { none: 'Aucun', draft: 'Brouillon', sent: 'Envoyé', accepted: 'Accepté', declined: 'Refusé' };
  const state = { chartPoints: [], chartBusy: false, timer: null, lastUpdated: null, role: 'client', assignees: [], services: [], content: [], media: [] };
  const transitions = { pending: ['pending','review','cancelled'], review: ['review','scheduled','cancelled'], scheduled: ['scheduled','in_progress','cancelled'], in_progress: ['in_progress','completed'], completed: ['completed'], cancelled: ['cancelled'] };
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
    $('#stat-users').textContent = numberFormat(data.users);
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
    const items = await window.NT.api('/api/admin/users');
    const body = $('#users-table-body');
    body.replaceChildren();
    items.forEach((user) => {
      const row = document.createElement('tr');
      cell(row,user.username); cell(row,user.email); cell(row,user.phone || '—');
      cell(row,user.city || '—'); cell(row,user.quarter || '—');
      cell(row,user.role === 'owner' ? 'Propriétaire' : user.role === 'admin' ? 'Administrateur' : 'Client');
      cell(row,user.role === 'client' && user.isSuspended ? 'Suspendu' : Number(user.isActive) === 0 ? 'Désactivé' : 'Actif');
      cell(row,user.createdAt ? new Date(`${user.createdAt}Z`).toLocaleString('fr-FR') : '—');
      const actions = document.createElement('td');
      if (state.role === 'owner' && user.role !== 'owner') {
        const button = (label, handler, variant = 'btn-secondary') => {
          const el = document.createElement('button'); el.type = 'button'; el.className = `btn ${variant}`; el.textContent = label;
          el.addEventListener('click',async()=>{el.disabled=true;try{await handler();await loadUsers();}catch(error){show(error.message);}finally{el.disabled=false;}});
          actions.appendChild(el);
        };
        if (user.role === 'client') {
          if (user.isSuspended || Number(user.isActive)===0) button('Réactiver',async()=>{const reason='Réactivation manuelle par le propriétaire';await window.NT.api(`/api/admin/users/${user.id}/reactivate`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({reason})});});
          else button('Suspendre',async()=>{const reason=prompt('Motif obligatoire de suspension :');if(!reason||reason.trim().length<5)throw new Error('Motif de suspension insuffisant.');await window.NT.api(`/api/admin/users/${user.id}/suspend`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({reason})});});
          button('Modifier contact',async()=>{const phone=prompt('Téléphone',user.phone||'');if(phone===null)return;const city=prompt('Ville',user.city||'');if(city===null)return;const quarter=prompt('Quartier',user.quarter||'');if(quarter===null)return;await window.NT.api(`/api/admin/users/${user.id}/contact`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone,city,quarter})});});
          if(!user.isSuspended && Number(user.isActive)===1)button('Promouvoir admin',async()=>{const reason=prompt('Motif de promotion :');if(!reason||reason.trim().length<5)throw new Error('Motif obligatoire.');await window.NT.api(`/api/admin/users/${user.id}/role`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({role:'admin',reason})});});
          button('Supprimer',async()=>{const confirmUsername=prompt(`Pour supprimer définitivement, saisir exactement : ${user.username}`);if(confirmUsername===null)return;const reason=prompt('Motif de suppression :');if(!reason||reason.trim().length<5)throw new Error('Motif obligatoire.');const form=$('#owner-delete-confirm-form');form.dataset.userId=String(user.id);form.dataset.confirmUsername=confirmUsername;form.dataset.reason=reason.trim();$('#owner-delete-target').textContent=`Suppression de ${user.username}. Saisissez le mot de passe et le code TOTP du propriétaire.`;form.hidden=false;form.scrollIntoView({behavior:'smooth',block:'center'});},'btn-danger');
        } else if (user.role === 'admin') {
          button('Renvoyer invitation',async()=>{await window.NT.api(`/api/admin/users/${user.id}/invite`,{method:'POST'});});
          if (user.isActive) button('Désactiver',async()=>{const reason=prompt('Motif obligatoire de désactivation :');if(!reason||reason.trim().length<5)throw new Error('Motif obligatoire.');await window.NT.api(`/api/admin/users/${user.id}/role`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({role:'admin',isActive:false,reason})});});
          else button('Réactiver',async()=>{const reason=prompt('Motif obligatoire de réactivation :');if(!reason||reason.trim().length<5)throw new Error('Motif obligatoire.');await window.NT.api(`/api/admin/users/${user.id}/role`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({role:'admin',isActive:true,reason})});});
          button('Rétrograder client',async()=>{const reason=prompt('Motif obligatoire de rétrogradation :');if(!reason||reason.trim().length<5)throw new Error('Motif obligatoire.');await window.NT.api(`/api/admin/users/${user.id}/role`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({role:'client',isActive:true,reason})});},'btn-danger');
        }
      } else if (state.role !== 'owner') {
        actions.textContent = 'Gestion réservée au propriétaire';
      } else actions.textContent = 'Compte propriétaire protégé';
      row.appendChild(actions); body.appendChild(row);
    });
  }

  async function loadAssignees() {
    state.assignees = await window.NT.api('/api/admin/assignees');
  }

  async function loadRequests() {
    const [items] = await Promise.all([window.NT.api('/api/admin/requests'),loadAssignees()]);
    const filter = $('#request-filter').value;
    const needle = ($('#request-search').value || '').trim().toLowerCase();
    const body = $('#requests-table-body');
    body.replaceChildren();
    items.filter((item) => (filter === 'all' || item.status === filter) && (!needle || [item.requesterName,item.requesterEmail,item.service,item.city,item.quarter,item.phone].join(' ').toLowerCase().includes(needle))).forEach((item) => {
      const row = document.createElement('tr');
      cell(row,`#${String(item.id).padStart(5,'0')}`);
      cell(row,`${item.requesterName}\n${item.requesterEmail}`);
      cell(row,item.service); cell(row,[item.city,item.quarter].filter(Boolean).join(' — '));
      const statusCell = document.createElement('td');
      const statusSelect = document.createElement('select'); statusSelect.className='select'; statusSelect.setAttribute('aria-label',`Statut de la demande ${item.id}`);
      (transitions[item.status] || [item.status]).forEach(value=>{const option=document.createElement('option');option.value=value;option.textContent=statusLabels[value]||value;option.selected=value===item.status;statusSelect.appendChild(option);});
      statusCell.appendChild(statusSelect); row.appendChild(statusCell);
      const appointment=document.createElement('td');
      const date=input(`Date du rendez-vous ${item.id}`,'date',item.scheduledDate||'');
      const time=input(`Heure du rendez-vous ${item.id}`,'time',item.scheduledTime||'');
      appointment.append(date.wrap,time.wrap);row.appendChild(appointment);
      const quote=document.createElement('td');
      const quoteAmount=input(`Montant du devis ${item.id}`,'number',item.quoteAmount??'');quoteAmount.el.min='0';quoteAmount.el.step='1';
      const quoteStatus=document.createElement('select');quoteStatus.className='select';quoteStatus.setAttribute('aria-label',`Statut du devis ${item.id}`);
      Object.entries(quoteLabels).forEach(([value,label])=>{const option=document.createElement('option');option.value=value;option.textContent=label;option.selected=value===(item.quoteStatus||'none');quoteStatus.appendChild(option);});
      quote.append(quoteAmount.wrap,quoteStatus);row.appendChild(quote);
      const invoice=document.createElement('td');
      const invoiceAmount=input(`Montant de la facture ${item.id}`,'number',item.invoiceAmount??'');invoiceAmount.el.min='0';invoiceAmount.el.step='1';
      const invoiceNumber=document.createElement('small');invoiceNumber.className='form-help';invoiceNumber.textContent=item.invoiceNumber||'';invoice.append(invoiceAmount.wrap,invoiceNumber);row.appendChild(invoice);
      const noteCell=document.createElement('td');
      const note=input(`Nouvelle note interne ${item.id}`,'text','');note.el.maxLength=2000;note.el.placeholder='Ajouter une note interne';
      const notesDetails=document.createElement('details');const notesSummary=document.createElement('summary');notesSummary.textContent='Historique des notes';const notesList=document.createElement('ul');notesDetails.append(notesSummary,notesList);
      notesDetails.addEventListener('toggle',async()=>{if(notesDetails.open&&!notesDetails.dataset.loaded){try{const notes=await window.NT.api(`/api/admin/requests/${item.id}/notes`);notesList.replaceChildren(...notes.map(entry=>{const li=document.createElement('li');li.textContent=`${entry.author||'Compte supprimé'} — ${entry.note}`;return li;}));notesDetails.dataset.loaded='1';}catch(error){show(error.message);}}});
      noteCell.append(note.wrap,notesDetails);row.appendChild(noteCell);
      const assignment=document.createElement('td');const assignee=document.createElement('select');assignee.className='select';assignee.setAttribute('aria-label',`Responsable de la demande ${item.id}`);
      const unassigned=document.createElement('option');unassigned.value='';unassigned.textContent='Non assignée';assignee.appendChild(unassigned);
      state.assignees.forEach(person=>{const option=document.createElement('option');option.value=person.id;option.textContent=`${person.username} (${person.role})`;option.selected=Number(item.assignedTo)===Number(person.id);assignee.appendChild(option);});
      assignment.appendChild(assignee);row.appendChild(assignment);
      const actionCell=document.createElement('td');const save=document.createElement('button');save.className='btn btn-primary';save.type='button';save.textContent='Enregistrer';
      save.addEventListener('click',async()=>{save.disabled=true;try{await window.NT.api(`/api/admin/requests/${item.id}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:statusSelect.value,adminNote:note.el.value,scheduledDate:date.el.value,scheduledTime:time.el.value,quoteAmount:quoteAmount.el.value,quoteStatus:quoteStatus.value,invoiceAmount:invoiceAmount.el.value,assignedToId:assignee.value||null})});await Promise.all([loadRequests(),refreshDashboard()]);}catch(error){show(error.message);}finally{save.disabled=false;}});
      actionCell.appendChild(save);row.appendChild(actionCell);body.appendChild(row);
    });
  }

  async function loadLogs() {
    const items = await window.NT.api('/api/admin/logs');
    const body = $('#logs-table-body'); body.replaceChildren();
    items.forEach(item=>{const row=document.createElement('tr');cell(row,item.date?new Date(`${item.date}Z`).toLocaleString('fr-FR'):'—');cell(row,item.type);cell(row,item.actor||item.user||'—');cell(row,item.ip||'—');cell(row,item.status);body.appendChild(row);});
  }

  async function loadServices() {
    state.services = await window.NT.api('/api/admin/services');
    const body=$('#services-table-body');body.replaceChildren();
    state.services.forEach(service=>{
      const row=document.createElement('tr');
      const name=input(`Nom du service ${service.id}`,'text',service.name);name.el.maxLength=120;
      const category=document.createElement('select');category.className='select';['tv','it','documents','network','other'].forEach(value=>{const option=document.createElement('option');option.value=value;option.textContent=({tv:'TV & Paraboles',it:'Informatique & numérique',documents:'Documents & formation',network:'Réseaux informatiques',other:'Autres'})[value];option.selected=value===(service.category||'other');category.appendChild(option);});category.disabled=state.role!=='owner';
      const mediaSelect=document.createElement('select');mediaSelect.className='select';const noMedia=document.createElement('option');noMedia.value='';noMedia.textContent='Image existante / aucune';mediaSelect.appendChild(noMedia);(state.media||[]).filter(asset=>!asset.archivedAt).forEach(asset=>{const option=document.createElement('option');option.value=asset.id;option.textContent=`Média #${asset.id} (${asset.mimeType})`;option.selected=Number(service.mediaId)===Number(asset.id);mediaSelect.appendChild(option);});
      const description=document.createElement('textarea');description.className='input';description.value=service.description||'';description.maxLength=3000;description.setAttribute('aria-label',`Description ${service.name}`);
      const price=input(`Prix ${service.name}`,'number',service.priceAmount??'');price.el.min='0';price.el.step='1';price.el.disabled=state.role!=='owner';
      const status=document.createElement('td');status.textContent=service.status;
      const nameCell=document.createElement('td');name.el.disabled=state.role!=='owner';nameCell.appendChild(name.wrap);row.appendChild(nameCell);
      const categoryCell=document.createElement('td');categoryCell.appendChild(category);row.appendChild(categoryCell);
      const descCell=document.createElement('td');descCell.append(description,mediaSelect);row.appendChild(descCell);
      const priceCell=document.createElement('td');priceCell.appendChild(price.wrap);row.appendChild(priceCell);row.appendChild(status);
      const actions=document.createElement('td');
      const button=(label,handler,cls='btn-secondary')=>{const b=document.createElement('button');b.type='button';b.className=`btn ${cls}`;b.textContent=label;b.addEventListener('click',async()=>{b.disabled=true;try{await handler();await loadServices();}catch(error){show(error.message);}finally{b.disabled=false;}});actions.appendChild(b);};
      button('Enregistrer',()=>window.NT.api(`/api/admin/services/${service.id}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(state.role==='owner'?{name:name.el.value,category:category.value,description:description.value,mediaId:mediaSelect.value||null,priceAmount:price.el.value===''?null:Number(price.el.value)}:{description:description.value,mediaId:mediaSelect.value||null})}),'btn-primary');
      if(state.role==='owner'&&service.status==='draft')button('Approuver',()=>window.NT.api(`/api/admin/services/${service.id}/approve`,{method:'POST'}));
      if(service.status!=='archived')button('Archiver',()=>window.NT.api(`/api/admin/services/${service.id}/archive`,{method:'POST'}));
      if(state.role==='owner')button('Supprimer',()=>{if(!confirm(`Supprimer définitivement le service ${service.name} ?`))return Promise.resolve();return window.NT.api(`/api/admin/services/${service.id}`,{method:'DELETE'});},'btn-danger');
      row.appendChild(actions);body.appendChild(row);
    });
  }

  async function loadContent() {
    state.content=await window.NT.api('/api/admin/content');
    const body=$('#content-table-body');body.replaceChildren();
    state.content.forEach(item=>{const row=document.createElement('tr');cell(row,item.key);cell(row,String(item.value).slice(0,180));cell(row,item.archivedAt?'Archivé':item.status);const actions=document.createElement('td');const edit=document.createElement('button');edit.className='btn btn-secondary';edit.type='button';edit.textContent='Modifier';edit.addEventListener('click',()=>{$('#content-key').value=item.key;let option=[...$('#content-key').options].find(candidate=>candidate.value===item.key);if(!option){option=document.createElement('option');option.value=item.key;option.textContent=item.key;$('#content-key').appendChild(option);}option.selected=true;$('#content-value').value=item.value;});actions.appendChild(edit);const archive=document.createElement('button');archive.className='btn btn-secondary';archive.type='button';archive.textContent='Archiver';archive.addEventListener('click',async()=>{try{await window.NT.api(`/api/admin/content/${encodeURIComponent(item.key)}/archive`,{method:'POST'});await loadContent();}catch(error){show(error.message);}});actions.appendChild(archive);if(state.role==='owner'){const del=document.createElement('button');del.className='btn btn-danger';del.type='button';del.textContent='Supprimer';del.addEventListener('click',async()=>{if(!confirm(`Supprimer ${item.key} définitivement ?`))return;try{await window.NT.api(`/api/admin/content/${encodeURIComponent(item.key)}`,{method:'DELETE'});await loadContent();}catch(error){show(error.message);}});actions.appendChild(del);}row.appendChild(actions);body.appendChild(row);});
  }

  async function loadMedia() {
    state.media=await window.NT.api(state.role==='owner'?'/api/admin/media?includeArchived=1':'/api/admin/media');
    const host=$('#media-gallery');host.replaceChildren();
    state.media.forEach(item=>{
      const card=document.createElement('article');card.className='glass-card';
      if(!item.archivedAt){
        const image=document.createElement('img');image.src=item.url;image.alt=`Média NOUH-TECH SERVICE ${item.id}`;image.loading='lazy';image.style.maxWidth='100%';image.style.height='auto';card.appendChild(image);
      }
      const info=document.createElement('p');info.textContent=`${item.mimeType} · ${numberFormat(item.sizeBytes)} octets${item.archivedAt?' · Archivé':''}`;card.appendChild(info);
      if(!item.archivedAt){
        const replaceInput=document.createElement('input');replaceInput.type='file';replaceInput.accept='image/jpeg,image/png,image/webp';replaceInput.className='input';replaceInput.setAttribute('aria-label',`Remplacer le média ${item.id}`);
        const replace=document.createElement('button');replace.type='button';replace.className='btn btn-secondary';replace.textContent='Remplacer';
        replace.addEventListener('click',async()=>{const file=replaceInput.files[0];if(!file){show('Choisissez une image avant le remplacement.');return;}replace.disabled=true;try{const buffer=await file.arrayBuffer();await window.NT.api(`/api/admin/media/${item.id}/replace`,{method:'POST',headers:{'Content-Type':file.type},body:buffer});await loadMedia();await loadServices();}catch(error){show(error.message);}finally{replace.disabled=false;}});
        const archive=document.createElement('button');archive.type='button';archive.className='btn btn-secondary';archive.textContent='Archiver';
        archive.addEventListener('click',async()=>{try{await window.NT.api(`/api/admin/media/${item.id}/archive`,{method:'POST'});await loadMedia();await loadServices();}catch(error){show(error.message);}});
        card.append(replaceInput,replace,archive);
      }
      if(state.role==='owner'){
        const del=document.createElement('button');del.type='button';del.className='btn btn-danger';del.textContent='Supprimer définitivement';
        del.addEventListener('click',async()=>{if(!confirm('Supprimer définitivement ce média ?'))return;try{await window.NT.api(`/api/admin/media/${item.id}`,{method:'DELETE'});await loadMedia();await loadServices();}catch(error){show(error.message);}});card.appendChild(del);
      }
      host.appendChild(card);
    });
  }

  function initOwnerAndContentForms() {
    const deleteForm=$('#owner-delete-confirm-form');
    deleteForm?.addEventListener('submit',async event=>{event.preventDefault();if(!deleteForm.reportValidity())return;const button=deleteForm.querySelector('button[type=submit]');button.disabled=true;try{const payload={confirmUsername:deleteForm.dataset.confirmUsername,reason:deleteForm.dataset.reason,password:deleteForm.elements.password.value,totpCode:deleteForm.elements.totpCode.value};const result=await window.NT.api(`/api/admin/users/${deleteForm.dataset.userId}`,{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});show(result.message);deleteForm.reset();deleteForm.hidden=true;deleteForm.dataset.userId='';await loadUsers();}catch(error){show(error.message);deleteForm.elements.password.value='';deleteForm.elements.totpCode.value='';}finally{button.disabled=false;}});
    $('#owner-delete-cancel')?.addEventListener('click',()=>{deleteForm.reset();deleteForm.hidden=true;deleteForm.dataset.userId='';});
    const createAdmin=$('#admin-create-form');
    createAdmin?.addEventListener('submit',async event=>{event.preventDefault();const button=createAdmin.querySelector('button');button.disabled=true;try{const result=await window.NT.api('/api/admin/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:createAdmin.elements.username.value.trim(),email:createAdmin.elements.email.value.trim()})});show(result.message);createAdmin.reset();await loadUsers();}catch(error){show(error.message);}finally{button.disabled=false;}});
    const serviceForm=$('#service-create-form');
    serviceForm?.addEventListener('submit',async event=>{event.preventDefault();const button=serviceForm.querySelector('button');button.disabled=true;try{const payload={name:serviceForm.elements.name.value.trim(),category:serviceForm.elements.category.value,description:serviceForm.elements.description.value};if(state.role==='owner'&&serviceForm.elements.priceAmount.value!=='')payload.priceAmount=Number(serviceForm.elements.priceAmount.value);const result=await window.NT.api('/api/admin/services',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});show(result.message);serviceForm.reset();await loadServices();}catch(error){show(error.message);}finally{button.disabled=false;}});
    const contentForm=$('#content-form');
    contentForm?.addEventListener('submit',async event=>{event.preventDefault();const key=$('#content-key').value;const button=contentForm.querySelector('button');button.disabled=true;try{const result=await window.NT.api(`/api/admin/content/${encodeURIComponent(key)}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({value:$('#content-value').value,type:'text'})});show(result.message);await loadContent();}catch(error){show(error.message);}finally{button.disabled=false;}});
    const mediaForm=$('#media-upload-form');
    mediaForm?.addEventListener('submit',async event=>{event.preventDefault();const file=$('#media-file').files[0];if(!file){show('Choisissez une image.');return;}const button=mediaForm.querySelector('button');button.disabled=true;try{const buffer=await file.arrayBuffer();await window.NT.api('/api/admin/media',{method:'POST',headers:{'Content-Type':file.type},body:buffer});mediaForm.reset();await loadMedia();await loadServices();}catch(error){show(error.message);}finally{button.disabled=false;}});
  }

  async function loadPanel(target) {
    try {
      if(target==='users-panel')await loadUsers();
      if(target==='requests-panel')await loadRequests();
      if(target==='logs-panel')await loadLogs();
      if(target==='services-panel')await loadServices();
      if(target==='content-panel')await loadContent();
      if(target==='media-panel')await loadMedia();
      if(target==='dashboard')await refreshDashboard();
    } catch(error) { show(error.message); }
  }

  function initTabs() {
    $$('.admin-tab').forEach((tab) => tab.addEventListener('click', () => {
      $$('.admin-tab').forEach((element) => { element.classList.remove('active'); element.setAttribute('aria-selected', 'false'); });
      $$('.admin-panel').forEach((panel) => { panel.hidden = true; });
      tab.classList.add('active'); tab.setAttribute('aria-selected', 'true');
      const panel = $(`#${tab.dataset.target}`);
      if (panel) panel.hidden = false;
      loadPanel(tab.dataset.target);
    }));
  }

  document.addEventListener('DOMContentLoaded', async () => {
    initTabs();
    $('#request-filter').addEventListener('change', () => loadRequests().catch((error) => show(error.message)));
    $('#request-search').addEventListener('input', () => loadRequests().catch((error) => show(error.message)));
    $('#chart-period')?.addEventListener('change', loadCharts);
    $('#charts-refresh')?.addEventListener('click', refreshDashboard);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !$('#dashboard')?.hidden) refreshDashboard();
    });
    state.timer = window.setInterval(() => {
      if (!document.hidden && !$('#dashboard')?.hidden) refreshDashboard();
    }, 60000);
    try {
      const me = await window.NT.api('/api/auth/me');
      if (!me.authenticated || !['admin','owner'].includes(me.role)) { location.href = '/login.html'; return; }
      state.role = me.role;
      $$('.owner-only').forEach(element => { if(element.dataset.startHidden!=='true')element.hidden = state.role !== 'owner'; });
      $$('#content-key option.owner-only').forEach(element => { element.hidden = state.role !== 'owner'; });
      initOwnerAndContentForms();
      await Promise.all([refreshDashboard(),loadUsers(),loadRequests(),loadLogs(),loadContent(),loadMedia()]);
      await loadServices();
    } catch (error) {
      show(error.message);
      setTimeout(() => { location.href = '/login.html'; }, 1000);
    }
  });
})();
