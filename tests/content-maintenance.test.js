'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

test('la vidéo canonique est unique et utilisée par les pages publiques', () => {
  assert.equal(fs.existsSync(path.join(root, 'public/videos/pub.mp4')), true);
  assert.equal(fs.existsSync(path.join(root, 'public/videos/pub1.mp4')), false);
  const index = read('public/index.html');
  const portfolio = read('public/realisations.html');
  assert.equal((index.match(/\/videos\/pub\.mp4/g) || []).length, 1);
  assert.equal(portfolio.includes('/videos/pub.mp4'), true);
  for (const html of [index, portfolio]) assert.equal(html.includes('/videos/pub1.mp4'), false);
});

test('un sitemap XML physique contient uniquement les URL publiques prévues', () => {
  const sitemap = read('public/sitemap.xml');
  assert.match(sitemap, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.match(sitemap, /\/politique-confidentialite\.html<\/loc>/);
  for (const privatePath of ['/admin.html', '/profil.html', '/mes-demandes.html', '/login.html', '/register.html', '/demande.html']) {
    assert.equal(sitemap.includes(privatePath), false, `private path leaked: ${privatePath}`);
  }
});

test('la route et le générateur sitemap partagent la liste publique et APP_ORIGIN', () => {
  const server = read('server.js');
  const generator = read('scripts/generate-sitemap.js');
  assert.match(server, /app\.get\('\/sitemap\.xml'/);
  assert.match(server, /process\.env\.APP_ORIGIN/);
  assert.match(generator, /APP_ORIGIN est obligatoire/);
  assert.match(generator, /politique-confidentialite\.html/);
  assert.match(read('server.js'), /Disallow: \/admin\.html/);
});

test('la politique décrit les traitements réellement présents et leurs limites', () => {
  const privacy = read('public/politique-confidentialite.html');
  for (const expected of ['G-BSS2BLJ3JX', 'nouhTechPrivacyConsentV1', 'Google Analytics', 'SMTP', 'bcrypt', 'HttpOnly', 'CSRF', 'durée automatique unique']) {
    assert.ok(privacy.includes(expected), `missing privacy disclosure: ${expected}`);
  }
});
