/* V6.1: applique le thème mémorisé avant le rendu CSS pour éviter un flash de thème. */
(() => {
  'use strict';
  const allowed = new Set(['aurora', 'dark']);
  let theme = 'aurora';
  try {
    const saved = window.localStorage.getItem('nt-theme');
    if (allowed.has(saved)) theme = saved;
  } catch (_) {
    /* Le thème Stylé reste utilisé si le stockage navigateur est indisponible. */
  }
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = 'dark';
  const themeColor = ({ aurora: '#071411', dark: '#111418' })[theme];
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute('content', themeColor));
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
  } catch (_) { /* Thème et accent par défaut si le stockage est indisponible. */ }
})();
