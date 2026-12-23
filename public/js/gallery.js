(() => {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const fmtDate = (iso) => { try { return new Date(iso).toLocaleDateString('fr-FR', { dateStyle: 'medium' }); } catch { return ''; } };
  const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function openLightbox(item) {
    $('.nt-lightbox')?.remove();
    const layer = el('div', 'nt-lightbox');
    layer.setAttribute('role', 'dialog'); layer.setAttribute('aria-modal', 'true'); layer.setAttribute('aria-label', item.title);
    const img = el('img'); img.src = item.url; img.alt = item.title;
    const caption = el('p', 'nt-lightbox-caption', item.title);
    const close = el('button', 'btn btn-secondary nt-lightbox-close', 'Fermer'); close.type = 'button';
    const dismiss = () => { layer.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (event) => { if (event.key === 'Escape') dismiss(); };
    close.addEventListener('click', dismiss);
    layer.addEventListener('click', (event) => { if (event.target === layer) dismiss(); });
    document.addEventListener('keydown', onKey);
    layer.append(img, caption, close);
    document.body.appendChild(layer);
    close.focus();
  }

  function renderPhotos(items) {
    const host = $('#gallery-photos');
    host.replaceChildren();
    if (!items.length) { host.appendChild(el('p', 'form-help', 'Les premières photos arrivent bientôt.')); return; }
    items.forEach((item, index) => {
      const card = el('figure', 'nt-gallery-card');
      const button = el('button', 'nt-gallery-open'); button.type = 'button'; button.setAttribute('aria-label', `Agrandir la photo : ${item.title}`);
      const img = el('img'); img.src = item.url; img.alt = item.title; img.loading = index < 8 ? 'eager' : 'lazy'; img.decoding = 'async';
      button.appendChild(img);
      button.addEventListener('click', () => openLightbox(item));
      const caption = el('figcaption');
      caption.appendChild(el('strong', '', item.title));
      if (item.description) caption.appendChild(el('span', '', item.description));
      card.append(button, caption);
      host.appendChild(card);
    });
  }

  function renderVideos(items) {
    const host = $('#gallery-videos');
    host.replaceChildren();
    if (!items.length) { host.appendChild(el('p', 'form-help', 'Les premières vidéos arrivent bientôt.')); return; }
    items.forEach((item) => {
      const card = el('figure', 'nt-gallery-card');
      const video = el('video'); video.controls = true; video.preload = 'none'; video.playsInline = true; video.setAttribute('aria-label', item.title);
      const source = el('source'); source.src = item.url; source.type = item.mimeType;
      video.appendChild(source);
      const caption = el('figcaption');
      caption.appendChild(el('strong', '', item.title));
      if (item.description) caption.appendChild(el('span', '', item.description));
      card.append(video, caption);
      host.appendChild(card);
    });
  }

  function renderComments(items) {
    const host = $('#comments-list');
    host.replaceChildren();
    if (!items.length) { host.appendChild(el('p', 'form-help', 'Soyez le premier à partager votre expérience.')); return; }
    items.forEach((item) => {
      const card = el('article', 'glass-card nt-comment');
      const head = el('div', 'nt-comment-head');
      head.appendChild(el('strong', '', item.authorName));
      if (item.rating) { const rating = el('span', 'nt-comment-stars', stars(item.rating)); rating.setAttribute('aria-label', `${item.rating} sur 5`); head.appendChild(rating); }
      card.append(head, el('p', '', item.message), el('small', 'form-help', fmtDate(item.createdAt)));
      host.appendChild(card);
    });
  }

  async function loadAll() {
    try {
      const gallery = await window.NT.api('/api/gallery');
      renderPhotos(gallery.photos || []); renderVideos(gallery.videos || []);
    } catch {
      $('#gallery-photos').textContent = 'Galerie momentanément indisponible.'; $('#gallery-videos').textContent = '';
    }
    try { renderComments(await window.NT.api('/api/comments')); } catch { $('#comments-list').textContent = 'Avis momentanément indisponibles.'; }
  }

  document.addEventListener('DOMContentLoaded', () => {
    loadAll();
    const form = $('#comment-form'), alertBox = $('#comment-alert');
    form?.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const button = form.querySelector('button[type="submit"]'); button.disabled = true;
      try {
        const result = await window.NT.api('/api/comments', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ authorName: form.elements.authorName.value.trim(), message: form.elements.message.value.trim(), rating: form.elements.rating.value })
        });
        alertBox.textContent = result.message; alertBox.className = 'alert-box alert-success'; alertBox.hidden = false; form.reset();
      } catch (error) {
        alertBox.textContent = error.message; alertBox.className = 'alert-box alert-error'; alertBox.hidden = false;
      } finally { button.disabled = false; }
    });
  });
})();
