/* Initialise la couleur d'accentuation mémorisée avant le rendu CSS.
   Le site utilise un thème sombre unique (data-theme="dark" dans le HTML) :
   aucun basculement de thème n'est proposé. */
(() => {
  'use strict';
  document.documentElement.dataset.theme = 'dark';
  document.documentElement.style.colorScheme = 'dark';
  try {
    const accent = window.localStorage.getItem('nt-accent');
    if (typeof accent === 'string' && /^#[0-9a-f]{6}$/i.test(accent)) {
      document.documentElement.style.setProperty('--accent', accent);
      document.documentElement.style.setProperty('--accent-2', accent);
      const channels = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16) / 255);
      const linear = channels.map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
      const luminance = linear[0] * .2126 + linear[1] * .7152 + linear[2] * .0722;
      document.documentElement.style.setProperty('--text-on-accent', (1.05 / (luminance + .05)) >= ((luminance + .05) / .05) ? '#ffffff' : '#101712');
      document.documentElement.style.setProperty('--focus-ring', accent);
    }
  } catch (_) { /* Accent par défaut si le stockage est indisponible. */ }
})();
