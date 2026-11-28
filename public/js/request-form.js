(() => {
  'use strict';
  document.addEventListener('DOMContentLoaded', async () => {
    const form = document.getElementById('request-form');
    const alert = document.getElementById('request-alert');
    if (!form) return;
    const show = (m, ok = false) => { if(window.NT?.popup){ window.NT.popup({type:ok?'success':'error',title:ok?'Information':'Votre demande n’a pas pu être envoyée',message:m}); } else { alert.textContent = m; alert.className = `alert-box ${ok ? 'alert-success' : 'alert-error'}`; alert.hidden = false; } };
    try {
      const me = await fetch('/api/auth/me', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      const session = await me.json();
      if (session.authenticated) {
        try {
          const d = await window.NT.api('/api/profile');
          form.elements.phone.value = d.user.phone || '';
          form.elements.city.value = d.user.city || '';
          form.elements.quarter.value = d.user.quarter || '';
          form.elements.visitorName.value = d.user.username || '';
          form.elements.visitorEmail.value = d.user.email || '';
          form.elements.visitorName.closest('.form-group')?.setAttribute('hidden', 'hidden');
          form.elements.visitorEmail.closest('.form-group')?.setAttribute('hidden', 'hidden');
        } catch {}
      }
    } catch {}

    const date = form.elements.preferredDate;
    date.min = new Date().toISOString().slice(0, 10);
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        const d = await window.NT.api('/api/requests', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            service: form.elements.service.value,
            phone: form.elements.phone.value.trim(),
            city: form.elements.city.value.trim(),
            quarter: form.elements.quarter.value.trim(),
            preferredDate: form.elements.preferredDate.value,
            preferredTime: form.elements.preferredTime.value,
            description: form.elements.description.value.trim(),
            visitorName: form.elements.visitorName.value.trim(),
            visitorEmail: form.elements.visitorEmail.value.trim()
          })
        });
        window.NT.popup({type:'success',title:'Merci pour votre confiance !',message:'Votre demande a bien été reçue par NOUH-TECH SERVICE. Notre équipe va examiner votre besoin et vous contacter pour la suite.',reference:d.request.trackingCode,actions:[{label:'Suivre ma demande',href:'/suivre-ma-demande.html',primary:true},{label:'Retour à l’accueil',href:'/index.html'}]});
      } catch (err) { show(err.message); }
      finally { btn.disabled = false; }
    });
  });
})();
