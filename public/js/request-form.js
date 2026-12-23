(() => {
  'use strict';
  document.addEventListener('DOMContentLoaded', async () => {
    const form = document.getElementById('request-form');
    const alert = document.getElementById('request-alert');
    if (!form) return;
    const show = (m, ok = false) => { if(window.NT?.popup){ window.NT.popup({type:ok?'success':'error',title:ok?'Information':'Votre demande n’a pas pu être envoyée',message:m}); } else { alert.textContent = m; alert.className = `alert-box ${ok ? 'alert-success' : 'alert-error'}`; alert.hidden = false; } };
    const date = form.elements.preferredDate;
    date.min = new Date().toISOString().slice(0, 10);
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      // Mode invité : sans connexion, la demande ne peut pas partir.
      // On bloque proprement, sans appel réseau ni file d'attente silencieuse.
      if (!navigator.onLine) {
        show('Vous êtes hors-ligne (mode invité) : reconnectez-vous à internet pour envoyer votre demande. Votre saisie reste affichée, rien n’est perdu.');
        return;
      }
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
            addressDetails: form.elements.addressDetails.value.trim(),
            preferredDate: form.elements.preferredDate.value,
            preferredTime: form.elements.preferredTime.value,
            description: form.elements.description.value.trim(),
            visitorName: form.elements.visitorName.value.trim(),
            visitorEmail: form.elements.visitorEmail.value.trim()
          })
        });
        window.NT.popup({type:'success',title:'Merci pour votre confiance !',message:`Votre demande a bien été reçue. Votre identifiant client est ${d.clientCode} : notez-le pour retrouver toutes vos demandes dans « Mes demandes ».`,reference:d.trackingCode,actions:[{label:'Voir mes demandes',href:'/mes-demandes.html',primary:true},{label:'Retour à l’accueil',href:'/index.html'}]});
      } catch (err) { show(err.message); }
      finally { btn.disabled = false; }
    });
  });
})();
