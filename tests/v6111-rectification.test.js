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

test('la série temporelle administrative est protégée et limitée à des périodes autorisées', () => {
  assert.match(adminRoute, /router\.use\(requireAuth, requireAdmin\)/);
  assert.match(adminRoute, /router\.get\('\/stats\/timeline'/);
  assert.match(adminRoute, /'7d'[\s\S]*'30d'[\s\S]*'90d'[\s\S]*'12m'/);
  assert.match(adminRoute, /date\(created_at\) >= date\('now', \?\)/);
  assert.match(adminRoute, /GROUP BY bucket ORDER BY bucket ASC/);
  assert.match(adminRoute, /Cache-Control', 'no-store'/);
});

test('les graphiques disposent de filtres, d’une action manuelle et d’une actualisation de 60 secondes', () => {
  assert.match(adminHtml, /id="chart-period"/);
  assert.match(adminHtml, /id="charts-refresh"/);
  assert.match(adminHtml, /id="request-activity-chart"/);
  assert.match(adminHtml, /id="request-status-chart"/);
  assert.match(adminJs, /\/api\/admin\/stats\/timeline\?period=/);
  assert.match(adminJs, /60000/);
  assert.match(adminJs, /addEventListener\('click', refreshDashboard\)/);
  assert.match(adminJs, /document\.hidden/);
});

test('les statuts du graphique ouvrent la liste filtrée des demandes avec les valeurs réelles', () => {
  assert.match(adminRoute, /SELECT status, COUNT\(\*\) AS total FROM requests GROUP BY status/);
  assert.match(adminJs, /function openRequestsWithStatus\(status\)/);
  assert.match(adminJs, /filter\.dispatchEvent\(new Event\('change'/);
  assert.match(adminJs, /function drawStatusChart\(rows\)/);
});

test('le graphique des statuts affiche des barres proportionnelles interactives et animées', () => {
  assert.match(adminJs, /nt-chart-status-track/);
  assert.match(adminJs, /nt-chart-status-fill/);
  assert.match(adminJs, /const ratio = Math\.max\(0, Math\.min\(100/);
  assert.match(adminJs, /fill\.style\.width = `\$\{ratio\}%`/);
  assert.match(css, /\.nt-chart-status-fill[\s\S]*transition:\s*width/);
});

test('les contrôles secondaires et composants dynamiques reçoivent aussi le verre dépoli', () => {
  const block = css.slice(css.lastIndexOf('NOUH-TECH SERVICE V6.1.1 — RECTIFICATION VISUELLE FROSTED GLASS'));
  for (const selector of ['.nt-theme-toggle', '.nt-accent-control', '.nt-widget-open', '.nt-chart-status-button', '.nt-command-result']) {
    assert.ok(block.includes(selector), `${selector} doit utiliser les surfaces en verre`);
  }
});

test('les boutons principaux, destructifs et les messages d’état sont également en verre dépoli', () => {
  const block = css.slice(css.lastIndexOf('NOUH-TECH SERVICE V6.1.1 — RECTIFICATION VISUELLE FROSTED GLASS'));
  assert.match(block, /body\.nt-v61-page \.btn-primary,[\s\S]*body\.nt-v61-page \.btn-danger/);
  assert.match(block, /body\.nt-v61-page \.notice,[\s\S]*body\.nt-v61-page \.tracking-result/);
  assert.match(block, /body\.nt-v61-page \.btn-primary \{[\s\S]*backdrop-filter/);
});

test('les cartes héro suivent la disposition confirmée : sécurité en haut gauche, intervention en bas droite', () => {
  const home = read('public/index.html');
  assert.match(home, /class="floating-card float-a"><strong>Compte sécurisé<\/strong>/);
  assert.match(home, /class="floating-card float-b"><strong>Intervention structurée<\/strong>/);
  const block = css.slice(css.lastIndexOf('NOUH-TECH SERVICE V6.1.1 — RECTIFICATION MOBILE DE POSITIONNEMENT'));
  assert.match(block, /\.hero-visual \.float-a\s*\{[^}]*top:\s*7%[^}]*left:\s*2%/s);
  assert.match(block, /\.hero-visual \.float-b\s*\{[^}]*right:\s*2%[^}]*bottom:\s*7%/s);
});

test('le sélecteur de thème mobile est centré sur le viewport et ses libellés peuvent revenir à la ligne', () => {
  const app = read('public/js/app.js');
  const block = css.slice(css.lastIndexOf('NOUH-TECH SERVICE V6.1.1 — RECTIFICATION MOBILE DE POSITIONNEMENT'));
  assert.match(app, /menu\.style\.left = '50%'/);
  assert.match(app, /menu\.style\.transform = 'translateX\(-50%\)'/);
  assert.match(app, /document\.body\.appendChild\(menu\)/);
  assert.match(app, /!wrap\.contains\(event\.target\) && !menu\.contains\(event\.target\)/);
  assert.match(block, /\.nt-theme-menu\s*\{[^}]*max-width:\s*calc\(100vw - 28px\)/s);
  assert.match(block, /grid-template-columns:\s*22px minmax\(0, 1fr\) 18px/);
  assert.match(block, /overflow-wrap:\s*anywhere/);
  assert.match(block, /text-align:\s*center/);
});

test('la zone héro et ses cartes ne peuvent pas imposer une largeur minimale supérieure au mobile', () => {
  const block = css.slice(css.lastIndexOf('NOUH-TECH SERVICE V6.1.1 — RECTIFICATION MOBILE DE POSITIONNEMENT'));
  assert.match(block, /\.hero,\s*\.hero > \*,\s*\.hero-visual\s*\{[^}]*min-width:\s*0/);
  assert.match(block, /\.hero-visual \.floating-card\s*\{[^}]*min-width:\s*0/);
  assert.match(block, /width:\s*min\(47%, 190px\)/);
});

test('la carte intervention reste au-dessus de la navigation inférieure mobile', () => {
  const block = css.slice(css.lastIndexOf('NOUH-TECH SERVICE V6.1.1 — RECTIFICATION MOBILE DE POSITIONNEMENT'));
  assert.match(block, /\.hero-visual \.float-b\s*\{[^}]*bottom:\s*calc\(82px \+ env\(safe-area-inset-bottom, 0px\)\)/s);
});
