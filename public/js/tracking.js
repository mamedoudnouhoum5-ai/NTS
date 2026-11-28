(() => {
  'use strict';
  const labels = {pending:'Demande reçue',review:'Demande en cours d’analyse',scheduled:'Intervention planifiée',in_progress:'Intervention en cours',completed:'Demande terminée',cancelled:'Demande annulée'};
  const texts = {pending:'Votre demande a été enregistrée. Elle attend son traitement.',review:'Votre demande est actuellement examinée par l’équipe.',scheduled:'Une intervention ou un rendez-vous a été planifié.',in_progress:'Le traitement de votre demande est en cours.',completed:'Le traitement de votre demande est terminé.',cancelled:'Cette demande a été clôturée sans suite.'};
  document.addEventListener('DOMContentLoaded',()=>{
    const form=document.getElementById('tracking-form'), status=document.getElementById('tracking-status'), result=document.getElementById('tracking-result');
    if(!form)return;
    const show=(msg,ok=false)=>{status.textContent=msg;status.className=`alert-box ${ok?'alert-success':'alert-error'}`;status.hidden=false};
    form.addEventListener('submit',async e=>{
      e.preventDefault(); if(!form.reportValidity())return;
      const btn=form.querySelector('button[type="submit"]'); btn.disabled=true; result.hidden=true; status.hidden=true;
      try{
        const ref=form.elements.reference.value.trim().toUpperCase();
        const r=await fetch(`/api/requests/track/${encodeURIComponent(ref)}`,{credentials:'same-origin',headers:{Accept:'application/json'}});
        const d=await r.json(); if(!r.ok)throw new Error(d.error||'Référence introuvable.');
        document.getElementById('tracking-title').textContent=labels[d.status]||'Statut disponible';
        document.getElementById('tracking-text').textContent=texts[d.status]||'Le statut de votre demande est disponible.';
        document.getElementById('tracking-updated').textContent=`Dernière mise à jour : ${new Date(d.updatedAt).toLocaleString('fr-FR',{dateStyle:'medium',timeStyle:'short'})}`;
        result.hidden=false; show('Référence reconnue. Voici le statut général de votre demande.',true);
      }catch(err){show(err.message||'Impossible de consulter cette référence.');}
      finally{btn.disabled=false;}
    });
  });
})();
