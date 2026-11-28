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
  assert.ok(pages.length >= 24);
  for (const page of pages) {
    const html = fs.readFileSync(path.join(publicDir, page), 'utf8');
    const initIndex = html.indexOf('/js/theme-init.js');
    const cssIndex = html.indexOf('/css/style.css');
    assert.ok(initIndex >= 0, `${page}: theme-init.js absent`);
    assert.ok(cssIndex > initIndex, `${page}: thème initialisé après le CSS`);
    assert.match(html, /name="color-scheme" content="light dark"/i, `${page}: color-scheme absent`);
    assert.match(html, /name="theme-color" content="#F3F7F4"/i, `${page}: theme-color clair absent`);
  }
});

test('le thème initial est clair et seules trois valeurs sont acceptées', () => {
  assert.match(themeInit, /let theme = 'light'/);
  assert.match(themeInit, /new Set\(\['light', 'aurora', 'dark'\]\)/);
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

test('la navigation fournit les quatre destinations mobiles demandées et une ouverture Plus', () => {
  for (const href of ['/index.html', '/services1.html', '/demande.html', '/profil.html']) {
    assert.ok(app.includes(`href: '${href}'`), `Destination mobile absente: ${href}`);
  }
  assert.match(app, /mobileItems = \[navigation\[0\], navigation\[1\], navigation\[2\], navigation\[5\]\]/);
  assert.match(app, /nt-more-trigger/);
  assert.match(app, /role="dialog" aria-modal="true"/);
  assert.match(app, /event\.key === 'Tab'/);
  assert.match(app, /event\.key === 'Escape'/);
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

test('le manifeste démarre sur le thème clair', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(publicDir, 'site.webmanifest'), 'utf8'));
  assert.equal(manifest.theme_color, '#F3F7F4');
  assert.equal(manifest.background_color, '#F3F7F4');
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
