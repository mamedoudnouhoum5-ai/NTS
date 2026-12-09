'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const publicDir = path.join(__dirname, '..', 'public');
const cssPath = path.join(publicDir, 'css', 'style.css');
const css = fs.readFileSync(cssPath, 'utf8');
const htmlPages = fs.readdirSync(publicDir).filter(file => file.endsWith('.html'));

test('toutes les pages HTML utilisent la feuille de style commune Aurora', () => {
  assert.ok(htmlPages.length >= 20, `20 pages attendues, ${htmlPages.length} trouvées`);
  for (const page of htmlPages) {
    const html = fs.readFileSync(path.join(publicDir, page), 'utf8');
    assert.match(html, /href=["']\/css\/style\.css(?:\?v=[^"']+)?["']/, `${page}: feuille de style commune absente`);
  }
});

test('les jetons visuels Aurora sont préservés par la phase 1', () => {
  assert.match(css, /--bg:\s*#050812/i);
  assert.match(css, /--accent:\s*#8b7cff/i);
  assert.match(css, /--accent-2:\s*#48d7ff/i);
  assert.match(css, /--focus-ring:\s*#48d7ff/i);
});

test('les interactions clavier ont un focus visible défini', () => {
  assert.match(css, /a:focus-visible[\s\S]*?outline:\s*3px solid var\(--focus-ring\)/);
  assert.match(css, /button:focus-visible/);
  assert.match(css, /input:focus-visible/);
  assert.match(css, /summary:focus-visible/);
});

test('la couche commune prévoit les ruptures responsive mobile et tablette', () => {
  assert.match(css, /@media\s*\(max-width:\s*1240px\)/);
  assert.match(css, /@media\s*\(max-width:\s*980px\)/);
  assert.match(css, /@media\s*\(max-width:\s*680px\)/);
  assert.match(css, /@media\s*\(max-width:\s*380px\)/);
  assert.match(css, /background-attachment:\s*scroll/);
});

test('les animations respectent la préférence système de réduction de mouvement', () => {
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /transition-duration:\s*\.01ms\s*!important/);
});

test('les formulaires, tableaux et états d’erreur ont des règles visuelles communes', () => {
  assert.match(css, /\.input,\s*\n\.select,\s*\n\.textarea/);
  assert.match(css, /\.admin-table th/);
  assert.match(css, /aria-invalid="true"/);
  assert.match(css, /\.empty-state/);
});
