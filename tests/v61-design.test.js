'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const publicDir = path.join(__dirname, '..', 'public');
const css = fs.readFileSync(path.join(publicDir, 'css', 'style.css'), 'utf8');
const app = fs.readFileSync(path.join(publicDir, 'js', 'app.js'), 'utf8');
const themeInit = fs.readFileSync(path.join(publicDir, 'js', 'theme-init.js'), 'utf8');

test('toutes les pages utilisent le thème sombre unique, sans bouton de thème', () => {
  const pages = fs.readdirSync(publicDir).filter((f) => f.endsWith('.html'));
  for (const page of pages) {
    const html = fs.readFileSync(path.join(publicDir, page), 'utf8');
    assert.match(html, /<html lang="fr" data-theme="dark">/, `${page}: thème sombre unique absent`);
    assert.doesNotMatch(html, /data-theme="light"/, `${page}: thème clair encore présent`);
    assert.doesNotMatch(html, /data-nt-theme-slot|nt-theme-toggle|theme-init\.js/, `${page}: bouton ou init de thème encore présent`);
    assert.match(html, /name="theme-color" content="#0d1422"/i, `${page}: theme-color sombre absent`);
    assert.match(html, /<body[^>]*nt-v61-page/, `${page}: classe V6.1 initiale absente`);
    assert.match(html, /<header class="nt-topbar"/, `${page}: topbar initial absent`);
    assert.ok(html.indexOf('nt-topbar') < html.indexOf('<main') || !html.includes('<main'), `${page}: topbar inséré après le contenu`);
    assert.match(html, /\?v=6\.3-dark1/, `${page}: version cache-busting absente`);
  }
});

test('le thème sombre est le seul thème défini et il est forcé sans persistance', () => {
  assert.match(css, /:root\[data-theme="dark"\]/);
  assert.doesNotMatch(css, /data-theme="light"/);
  assert.doesNotMatch(css, /\.nt-theme-(toggle|menu|option|switcher)/);
  assert.match(themeInit, /dataset\.theme = 'dark'/);
  assert.doesNotMatch(themeInit, /nt-theme|\['light', 'dark'\]/);
  assert.doesNotMatch(app, /createThemeSwitcher|applyTheme|nt-theme|themechange/);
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

test('le manifeste démarre sur le thème sombre', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(publicDir, 'site.webmanifest'), 'utf8'));
  assert.equal(manifest.theme_color, '#0d1422');
  assert.equal(manifest.background_color, '#0d1422');
});

test('configuration App d’abord : la PWA démarre sur l’accueil sans changer son identité existante', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(publicDir, 'site.webmanifest'), 'utf8'));
  assert.equal(manifest.id, '/services1.html');
  assert.equal(manifest.start_url, '/index.html');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.scope, '/');
  const shortcutUrls = manifest.shortcuts.map((shortcut) => shortcut.url);
  assert.deepEqual(shortcutUrls, ['/demande.html', '/mes-demandes.html', '/suivre-ma-demande.html', '/galerie.html']);
});

test('les couleurs essentielles du thème sombre restent accessibles', () => {
  const block = css.match(/:root\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/);
  assert.ok(block, 'Tokens du thème sombre introuvables');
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
  assert.ok(contrast(tokens.text, tokens.bg) >= 4.5, 'Contraste texte/fond insuffisant');
  assert.ok(contrast(tokens.muted, tokens.surface) >= 4.5, 'Contraste du texte secondaire insuffisant');
  assert.ok(contrast(tokens['text-on-accent'], tokens.accent) >= 4.5, 'Contraste accent insuffisant');
  assert.match(css, /body\.nt-v61-page \.btn-danger \{ color: var\(--danger-contrast\); background: var\(--danger\)/);
});
