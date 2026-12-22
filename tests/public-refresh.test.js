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
    assert.match(html, /href=["']\/css\/public-refresh\.css\?v=3["']/, `${page}: feuille absente`);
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
