'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const publicDir = path.join(__dirname, '..', 'public');
const css = fs.readFileSync(path.join(publicDir, 'css', 'public-refresh.css'), 'utf8');

test('la feuille de refonte est chargée partout, administration comprise', () => {
  const pages = fs.readdirSync(publicDir).filter((file) => file.endsWith('.html'));
  for (const page of pages) {
    const html = fs.readFileSync(path.join(publicDir, page), 'utf8');
    assert.match(html, /href=["']\/css\/public-refresh\.css\?v=4["']/, `${page}: feuille absente`);
    assert.match(html, /<body\b[^>]*class=["'][^"']*\bnt-public-refresh\b/, `${page}: classe absente`);
  }
});

test('les styles suivent le thème et l’accent sélectionnés', () => {
  assert.match(css, /body\.nt-public-refresh\s*\{/);
  assert.match(css, /body\.nt-public-refresh \.nt-topbar/);
  assert.match(css, /body\.nt-public-refresh \.nt-sidebar/);
  assert.match(css, /:root\[data-theme="dark"\] body\.nt-public-refresh/);
  assert.match(css, /background: linear-gradient\(135deg, var\(--accent\), var\(--accent-2\)\)/);
  assert.doesNotMatch(css, /--accent:\s*#2e5bff/i);
  assert.match(css, /border-radius:\s*999px/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
});

test('les cartes Bento des services ont une catégorie écrite et des liens existants', () => {
  const pages = ['index.html', 'services1.html', 'services2.html'];
  let total = 0;
  for (const page of pages) {
    const html = fs.readFileSync(path.join(publicDir, page), 'utf8');
    const cards = [...html.matchAll(/<article class="service-card bento-card[^\"]*" data-category="(tv|informatique|documents)">([\s\S]*?)<\/article>/g)];
    assert.ok(cards.length > 0, `${page}: cartes Bento absentes`);
    for (const [, category, card] of cards) {
      assert.match(card, /class="service-category">[^<]+<\/span>/, `${page}: catégorie non écrite (${category})`);
      assert.match(card, /class="btn (?:btn-primary|btn-secondary)" href="\/demande\.html"|href="\/services[12]\.html"/, `${page}: lien d’action manquant`);
    }
    total += cards.length;
  }
  assert.equal(total, 16);
});

test('les cartes sont intégrées au reveal échelonné et la réduction du mouvement reste respectée', () => {
  const script = fs.readFileSync(path.join(publicDir, 'js', 'v611.js'), 'utf8');
  const motion = fs.readFileSync(path.join(publicDir, 'assets', 'v611-motion.js'), 'utf8');
  assert.match(script, /main \.service-card/);
  assert.match(script, /--nt-reveal-delay/);
  assert.match(motion, /prefers-reduced-motion:\s*reduce/);
  assert.match(motion, /observer\.unobserve\(entry\.target\)/);
});
