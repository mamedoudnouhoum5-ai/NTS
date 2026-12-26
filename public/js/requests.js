(() => {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const statusLabels = { pending: 'Demande reçue', review: 'En cours d’analyse', scheduled: 'Intervention planifiée', in_progress: 'Intervention en cours', completed: 'Terminée', cancelled: 'Annulée' };
  const quoteLabels = { none: '', draft: 'Devis en préparation', sent: 'Devis envoyé', accepted: 'Devis accepté', declined: 'Devis refusé' };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const fmt = (iso) => { try { return new Date(iso).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }); } catch { return ''; } };
  const show = (box, message, ok = false) => { box.textContent = message; box.className = `alert-box ${ok ? 'alert-success' : 'alert-error'}`; box.hidden = !message; };

  function render(data, pending = []) {
    const list = $('#requests-list');
    list.replaceChildren();
    const items = data.requests || [];
    $('#client-code-title').textContent = data.clientCode || '—';
    $('#client-stat-total').textContent = items.length + pending.length;
    $('#client-stat-open').textContent = items.filter((r) => !['completed', 'cancelled'].includes(r.status)).length + pending.length;
    $('#client-stat-completed').textContent = items.filter((r) => r.status === 'completed').length;
    if (!items.length && !pending.length) {
      const box = $('#requests-alert');
      show(box, data.clientCode ? 'Aucune demande pour cet identifiant.' : 'Aucune demande trouvée sur cet appareil. Déposez une demande ou saisissez votre identifiant ci-dessus.', true);
      return;
    }
    $('#requests-alert').hidden = true;
    items.forEach((r) => {
      const card = el('article', 'request-card');
      card.classList.add(request.state === 'blocked' ? 'request-card-blocked' : 'request-card-pending');
      card.setAttribute('aria-label', request.state === 'blocked' ? 'Demande hors-ligne à corriger' : 'Demande hors-ligne en attente d’envoi');
      const head = el('div', 'request-card-head');
      head.append(el('h3', '', r.service), el('span', `status-pill status-${r.status}`, statusLabels[r.status] || r.status));
      card.appendChild(head);
      card.appendChild(el('p', 'form-help', `Référence : ${r.trackingCode}`));
      card.appendChild(el('p', 'form-help', `Déposée le ${fmt(r.createdAt)} · Dernière mise à jour : ${fmt(r.updatedAt)}`));
      if (r.scheduledDate) card.appendChild(el('p', '', `Rendez-vous : ${r.scheduledDate}${r.scheduledTime ? ` à ${r.scheduledTime}` : ''}`));
      if (quoteLabels[r.quoteStatus]) card.appendChild(el('p', '', `${quoteLabels[r.quoteStatus]}${r.quoteAmount != null ? ` : ${Number(r.quoteAmount).toLocaleString('fr-FR')} ${r.quoteCurrency || 'XOF'}` : ''}`));
      if (r.invoiceNumber) card.appendChild(el('p', '', `Facture : ${r.invoiceNumber}`));
      list.appendChild(card);
    });
    pending.forEach((request) => {
      const card = el('article', 'request-card');
      const head = el('div', 'request-card-head');
      head.append(el('h3', '', request.payload.service), el('span', 'status-pill status-pending', request.state === 'blocked' ? 'À corriger' : 'En attente d’envoi'));
      card.appendChild(head);
      card.appendChild(el('p', 'form-help', request.state === 'blocked'
        ? 'Cette demande n’a pas pu être transmise. Vérifiez le motif ci-dessous, puis supprimez-la et déposez-la à nouveau.'
        : `Enregistrée sur cet appareil le ${fmt(request.createdAt)}. Elle sera envoyée dès que la connexion sera disponible.`));
      if (request.lastError) card.appendChild(el('p', 'form-help', request.lastError));
      const remove = el('button', 'btn btn-secondary', 'Supprimer la demande en attente');
      remove.type = 'button';
      remove.addEventListener('click', async () => {
        try {
          await window.NTSOfflineRequests.removePending(request.id);
          await loadRequests();
        } catch (error) { show($('#requests-alert'), error.message); }
      });
      card.appendChild(remove);
      list.appendChild(card);
    });
  }

  async function sendPending(payload, submissionId) {
    return window.NT.api('/api/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, submissionId })
    });
  }

  async function loadRequests() {
    const storage = window.NTSOfflineRequests;
    if (!storage) throw new Error('Le stockage des demandes hors-ligne n’a pas pu être chargé.');
    const pending = await storage.listPending();
    const cached = await storage.readMine();
    if (cached) render(cached, pending);
    else if (pending.length) render({ clientCode: null, requests: [] }, pending);
    try {
      const data = await window.NT.api('/api/requests/mine');
      await storage.saveMine(data);
      render((await storage.readMine()) || data, await storage.listPending());
    } catch (error) {
      if (!cached && !pending.length) show($('#requests-alert'), navigator.onLine ? error.message : 'Aucune demande enregistrée sur cet appareil. Vos demandes déjà consultées hors-ligne apparaîtront ici.');
      else show($('#requests-alert'), navigator.onLine ? error.message : 'Mode hors-ligne : vos demandes enregistrées sur cet appareil restent consultables.');
    }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const alertBox = $('#client-lookup-alert');
    try {
      await window.NTSOfflineRequestsReady;
      await loadRequests();
    } catch (error) { show($('#requests-alert'), error.message); }
    window.addEventListener('nts:requests-synced', loadRequests);

    $('#client-lookup-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const input = $('#client-code'); const code = input.value.trim().toUpperCase();
      const button = event.target.querySelector('button[type="submit"]'); button.disabled = true; alertBox.hidden = true;
      try {
        const data = await window.NT.api(`/api/requests/client/${encodeURIComponent(code)}`);
        await window.NTSOfflineRequests.saveMine(data);
        render(data, await window.NTSOfflineRequests.listPending());
        show(alertBox, 'Identifiant reconnu. Voici vos demandes.', true);
      } catch (error) { show(alertBox, error.message || 'Identifiant introuvable.'); }
      finally { button.disabled = false; }
    });
  });
})();
