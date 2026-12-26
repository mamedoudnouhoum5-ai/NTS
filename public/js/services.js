(() => {
  'use strict';

  const categoryFor = (service) => service.category === 'tv' ? 'tv' : 'digital';

  function recordView(service) {
    try {
      const key = `nts-service-viewed-${service.id}`;
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
    } catch (_) {}
    fetch(`/api/services/${encodeURIComponent(service.id)}/view`, {
      method: 'POST', headers: { Accept: 'application/json' }, credentials: 'same-origin', keepalive: true
    }).catch(() => {});
  }

  function serviceCard(service, index) {
    recordView(service);
    const card = document.createElement('article');
    card.className = `service-card bento-card${index === 0 ? ' bento-card--featured' : ''}`;
    card.dataset.category = categoryFor(service);
    if (service.imageUrl) {
      const image = document.createElement('img');
      image.className = 'service-img';
      image.src = service.imageUrl;
      image.alt = `Illustration : ${service.title}`;
      image.loading = index < 3 ? 'eager' : 'lazy';
      image.decoding = 'async';
      card.appendChild(image);
    }
    const category = document.createElement('span');
    category.className = 'service-category';
    category.textContent = service.categoryLabel || 'Service';
    const title = document.createElement('h3');
    title.textContent = service.title;
    const description = document.createElement('p');
    description.textContent = service.description;
    const comment = service.comment ? document.createElement('p') : null;
    if (comment) { comment.className = 'service-comment'; comment.textContent = service.comment; }
    const actions = document.createElement('div');
    actions.className = 'service-actions';
    const link = document.createElement('a');
    link.className = 'btn btn-primary';
    link.href = `/demande.html?service=${encodeURIComponent(service.title)}`;
    link.textContent = 'Demander';
    actions.appendChild(link);
    card.append(category, title, description);
    if (comment) card.appendChild(comment);
    card.appendChild(actions);
    return card;
  }

  async function loadServices() {
    const response = await fetch('/api/services', { cache: 'no-store', headers: { Accept: 'application/json' }, credentials: 'same-origin' });
    if (!response.ok) throw new Error('Catalogue indisponible');
    const services = await response.json();
    if (!Array.isArray(services)) throw new Error('Catalogue invalide');

    document.querySelectorAll('[data-service-catalog]').forEach((catalog) => {
      const group = catalog.dataset.serviceCatalog;
      const visible = services.filter((service) => categoryFor(service) === group);
      if (visible.length) catalog.replaceChildren(...visible.map(serviceCard));
      else catalog.replaceChildren(Object.assign(document.createElement('p'), { className: 'form-help', textContent: 'Aucun service publié dans cette catégorie pour le moment.' }));
    });

    const select = document.getElementById('request-service');
    if (!select) return;
    const requestedTitle = services.length ? new URLSearchParams(location.search).get('service') || select.value : '';
    select.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Choisir un service';
    select.appendChild(placeholder);
    const categories = new Map();
    services.forEach((service) => {
      const label = service.categoryLabel || 'Autres services';
      if (!categories.has(label)) {
        const group = document.createElement('optgroup');
        group.label = label;
        categories.set(label, group);
        select.appendChild(group);
      }
      const option = document.createElement('option');
      option.value = service.title;
      option.textContent = service.title;
      option.selected = service.title === requestedTitle;
      categories.get(label).appendChild(option);
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    loadServices().catch(() => {
      // Les cartes et options statiques restent disponibles si l’app n’a pas encore synchronisé le catalogue.
    });
  });
})();
