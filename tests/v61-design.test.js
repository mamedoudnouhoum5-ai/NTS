'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const publicDir = path.join(root, 'public');
const css = fs.readFileSync(path.join(publicDir, 'css', 'style.css'), 'utf8');
const app = fs.readFileSync(path.join(publicDir, 'js', 'app.js'), 'utf8');
const themeInit = fs.readFileSync(path.join(publicDir, 'js', 'theme-init.js'), 'utf8');
const pages = fs.readdirSync(publicDir).filter((file) => file.endsWith('.html'));

test('toutes les pages chargent le thème mémorisé avant la feuille CSS', () => {
  assert.ok(pages.length >= 20);
  for (const page of pages) {
    const html = fs.readFileSync(path.join(publicDir, page), 'utf8');
    const initIndex = html.indexOf('/js/theme-init.js');
    const cssIndex = html.indexOf('/css/style.css');
    assert.ok(initIndex >= 0, `${page}: theme-init.js absent`);
    assert.ok(cssIndex > initIndex, `${page}: thème initialisé après le CSS`);
    assert.match(html, /name="color-scheme" content="dark"/i, `${page}: color-scheme absent`);
    assert.match(html, /name="theme-color" content="#071411"/i, `${page}: theme-color Aurora absent`);
  }
});

test('le thème initial est Aurora et seules deux valeurs sont acceptées', () => {
  assert.match(themeInit, /let theme = 'aurora'/);
  assert.match(themeInit, /new Set\(\['aurora', 'dark'\]\)/);
  assert.match(themeInit, /getItem\('nt-theme'\)/);
});

