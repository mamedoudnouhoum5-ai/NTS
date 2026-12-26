(() => {
  'use strict';
  document.addEventListener('DOMContentLoaded', async () => {
    const form = document.getElementById('request-form');
    const alert = document.getElementById('request-alert');
    if (!form) return;
    const show = (m, ok = false) => { if(window.NT?.popup){ window.NT.popup({type:ok?'success':'error',title:ok?'Information':'Votre demande n’a pas pu être envoyée',message:m}); } else { alert.textContent = m; alert.className = `alert-box ${ok ? 'alert-success' : 'alert-error'}`; alert.hidden = false; } };
    const privacyNote = document.createElement('p');
    privacyNote.className = 'form-help';
    privacyNote.textContent = 'En mode hors-ligne, les informations de votre demande sont conservées sur cet appareil jusqu’à leur envoi. Vous pouvez supprimer une demande en attente depuis « Mes demandes ».';
    form.prepend(privacyNote);
    try { await window.NTSOfflineRequestsReady; } catch (error) { show(error.message); return; }
    const requiredFields = [...form.querySelectorAll('[required]')];
    const progress = document.createElement('section');
    progress.className = 'request-progress';
    progress.setAttribute('aria-labelledby', 'request-progress-title');
    progress.innerHTML = '<h2 id="request-progress-title">Votre demande</h2><progress max="100" value="0" aria-label="Progression du formulaire"></progress><p aria-live="polite"></p>';
    const progressText = progress.querySelector('p');
    const progressBar = progress.querySelector('progress');
    const updateProgress = () => {
      const completed = requiredFields.filter((field) => field.value.trim()).length;
      const value = requiredFields.length ? Math.round((completed / requiredFields.length) * 100) : 100;
      progressBar.value = value;
      progressText.textContent = completed === requiredFields.length
        ? 'Tout est prêt : vous pouvez envoyer votre demande.'
        : `${completed} sur ${requiredFields.length} informations obligatoires renseignées`;
    };
    const groups = [
      { before: 'service', title: '1. Choisissez un service', hint: 'Sélectionnez la prestation qui correspond à votre besoin.' },
      { before: 'visitorName', title: '2. Vos coordonnées', hint: 'Nous en avons besoin pour organiser l’intervention.' },
      { before: 'city', title: '3. Où intervenir ?', hint: 'Ajoutez un repère pour que notre équipe vous trouve facilement.' },
      { before: 'preferredDate', title: '4. Votre besoin et vos disponibilités', hint: 'Précisez le problème et, si vous le souhaitez, vos horaires.' }
    ];
    for (const group of groups) {
      const field = form.elements[group.before];
      const container = field?.closest('.form-group');
      if (!container) continue;
      const heading = document.createElement('div');
      heading.className = 'request-section-heading';
      const title = document.createElement('h2');
      title.textContent = group.title;
      const hint = document.createElement('p');
      hint.textContent = group.hint;
      heading.append(title, hint);
      container.before(heading);
    }
    form.querySelector('.form-grid')?.before(progress);
    requiredFields.forEach((field) => {
      field.addEventListener('input', updateProgress);
      field.addEventListener('change', updateProgress);
    });
    updateProgress();
    const date = form.elements.preferredDate;
    date.min = new Date().toISOString().slice(0, 10);
    const send = (payload, submissionId) => window.NT.api('/api/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, submissionId })
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      const btn = form.querySelector('button[type="submit"]');
      const originalLabel = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Enregistrement…';
      btn.setAttribute('aria-busy', 'true');
      try {
        const submissionId = window.NTSOfflineRequests.createId();
        const payload = {
          service: form.elements.service.value,
          phone: form.elements.phone.value.trim(),
          city: form.elements.city.value.trim(),
          quarter: form.elements.quarter.value.trim(),
          addressDetails: form.elements.addressDetails.value.trim(),
          preferredDate: form.elements.preferredDate.value,
          preferredTime: form.elements.preferredTime.value,
          description: form.elements.description.value.trim(),
          visitorName: form.elements.visitorName.value.trim(),
          visitorEmail: form.elements.visitorEmail.value.trim(),
          submissionId
        };
        await window.NTSOfflineRequests.enqueue(payload);
        try { await window.NTSOfflineRequests.registerBackgroundSync(); } catch (error) { console.warn('[OFFLINE REQUESTS] Synchronisation différée indisponible :', error.message); }
        if (navigator.onLine) {
          let result;
          try { result = await window.NTSOfflineRequests.flushPending(send); } catch (error) {
            if (!error.syncPending) throw error;
            form.reset();
            show('Votre demande est enregistrée sur cet appareil et sera transmise dès le retour de la connexion.', true);
            return;
          }
          const sent = result.completed.find((item) => item.id === submissionId);
          if (sent) {
            window.NT.popup({type:'success',title:'Merci pour votre confiance !',message:`Votre demande a bien été reçue. Votre identifiant client est ${sent.result.clientCode} : notez-le pour retrouver toutes vos demandes dans « Mes demandes ».`,reference:sent.result.trackingCode,actions:[{label:'Voir mes demandes',href:'/mes-demandes.html',primary:true},{label:'Retour à l’accueil',href:'/index.html'}]});
            form.reset();
            return;
          }
          const blocked = result.blocked.find((item) => item.id === submissionId);
          if (blocked) {
            show(`La demande n’a pas pu être transmise : ${blocked.lastError} Vous pouvez la supprimer depuis « Mes demandes » et la déposer à nouveau.`);
            return;
          }
        }
        form.reset();
        show('Votre demande est enregistrée sur cet appareil et sera transmise dès le retour de la connexion. Elle reste visible dans « Mes demandes ».', true);
      } catch (error) {
        show(error.message);
      }
      finally {
        btn.disabled = false;
        btn.textContent = originalLabel;
        btn.removeAttribute('aria-busy');
      }
    });
  });
})();
