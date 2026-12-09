(() => {
  'use strict';
  document.addEventListener('DOMContentLoaded', async () => {
    const form = document.getElementById('admin-login-form'), box = document.getElementById('admin-login-alert');
    if (!form) return;
    try {
      const me = await fetch('/api/auth/me', { credentials: 'same-origin', headers: { Accept: 'application/json' } }).then((r) => r.json());
      if (me.authenticated) { location.replace('/admin.html'); return; }
    } catch (_) {}
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const button = form.querySelector('button[type="submit"]'); button.disabled = true; box.hidden = true;
      try {
        await window.NT.api('/api/auth/login', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: form.elements.identifier.value.trim(), password: form.elements.password.value })
        });
        location.href = '/admin.html';
      } catch (error) {
        box.textContent = error.message || 'Connexion impossible.'; box.className = 'alert-box alert-error'; box.hidden = false;
        form.elements.password.value = '';
      } finally { button.disabled = false; }
    });
  });
})();
