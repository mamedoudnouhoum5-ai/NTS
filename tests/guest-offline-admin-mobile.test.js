'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

test('mode invité : les pages services, FAQ, réalisations et galerie sont consultables hors-ligne', () => {
  const sw = read('public/sw.js');
  assert.match(sw, /nts-guest-/);
  assert.match(sw, /GUEST_PAGES/);
  assert.match(sw, /\/services1\.html/);
  assert.match(sw, /\/faq\.html/);
  assert.match(sw, /\/realisations\.html/);
  assert.match(sw, /\/galerie\.html/);
  assert.match(sw, /caches\.match\(request, \{ ignoreSearch: true \}\)/);
  assert.match(sw, /ONLINE_ONLY_PAGES/);
  assert.match(sw, /Mode invité|mode invité/i);
});

test('mode invité : seules les lectures publiques catalogue/galerie sont mises en cache, jamais les données privées', () => {
  const sw = read('public/sw.js');
  assert.match(sw, /request\.method !== 'GET'/);
  assert.match(sw, /url\.pathname === '\/api\/services'/);
  assert.match(sw, /url\.pathname === '\/api\/gallery'/);
  assert.match(sw, /url\.pathname\.startsWith\('\/api\/'\)/);
  assert.match(sw, /url\.pathname\.startsWith\('\/admin'/);
  assert.match(sw, /slice\(0, 8\)/);
  assert.match(sw, /size <= 2621440/);
});

test('mode invité : la page hors-ligne explique la consultation libre et la connexion requise pour envoyer', () => {
  const offline = read('public/offline/index.html');
  assert.match(offline, /Mode invité/);
  assert.match(offline, /\/services1\.html/);
  assert.match(offline, /demande une connexion|connexion internet/i);
  assert.match(offline, /nt-guest-note/);
});

test('mode invité : le formulaire de demande est bloqué hors-ligne, sans envoi silencieux', () => {
  const form = read('public/js/request-form.js');
  assert.match(form, /navigator\.onLine/);
  assert.match(form, /hors-ligne \(mode invité\)/);
});

test('panel Android : la grille administrative passe en une seule colonne sur mobile', () => {
  const css = read('public/css/style.css');
  assert.match(css, /@media \(max-width: 980px\) \{\s*\.admin-layout \{\s*grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(css, /min-width: 0;\s*max-width: 100%;/);
});

test('panel Android : les tableaux défilent dans leur cadre sans dépasser l’écran', () => {
  const css = read('public/css/style.css');
  assert.match(css, /\.table-wrap \{\s*overflow-x: auto;/);
  assert.match(css, /\.admin-table \{\s*min-width: 640px;/);
  assert.match(css, /overflow-wrap: anywhere;/);
});

test('panel Android : les cartes statistiques et catalogue restent dans le viewport', () => {
  const css = read('public/css/style.css');
  assert.match(css, /\.stats-grid \{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  assert.match(css, /\.nt-admin-page \{ overflow-x: clip; \}/);
  assert.match(css, /\.stat-card h2,[\s\S]*?overflow-wrap: anywhere;/);
  assert.match(css, /\.nt-service-admin-card \{[^}]*min-width: 0;[^}]*max-width: 100%;/);
  assert.match(css, /\.nt-service-admin-card:focus-visible/);
  assert.match(css, /\.nt-service-editor \{ scroll-margin-top:/);
});
