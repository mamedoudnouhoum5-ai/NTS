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

  function render(data) {
    const list = $('#requests-list');
    list.replaceChildren();
    const items = data.requests || [];
    $('#client-code-title').textContent = data.clientCode || '—';
    $('#client-stat-total').textContent = items.length;
    $('#client-stat-open').textContent = items.filter((r) => !['completed', 'cancelled'].includes(r.status)).length;
    $('#client-stat-completed').textContent = items.filter((r) => r.status === 'completed').length;
    if (!items.length) {
      const box = $('#requests-alert');
      show(box, data.clientCode ? 'Aucune demande pour cet identifiant.' : 'Aucune demande trouvée sur cet appareil. Déposez une demande ou saisissez votre identifiant ci-dessus.', true);
      return;
    }
    $('#requests-alert').hidden = true;
    items.forEach((r) => {
      const card = el('article', 'request-card');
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
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const alertBox = $('#client-lookup-alert');
    try { render(await window.NT.api('/api/requests/mine')); } catch (error) { show($('#requests-alert'), error.message); }

    $('#client-lookup-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const input = $('#client-code'); const code = input.value.trim().toUpperCase();
      const button = event.target.querySelector('button[type="submit"]'); button.disabled = true; alertBox.hidden = true;
      try {
        render(await window.NT.api(`/api/requests/client/${encodeURIComponent(code)}`));
        show(alertBox, 'Identifiant reconnu. Voici vos demandes.', true);
      } catch (error) { show(alertBox, error.message || 'Identifiant introuvable.'); }
      finally { button.disabled = false; }
    });
  });
})();