test('les trois thèmes possèdent leurs propres tokens de couleur et de surface', () => {
  for (const theme of ['light', 'aurora', 'dark']) {
    assert.match(css, new RegExp(`:root\\[data-theme="${theme}"\\]`));
  }
  assert.match(css, /--card-bg:\s*#ffffff/i);
  assert.match(css, /--brand-green:\s*#0d4033/i);
  assert.match(css, /--sidebar-active:\s*#c9f2d7/i);
});

test('la préférence sélectionnée est persistée et met à jour theme-color', () => {
  assert.match(app, /localStorage\.setItem\('nt-theme', selected\)/);
  assert.match(app, /meta\[name="theme-color"\]/);
  assert.match(app, /dispatchEvent\(new CustomEvent\('nt:themechange'/);
  assert.match(app, /Thème : \$\{themeLabel/);
});

test('la navigation mobile est pré-rendue dans les pages avec quatre destinations et un menu Plus', () => {
  const expected = ['/index.html', '/services1.html', '/demande.html', '/galerie.html'];
  const mobilePages = pages.filter((page) => !['login.html', 'register.html', 'verification.html', 'reset-password.html', '404.html', 'document.html'].includes(page));
  for (const page of mobilePages) {
    const html = fs.readFileSync(path.join(publicDir, page), 'utf8');
    assert.match(html, /class="nt-mobile-nav-inner"/, `${page}: conteneur mobile absent`);
    for (const href of expected) assert.ok(html.includes(`href="${href}"`), `${page}: destination mobile absente ${href}`);
    assert.match(html, /class="nt-more-trigger"/, `${page}: action Plus absente`);
  }
  assert.match(app, /nt-more-trigger/);
  assert.match(app, /role="dialog" aria-modal="true"/);
  assert.match(app, /event\.key === 'Tab'/);
  assert.match(app, /event\.key === 'Escape'/);
});

test('le conteneur mobile du thème clair est noir, ses textes/icônes sont blancs et l’icône active est dorée', () => {
  assert.match(css, /:root\[data-theme="light"\] \.nt-mobile-nav-inner[\s\S]*?background:\s*#080b09/i);
  assert.match(css, /:root\[data-theme="light"\] \.nt-mobile-nav-inner \.nt-mobile-link[\s\S]*?color:\s*#fff/i);
  assert.match(css, /border:\s*2px solid #e2c16c/i);
});

test('les pages fournissent le shell V6.1 avant tout ancien header et avant le contenu', () => {
  for (const page of pages) {
    const html = fs.readFileSync(path.join(publicDir, page), 'utf8');
    assert.match(html, /<body[^>]*nt-v61-page/ , `${page}: classe V6.1 initiale absente`);
    assert.match(html, /<header class="nt-topbar"/ , `${page}: topbar initial absent`);
    assert.ok(html.indexOf('nt-topbar') < html.indexOf('<main') || !html.includes('<main'), `${page}: topbar inséré après le contenu`);
    assert.match(html, /\?v=6\.1\.2-fix1/, `${page}: version cache-busting absente`);
  }
});

test('la navigation bureau utilise des SVG, des libellés au survol et un état actif', () => {
  assert.match(app, /createElementNS\('http:\/\/www\.w3\.org\/2000\/svg'/);
  assert.match(app, /data-tooltip/);
  assert.match(app, /aria-current/);
  assert.match(css, /\.nt-side-link:hover::after/);
  assert.match(css, /\.nt-side-link\[aria-current="page"\]/);
});

test('les pages authentification gardent une carte centrée et la navigation adaptative est responsive', () => {
  assert.match(css, /body\.nt-auth-page \.auth-wrapper/);
  assert.match(css, /body\.nt-auth-page \.auth-card/);
  assert.match(css, /@media \(max-width: 980px\)/);
  assert.match(css, /\.nt-mobile-nav\s*\{/);
  assert.match(css, /body\.nt-v61-page main\.container/);
});

test('les cartes ont une transition de survol et la réduction de mouvement reste active', () => {
  assert.match(css, /\.service-card:hover[\s\S]*?transform:\s*translateY\(-4px\)/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /transition-duration:\s*\.01ms\s*!important/);
});

test('le manifeste démarre sur le thème Aurora', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(publicDir, 'site.webmanifest'), 'utf8'));
  assert.equal(manifest.theme_color, '#071411');
  assert.equal(manifest.background_color, '#071411');
});


test('les couleurs essentielles du thème clair respectent un contraste AA de 4,5:1', () => {
  const block = css.match(/:root\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/);
  assert.ok(block, 'Tokens du thème clair introuvables');
  const tokens = Object.fromEntries([...block[1].matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((match) => [match[1], match[2]]));
  const luminance = (hex) => {
    const channels = [0, 2, 4].map((offset) => parseInt(hex.slice(1 + offset, 3 + offset), 16) / 255);
    const linear = channels.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  };
  const contrast = (foreground, background) => {
    const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
    return (values[0] + 0.05) / (values[1] + 0.05);
  };
  const pairs = [
    ['text', 'bg'], ['muted', 'surface'], ['text-on-accent', 'accent'],
    ['text-on-accent', 'accent-2'], ['danger-contrast', 'danger'],
    ['sidebar-active-text', 'sidebar-active'], ['brand-text', 'brand-green'],
    ['status-pending-text', 'status-pending-bg'], ['status-review-text', 'status-review-bg'],
    ['status-scheduled-text', 'status-scheduled-bg'], ['status-progress-text', 'status-progress-bg'],
    ['status-completed-text', 'status-completed-bg'],
    ['status-cancelled-text', 'status-cancelled-bg']
  ];
  // Le texte du bandeau est blanc, non variable CSS ; le couple est contrôlé séparément.
  for (const [foreground, background] of pairs.slice(0, 6).concat(pairs.slice(7))) {
    assert.ok(tokens[foreground] && tokens[background], `Token manquant: ${foreground}/${background}`);
    assert.ok(contrast(tokens[foreground], tokens[background]) >= 4.5, `Contraste insuffisant: ${foreground}/${background}`);
  }
  assert.ok(contrast('#ffffff', tokens['brand-green']) >= 4.5, 'Contraste du bandeau insuffisant');
  assert.match(css, /body\.nt-v61-page \.btn-danger \{ color: var\(--danger-contrast\); background: var\(--danger\)/);
});
