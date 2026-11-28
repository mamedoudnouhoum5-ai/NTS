'use strict';

/* Google Analytics 4 — mode de consentement de base.
 * Aucun script Google n'est chargé tant que le visiteur n'a pas accepté les statistiques.
 */
(() => {
  const MEASUREMENT_ID = 'G-BSS2BLJ3JX';
  const STORAGE_KEY = 'nouhTechPrivacyConsentV1';
  const CONSENT_VERSION = 1;

  const readConsent = () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed.version !== CONSENT_VERSION || !['accepted', 'rejected'].includes(parsed.choice)) return null;
      return parsed;
    } catch (_) { return null; }
  };

  const saveConsent = (choice) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: CONSENT_VERSION, choice, updatedAt: new Date().toISOString() }));
    } catch (_) {
      // Si le stockage local est indisponible, ne pas activer les statistiques.
    }
  };

  const loadAnalytics = () => {
    if (window.__nouhTechAnalyticsLoaded) return;
    window.__nouhTechAnalyticsLoaded = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function gtag() { window.dataLayer.push(arguments); };
    window.gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    window.gtag('js', new Date());
    window.gtag('config', MEASUREMENT_ID, { anonymize_ip: true });
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(MEASUREMENT_ID)}`;
    script.referrerPolicy = 'strict-origin-when-cross-origin';
    script.onerror = () => { window.__nouhTechAnalyticsLoaded = false; };
    document.head.appendChild(script);
  };

  const disableAnalytics = () => {
    if (typeof window.gtag === 'function') window.gtag('consent', 'update', { analytics_storage: 'denied' });
    // Suppression des cookies GA de première partie si le visiteur retire son accord.
    document.cookie.split(';').forEach((part) => {
      const name = part.split('=')[0].trim();
      if (name === '_ga' || name.startsWith('_ga_') || name === '_gid' || name === '_gat') {
        document.cookie = `${name}=; Max-Age=0; path=/; SameSite=Lax`;
      }
    });
  };

  const removeBanner = () => document.getElementById('nt-cookie-consent')?.remove();

  const showBanner = () => {
    if (document.getElementById('nt-cookie-consent')) return;
    const banner = document.createElement('section');
    banner.id = 'nt-cookie-consent';
    banner.className = 'nt-cookie-consent';
    banner.setAttribute('role', 'dialog');
    banner.setAttribute('aria-labelledby', 'nt-cookie-title');
    banner.setAttribute('aria-describedby', 'nt-cookie-description');
    banner.innerHTML = `
      <div class="nt-cookie-copy">
        <h2 id="nt-cookie-title">Votre confidentialité compte</h2>
        <p id="nt-cookie-description">Nous utilisons des cookies nécessaires au fonctionnement du site. Avec votre accord, Google Analytics mesure la fréquentation pour nous aider à améliorer le site. Si vous refusez, le script Google Analytics n'est pas chargé. Vous pourrez modifier votre choix à tout moment.</p>
        <a href="/politique-confidentialite.html">Lire la politique de confidentialité</a>
      </div>
      <div class="nt-cookie-actions">
        <button type="button" class="nt-cookie-button nt-cookie-accept" data-consent-choice="accepted">Accepter les statistiques</button>
        <button type="button" class="nt-cookie-button nt-cookie-reject" data-consent-choice="rejected">Refuser</button>
      </div>`;
    document.body.appendChild(banner);
    banner.addEventListener('click', (event) => {
      const button = event.target.closest('[data-consent-choice]');
      if (!button) return;
      const choice = button.dataset.consentChoice;
      saveConsent(choice);
      if (choice === 'accepted' && readConsent()?.choice === 'accepted') loadAnalytics();
      else disableAnalytics();
      removeBanner();
    });
  };

  const addSettingsShortcut = () => {
    if (document.getElementById('nt-cookie-settings')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'nt-cookie-settings';
    button.className = 'nt-cookie-settings';
    button.textContent = 'Préférences cookies';
    button.setAttribute('aria-label', 'Modifier les préférences de confidentialité');
    button.addEventListener('click', showBanner);
    document.body.appendChild(button);
  };

  const initialize = () => {
    addSettingsShortcut();
    const consent = readConsent();
    if (consent?.choice === 'accepted') loadAnalytics();
    else if (!consent) showBanner();

    document.querySelectorAll('[data-open-cookie-settings]').forEach((element) => {
      element.addEventListener('click', (event) => {
        event.preventDefault();
        showBanner();
      });
    });
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
  else initialize();
})();
