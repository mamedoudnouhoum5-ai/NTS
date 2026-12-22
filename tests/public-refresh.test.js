'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const publicDir = path.join(__dirname, '..', 'public');
const css = fs.readFileSync(path.join(publicDir, 'css', 'public-refresh.css'), 'utf8');
const excludedPages = new Set(['admin.html', 'admin-login.html']);

test('la feuille visuelle dédiée est chargée uniquement sur les pages publiques', () => {
  const pages = fs.readdirSync(publicDir).filter((file) => file.endsWith('.html'));
  for (const page of pages) {
    const html = fs.readFileSync(path.join(publicDir, page), 'utf8');
    if (excludedPages.has(page)) {
      assert.doesNotMatch(html, /public-refresh\.css|nt-public-refresh/, `${page} doit rester inchangée`);
    } else {
      assert.match(html, /href=["']\/css\/public-refresh\.css\?v=2["']/);
      assert.match(html, /<body\b[^>]*class=["'][^"']*\bnt-public-refresh\b/);
    }
  }
});

test('les styles de rafraîchissement sont scoppés aux pages publiques', () => {
  assert.match(css, /body\.nt-public-refresh\s*\{/);
  assert.match(css, /body\.nt-public-refresh \.nt-topbar/);
  assert.match(css, /body\.nt-public-refresh \.nt-sidebar/);
  assert.match(css, /--accent:\s*#2e5bff/i);
  assert.match(css, /border-radius:\s*999px/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
});
