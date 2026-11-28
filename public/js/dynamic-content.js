(() => {
  'use strict';
  const categoryLabels = {
    tv: 'TV & Paraboles',
    it: 'Informatique & numérique',
    documents: 'Documents & formation',
    network: 'Réseaux informatiques',
    other: 'Autres services'
  };
  const money = value => `${Number(value).toLocaleString('fr-FR')} FCFA`;

  async function loadJson(url) {
    const response = await fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Chargement impossible : ${url}`);
    return response.json();
  }

  function applyContent(items) {
    const values = new Map((items || []).map(item => [item.key, String(item.value ?? '')]));
    document.querySelectorAll('[data-content-key]').forEach(element => {
      const key = element.dataset.contentKey;
      if (!values.has(key)) return;
      const value = values.get(key);
      const attribute = element.dataset.contentAttr;
      if (attribute === 'href') {
        const prefix = element.dataset.contentPrefix || (key === 'official.contact.whatsapp' ? 'https://wa.me/' : '');
        const allowed = ['mailto:', 'tel:', 'https://wa.me/'];
        if (!allowed.includes(prefix)) return;
        const safeValue = prefix === 'https://wa.me/' ? value.replace(/\D/g, '') : prefix === 'tel:' ? value.replace(/[^0-9+]/g,'') : value.trim();
        if (!safeValue) { element.hidden = true; return; }
        element.setAttribute('href', prefix + safeValue);
        element.hidden = false;
      } else {
        element.textContent = value;
        element.hidden = !value.trim() && element.dataset.hideWhenEmpty === 'true';
      }
    });
  }

  function renderRequestServiceOptions(services) {
    const select = document.getElementById('request-service');
    if (!select) return;
    const current = new URLSearchParams(location.search).get('service') || select.value;
    select.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Choisir un service';
    select.appendChild(placeholder);
    const groups = new Map();
    (services || []).forEach(service => {
      const category = categoryLabels[service.category] ? service.category : 'other';
      if (!groups.has(category)) {
        const group = document.createElement('optgroup');
        group.label = categoryLabels[category];
        groups.set(category, group);
        select.appendChild(group);
      }
      const option = document.createElement('option');
      option.value = service.name;
      option.textContent = service.name;
      groups.get(category).appendChild(option);
    });
    if (current && [...select.options].some(option => option.value === current)) select.value = current;
  }

  function renderServiceCards(services) {
    document.querySelectorAll('[data-service-category]').forEach(host => {
      const allowed = new Set(host.dataset.serviceCategory.split(',').map(value => value.trim()).filter(Boolean));
      const existingImages = new Map();
      host.querySelectorAll('.service-card').forEach(card => {
        const name = card.querySelector('h3')?.textContent.trim();
        const image = card.querySelector('img')?.getAttribute('src');
        if (name && image) existingImages.set(name, image);
      });
      host.replaceChildren();
      (services || []).filter(service => allowed.has(service.category)).forEach(service => {
        const card = document.createElement('article');
        card.className = 'service-card';
        card.dataset.serviceName = service.name;
        const imageUrl = service.mediaId ? service.mediaUrl : existingImages.get(service.name);
        if (imageUrl) {
          const image = document.createElement('img');
          image.className = 'service-img';
          image.src = imageUrl;
          image.alt = `Illustration : ${service.name}`;
          image.loading = 'lazy';
          card.appendChild(image);
        }
        const heading = document.createElement('h3');
        heading.textContent = service.name;
        const description = document.createElement('p');
        description.textContent = service.description || 'Description disponible sur demande.';
        card.append(heading, description);
        if (service.priceAmount !== null && service.priceAmount !== undefined) {
          const price = document.createElement('div');
          price.className = 'price';
          const amount = document.createElement('span');
          amount.className = 'price-new';
          amount.textContent = money(service.priceAmount);
          price.appendChild(amount);
          card.appendChild(price);
        }
        const actions = document.createElement('div');
        actions.className = 'service-actions';
        const link = document.createElement('a');
        link.className = 'btn btn-primary';
        link.href = `/demande.html?service=${encodeURIComponent(service.name)}`;
        link.textContent = 'Demander';
        actions.appendChild(link);
        card.appendChild(actions);
        host.appendChild(card);
      });
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      const [content, services] = await Promise.all([loadJson('/api/public/content'), loadJson('/api/public/services')]);
      applyContent(content);
      renderRequestServiceOptions(services);
      renderServiceCards(services);
    } catch (error) {
      console.warn('[DYNAMIC CONTENT]', error.message);
    }
  });
})();
