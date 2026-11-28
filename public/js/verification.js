(() => {
  'use strict';
  document.addEventListener('DOMContentLoaded', async () => {
    const form = document.getElementById('otp-form');
    const inputs = [...document.querySelectorAll('.otp-input')];
    const submit = document.getElementById('verify-btn');
    const alert = document.getElementById('otp-alert');
    const resend = document.getElementById('resend-btn');
    const resendBox = document.getElementById('resend-box');
    const timer = document.getElementById('timer');
    const subtitle = document.getElementById('verification-subtitle');
    const setup = document.getElementById('totp-setup');
    const recoveryForm = document.getElementById('recovery-form');
    const recoveryPanel = document.getElementById('recovery-codes-panel');
    const recoveryList = document.getElementById('recovery-codes-list');
    const recoverySaved = document.getElementById('recovery-saved');
    if (!form) return;

    let interval = null;
    let method = 'email';
    const show = message => { alert.textContent = message; alert.hidden = false; };
    const safeDestination = async () => {
      const me = await fetch('/api/auth/me', { credentials: 'same-origin' }).then(response => response.json());
      const next = new URLSearchParams(location.search).get('next');
      const safe = next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') && !next.startsWith('/api/') ? next : '';
      return ['admin','owner'].includes(me.role) ? (safe || '/admin.html') : (safe || '/profil.html');
    };
    const redirectAfterAuth = async () => { location.href = await safeDestination(); };
    const startTimer = () => {
      clearInterval(interval);
      let seconds = 60;
      if (timer) timer.textContent = seconds;
      if (resend) resend.disabled = true;
      interval = setInterval(() => {
        seconds -= 1;
        if (timer) timer.textContent = seconds;
        if (seconds <= 0) { clearInterval(interval); if (resend) resend.disabled = false; }
      }, 1000);
    };
    const showRecoveryCodes = codes => {
      recoveryList.replaceChildren(...(codes || []).map(value => { const li=document.createElement('li');li.textContent=value;return li; }));
      form.hidden=true;recoveryForm.hidden=true;resendBox.hidden=true;setup.hidden=true;recoveryPanel.hidden=false;
      subtitle.textContent='Votre authentificateur est activé. Sauvegardez vos codes de récupération avant de terminer.';
    };
    const applyChallengeInfo = info => {
      method = info.method || 'email';
      if (method === 'totp-complete') { showRecoveryCodes(info.recoveryCodes || []); return; }
      if (method === 'totp-enroll') {
        subtitle.textContent = 'Configurez votre application d’authentification, puis saisissez son code TOTP.';
        setup.hidden = false;
        document.getElementById('totp-secret').textContent = info.totpSecret || '';
        document.getElementById('totp-uri').textContent = info.otpauthUrl || '';
        recoveryForm.hidden = true;
        resendBox.hidden = true;
      } else if (method === 'totp') {
        subtitle.textContent = 'Saisissez le code à six chiffres de votre application d’authentification.';
        setup.hidden = true;
        recoveryForm.hidden = false;
        resendBox.hidden = true;
      } else {
        subtitle.textContent = 'Entrez les six chiffres envoyés à l’adresse email associée à votre compte.';
        setup.hidden = true;
        recoveryForm.hidden = true;
        resendBox.hidden = false;
        startTimer();
      }
    };

    try {
      const info = await window.NT.api('/api/auth/challenge-info', { headers: { Accept: 'application/json' } });
      applyChallengeInfo(info);
    } catch (error) { show(error.message); form.hidden = true; return; }

    inputs.forEach((input, index) => {
      input.addEventListener('input', () => {
        input.value = input.value.replace(/\D/g, '').slice(0, 1);
        if (input.value && index < inputs.length - 1) inputs[index + 1].focus();
      });
      input.addEventListener('keydown', event => {
        if (event.key === 'Backspace' && !input.value && index) inputs[index - 1].focus();
      });
      input.addEventListener('paste', event => {
        const text = (event.clipboardData || window.clipboardData).getData('text').replace(/\D/g, '').slice(0, 6);
        if (!text) return;
        event.preventDefault();
        text.split('').forEach((character, index) => { if (inputs[index]) inputs[index].value = character; });
        inputs[Math.min(text.length, 6) - 1]?.focus();
      });
    });

    form.addEventListener('submit', async event => {
      event.preventDefault();
      const code = inputs.map(input => input.value).join('');
      if (!/^\d{6}$/.test(code)) { show('Veuillez saisir les six chiffres.'); return; }
      submit.disabled = true;
      try {
        const result = await window.NT.api('/api/auth/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
        if (Array.isArray(result.recoveryCodes) && result.recoveryCodes.length) { showRecoveryCodes(result.recoveryCodes); return; }
        await redirectAfterAuth();
      } catch (error) { show(error.message); }
      finally { submit.disabled = false; }
    });

    if (resend) resend.addEventListener('click', async () => {
      resend.disabled = true;
      try { await window.NT.api('/api/auth/resend-code', { method: 'POST' }); show('Un nouveau code a été envoyé.'); startTimer(); }
      catch (error) { show(error.message); resend.disabled = false; }
    });

    recoveryForm.addEventListener('submit', async event => {
      event.preventDefault();
      const code = document.getElementById('recovery-code').value.trim();
      const button = recoveryForm.querySelector('button');
      button.disabled = true;
      try {
        await window.NT.api('/api/auth/recover-totp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
        const info = await window.NT.api('/api/auth/challenge-info', { headers: { Accept: 'application/json' } });
        applyChallengeInfo(info);
        show('Ancien authentificateur révoqué. Configurez le nouveau secret affiché.');
        document.getElementById('recovery-code').value = '';
        inputs.forEach(input => { input.value = ''; });
      } catch (error) { show(error.message); }
      finally { button.disabled = false; }
    });

    recoverySaved.addEventListener('click', async () => {
      recoverySaved.disabled=true;
      try { await window.NT.api('/api/auth/complete-totp-enrollment',{method:'POST'}); await redirectAfterAuth(); }
      catch(error) { show(error.message); recoverySaved.disabled=false; }
    });
  });
})();
