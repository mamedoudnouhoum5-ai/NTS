'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const css = read('public/css/style.css');
const ui = read('public/js/v611.js');
const motion = read('src/frontend/motion.js');
const adminJs = read('public/js/admin.js');
const adminHtml = read('public/admin.html');
const adminRoute = read('server/routes/admin.js');

test('le logo transparent est exporté en PNG RGBA et la source originale est conservée', () => {
  const png = fs.readFileSync(path.join(root, 'public/logo.png'));
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(png[25], 6, 'Le type de couleur PNG doit être RGBA avec canal alpha');
  assert.ok(fs.existsSync(path.join(root, 'public/logo.webp')));
  assert.ok(fs.existsSync(path.join(root, 'public/images/logo.png')));
  assert.ok(fs.existsSync(path.join(root, 'docs/source-assets/logo-source-original.webp')));
});

test('les icônes PWA utilisent des ressources PNG distinctes pour any et maskable', () => {
  const manifest = JSON.parse(read('public/site.webmanifest'));
  assert.ok(manifest.icons.some((icon) => icon.src === '/logo-512.png' && icon.purpose === 'any'));
  assert.ok(manifest.icons.some((icon) => icon.src === '/logo-512-maskable.png' && icon.purpose === 'maskable'));
});

test('le logo de marque et le logo héro sont contenus sans recadrage arrondi', () => {
  assert.match(css, /\.brand-logo\s*\{[^}]*object-fit:\s*contain/s);
  assert.match(css, /\.brand-logo\s*\{[^}]*border-radius:\s*0/s);
  assert.match(css, /\.hero-logo\s*\{[^}]*object-fit:\s*contain/s);
  assert.match(css, /\.hero-orbit\s*\{[^}]*aspect-ratio:\s*1/s);
});

test('l’introduction cinématique est centrée sur un médaillon d’emblème', () => {
  assert.match(ui, /nt-intro-emblem/);
  assert.match(ui, /nt-intro-emblem-orbit/);
  assert.match(motion, /querySelector\('\.nt-intro-emblem'\)/);
  assert.match(css, /\.nt-intro-emblem\s*\{/);
});

test('le verre dépoli reste activé sur le thème clair et sur les composants communs', () => {
  const block = css.slice(css.lastIndexOf('NOUH-TECH SERVICE V6.1.1 — RECTIFICATION VISUELLE FROSTED GLASS'));
  assert.match(block, /--glass-blur:\s*22px/);
  assert.match(block, /:root\[data-theme="light"\] body\.nt-v61-page[\s\S]*backdrop-filter:\s*blur\(var\(--glass-blur\)\)/);
  assert.match(block, /\.auth-card/);
  assert.match(block, /\.navbar/);
  assert.match(block, /\.table-wrap/);
  assert.match(block, /prefers-reduced-motion:\s*reduce/);
});

test('tous les KPI ont un moteur de compteurs qui respecte prefers-reduced-motion', () => {
  assert.match(ui, /function installCounterObserver\(\)/);
  assert.match(ui, /\.stat-number,\[data-nt-counter\]/);
  assert.match(ui, /prefers-reduced-motion:\s*reduce/);
  assert.match(ui, /requestAnimationFrame\(step\)/);
});

