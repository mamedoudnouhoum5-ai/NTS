(() => {
  'use strict';
  document.addEventListener('DOMContentLoaded', () => {
    const el = document.getElementById('request-reference');
    const raw = new URLSearchParams(window.location.search).get('request');
    const ref = raw ? decodeURIComponent(raw) : '';
    if (el) el.textContent = /^NTS-R-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(ref) ? ref : 'Confirmation reçue';
  });
})();
