(() => {
  'use strict';
  document.addEventListener('DOMContentLoaded', () => {
    const el = document.getElementById('request-reference');
    const raw = new URLSearchParams(window.location.search).get('request');
    const ref = raw ? decodeURIComponent(raw) : '';
    if (el) el.textContent = /^NT-\d{4}-[A-Z0-9]{8,16}$/.test(ref) ? ref : 'Confirmation reçue';
  });
})();
