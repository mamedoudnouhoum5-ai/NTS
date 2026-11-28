(() => {
  'use strict';
  const labels={pending:'En attente',review:'En étude',scheduled:'Planifiée',in_progress:'En cours',completed:'Terminée',cancelled:'Annulée'};
  const quoteLabels={none:'Aucun devis',draft:'Devis en préparation',sent:'Devis à confirmer',accepted:'Devis accepté',declined:'Devis refusé'};
  const money=v=>v==null?'—':`${Number(v).toLocaleString('fr-FR')} XOF`;
  const $=s=>document.querySelector(s);
  const show=(m,ok=false)=>{const a=$('#requests-alert');a.textContent=m;a.className=`alert-box ${ok?'alert-success':'alert-error'}`;a.hidden=false};
  async function loadNotifications(){
    const box=$('#notifications-list');if(!box)return;const items=await window.NT.api('/api/notifications');box.replaceChildren();const unread=items.filter(n=>!n.readAt).length;const unreadWidget=$('#client-stat-unread');if(unreadWidget)unreadWidget.textContent=String(unread);$('#notification-count-panel').textContent=unread?`${unread} non lue${unread>1?'s':''}`:'Tout est à jour';
    if(!items.length){const p=document.createElement('p');p.className='empty-state';p.textContent='Aucune notification.';box.appendChild(p);return}
    items.forEach(n=>{const a=document.createElement('article');a.className=`notification ${n.readAt?'read':''}`;const h=document.createElement('h3');h.textContent=n.title;const p=document.createElement('p');p.textContent=n.message;const s=document.createElement('small');s.className='form-help';s.textContent=n.createdAt?new Date(n.createdAt+'Z').toLocaleString('fr-FR'):'';a.append(h,p,s);if(!n.readAt){const b=document.createElement('button');b.className='btn-link';b.type='button';b.textContent='Marquer comme lue';b.addEventListener('click',async()=>{await window.NT.api(`/api/notifications/${n.id}/read`,{method:'PATCH'});loadNotifications()});a.appendChild(b)}box.appendChild(a)})
  }
  async function loadRequests(){
    const list=$('#requests-list');try{const items=await window.NT.api('/api/requests');list.replaceChildren();updateClientStats(items);if(!items.length){const e=document.createElement('div');e.className='empty-state';e.textContent='Aucune demande pour le moment.';list.appendChild(e);return}
      items.forEach(x=>{const card=document.createElement('article');card.className='request-card';card.dataset.status=x.status;const head=document.createElement('div');head.className='request-head';const h=document.createElement('h2');h.textContent=`#${String(x.id).padStart(5,'0')} — ${x.service}`;const st=document.createElement('span');st.className=`status ${x.status}`;st.textContent=labels[x.status]||x.status;head.append(h,st);card.appendChild(head);
        const p=document.createElement('p');p.textContent=x.description;card.appendChild(p);const meta=document.createElement('div');meta.className='meta';[`${x.city} — ${x.quarter}`,x.phone,x.preferredDate?`Souhait : ${x.preferredDate}`:null,x.preferredTime?`Créneau souhaité : ${x.preferredTime}`:null,x.scheduledDate?`Rendez-vous : ${x.scheduledDate}${x.scheduledTime?' à '+x.scheduledTime:''}`:null].filter(Boolean).forEach(v=>{const s=document.createElement('span');s.textContent=v;meta.appendChild(s)});card.appendChild(meta);
        if(x.quoteStatus&&x.quoteStatus!=='none'){const q=document.createElement('div');q.className='quote-box';const p2=document.createElement('p');p2.textContent=`${quoteLabels[x.quoteStatus]||'Devis'}${x.quoteAmount!=null?' · '+money(x.quoteAmount):''}`;q.appendChild(p2);if(x.quoteStatus==='sent'){const actions=document.createElement('div');actions.className='actions';[['accepted','Accepter le devis','btn btn-primary'],['declined','Refuser le devis','btn btn-secondary']].forEach(([decision,text,cls])=>{const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=text;b.addEventListener('click',async()=>{b.disabled=true;try{await window.NT.api(`/api/requests/${x.id}/quote`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({decision})});await loadRequests();await loadNotifications()}catch(e){show(e.message)}finally{b.disabled=false}});actions.appendChild(b)});q.appendChild(actions)}card.appendChild(q)}
        if(x.quoteAmount){const b=document.createElement('a');b.className='btn btn-secondary';b.href=`/document.html?id=${x.id}&type=quote`;b.textContent='Voir le devis';card.appendChild(b)}
        if(x.invoiceNumber){const q=document.createElement('div');q.className='quote-box';const p3=document.createElement('p');p3.textContent=`Facture ${x.invoiceNumber} · ${money(x.invoiceAmount)}`;q.appendChild(p3);const b=document.createElement('a');b.className='btn btn-secondary';b.href=`/document.html?id=${x.id}&type=invoice`;b.textContent='Imprimer / PDF';q.appendChild(b);card.appendChild(q)}
        const history=document.createElement('div');history.className='history';const hb=document.createElement('button');hb.className='btn btn-secondary';hb.type='button';hb.textContent='Afficher l’historique';hb.addEventListener('click',async()=>{hb.disabled=true;try{const events=await window.NT.api(`/api/requests/${x.id}/history`);history.replaceChildren();events.forEach(e=>{const r=document.createElement('div');r.className='history-item';r.textContent=`${new Date(e.createdAt+'Z').toLocaleString('fr-FR')} — ${labels[e.status]||e.status}${e.adminNote?' — '+e.adminNote:''}`;history.appendChild(r)})}catch(e){show(e.message)}finally{hb.disabled=false}});card.append(hb,history);list.appendChild(card)})
    }catch(e){show(e.message);if(/Authentification/i.test(e.message))setTimeout(()=>location.href='/login.html',700)}
  }
  function updateClientStats(items) {
    const total = items.length;
    const completed = items.filter((item) => item.status === 'completed').length;
    const open = items.filter((item) => !['completed', 'cancelled'].includes(item.status)).length;
    const values = { 'client-stat-total': total, 'client-stat-open': open, 'client-stat-completed': completed };
    Object.entries(values).forEach(([id, value]) => { const node = document.getElementById(id); if (node) node.textContent = String(value); });
  }
  function applyClientRequestFilter(filter = 'all') {
    document.querySelectorAll('#requests-list .request-card').forEach((card) => {
      const status = card.dataset.status;
      card.hidden = filter === 'open' ? ['completed', 'cancelled'].includes(status) : filter === 'completed' ? status !== 'completed' : false;
    });
  }
  document.addEventListener('nt:request-filter', (event) => applyClientRequestFilter(event.detail?.filter || 'all'));
  document.addEventListener('DOMContentLoaded',async()=>{try{await loadRequests();await loadNotifications()}catch{}$('#mark-all-read')?.addEventListener('click',async()=>{try{await window.NT.api('/api/notifications/read-all',{method:'POST'});await loadNotifications()}catch(e){show(e.message)}})});
})();