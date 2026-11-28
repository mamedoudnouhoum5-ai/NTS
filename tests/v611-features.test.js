'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const db = read('server/db.js');
const profile = read('server/routes/profile.js');
const admin = read('server/routes/admin.js');
const ui = read('public/js/v611.js');
const motion = read('src/frontend/motion.js');
const css = read('public/css/style.css');
const pages = fs.readdirSync(path.join(root, 'public')).filter((name) => name.endsWith('.html'));

test('la migration crée des préférences par utilisateur avec suppression en cascade', () => {
  assert.match(db, /CREATE TABLE IF NOT EXISTS user_preferences/);
  assert.match(db, /user_id INTEGER PRIMARY KEY/);
  assert.match(db, /FOREIGN KEY\(user_id\) REFERENCES users\(id\) ON DELETE CASCADE/);
  assert.match(db, /CHECK\(theme IN \('light','aurora','dark'\)\)/);
});

test('les préférences sont protégées par authentification et validées côté serveur', () => {
  assert.match(profile, /router\.use\(requireAuth\)/);
  assert.match(profile, /router\.get\('\/preferences'/);
  assert.match(profile, /router\.put\('\/preferences'/);
  assert.match(profile, /THEMES\.has\(theme\)/);
  assert.match(profile, /ACCENT_RE\.test\(accentColor\)/);
  assert.match(profile, /WIDGET_IDS\.has\(id\)/);
  assert.match(profile, /typeof introSeen !== 'boolean'/);
});

test('la recherche administrative est protégée par requireAuth et requireAdmin', () => {
  assert.match(admin, /router\.use\(requireAuth, requireAdmin\)/);
  assert.match(admin, /router\.get\('\/search'/);
  assert.match(admin, /LIMIT 8/);
  assert.match(admin, /instr\(lower\(username\),lower\(\?\)\)>0/);
});

test('la recherche client limite les résultats aux demandes du compte courant', () => {
  assert.match(profile, /router\.get\('\/search'/);
  assert.match(profile, /WHERE user_id=\?/);
  assert.match(profile, /LIMIT 8/);
});

test('toutes les pages HTML chargent le module V6.1.1', () => {
  assert.ok(pages.length >= 20);
  for (const page of pages) assert.match(read(`public/${page}`), /\/js\/v611\.js/ , `${page}: v611.js absent`);
});

test('la palette de commandes prend en charge Ctrl+K et Cmd+K', () => {
  assert.match(ui, /event\.ctrlKey \|\| event\.metaKey/);
  assert.match(ui, /event\.key\.toLowerCase\(\) === 'k'/);
  assert.match(ui, /role', 'dialog'/);
});

test('l’introduction est persistée pour les visiteurs et les comptes', () => {
  assert.match(ui, /nt-intro-seen/);
  assert.match(ui, /introSeen/);
  assert.match(ui, /Passer l’introduction/);
  assert.match(db, /intro_seen INTEGER NOT NULL DEFAULT 0/);
});

test('la réorganisation des widgets utilise une liste blanche et une sauvegarde serveur', () => {
  assert.match(ui, /WIDGET_IDS/);
  assert.match(ui, /dragstart/);
  assert.match(ui, /ArrowUp/);
  assert.match(ui, /saveWidgetLayout/);
  assert.match(ui, /\/api\/profile\/preferences/);
});

test('GSAP respecte prefers-reduced-motion et utilise matchMedia', () => {
  assert.match(motion, /prefers-reduced-motion: reduce/);
  assert.match(motion, /gsap\.matchMedia\(\)/);
  assert.match(motion, /ScrollTrigger/);
});

test('Three.js vérifie WebGL2 et libère les ressources', () => {
  assert.match(motion, /getContext\('webgl2'/);
  assert.match(motion, /geometry\.dispose\(\)/);
  assert.match(motion, /material\.dispose\(\)/);
  assert.match(motion, /renderer\.dispose\(\)/);
  assert.match(motion, /IntersectionObserver/);
  assert.match(motion, /renderer\.setAnimationLoop/);
});

test('le Glass UI est décliné sur les trois thèmes', () => {
  for (const theme of ['light', 'aurora', 'dark']) assert.match(css, new RegExp(`:root\\[data-theme="${theme}"\\]`));
  assert.match(css, /backdrop-filter: blur\(var\(--glass-blur\)\)/);
  assert.match(css, /--glass-surface/);
});


test('aucun ancien lien WhatsApp codé en dur ne reste dans les pages publiques', () => {
  for (const page of pages) assert.doesNotMatch(read(`public/${page}`), /wa\.me\//, `${page}: ancien lien WhatsApp présent`);
  assert.equal(fs.existsSync(path.join(root, 'public/js/contact.js')), false);
});

test('les versions des dépendances frontend sont verrouillées', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  for (const [name, version] of Object.entries(pkg.devDependencies)) {
    assert.equal(lock.packages[`node_modules/${name}`]?.version, version, `${name}: version absente du lockfile`);
  }
  assert.equal(pkg.scripts.build, 'node scripts/build-frontend.js');
});


test('le tableau de bord client présente des widgets alimentés par les demandes et notifications réelles', () => {
  const clientPage = read('public/mes-demandes.html');
  const requestsJs = read('public/js/requests.js');
  for (const id of ['client-total', 'client-open', 'client-completed', 'client-unread']) assert.match(clientPage, new RegExp(`data-widget-id=\"${id}\"`));
  assert.match(requestsJs, /updateClientStats\(items\)/);
  assert.match(requestsJs, /client-stat-unread/);
  assert.match(requestsJs, /applyClientRequestFilter/);
});

test('les widgets peuvent être réorganisés sur mobile avec des contrôles tactiles accessibles', () => {
  assert.match(ui, /nt-widget-controls/);
  assert.match(ui, /nt-widget-move/);
  assert.match(ui, /Déplacer vers le haut/);
  assert.match(ui, /Déplacer vers le bas/);
  assert.match(css, /\.nt-widget-controls \{ opacity: 1; \}/);
});


test('la déconnexion efface les préférences locales sans toucher aux préférences SQLite', () => {
  const app = read('public/js/app.js');
  assert.match(app, /localStorage\.removeItem\(key\)/);
  assert.match(app, /nt-theme/);
  assert.match(app, /nt-accent/);
  assert.match(app, /nt-intro-seen/);
  assert.match(profile, /user_preferences/);
});


test('le panneau mobile Plus passe au-dessus du bandeau de consentement', () => {
  assert.match(css, /\.nt-more-layer\s*\{[^}]*z-index:\s*1600/s);
  assert.match(css, /\.nt-cookie-consent\s*\{[^}]*z-index:\s*1000/s);
});


test('les liens de session cachés par l’état utilisateur restent réellement masqués malgré les styles de navigation', () => {
  assert.match(css, /\.nt-more-link\[hidden\], \.nt-side-link\[hidden\], \.nt-mobile-link\[hidden\] \{ display: none !important; \}/);
});


test('aucun ancien numéro non confirmé ne subsiste dans les pages publiques', () => {
  for (const file of fs.readdirSync(path.join(root, 'public'))) {
    const full = path.join(root, 'public', file);
    if (fs.statSync(full).isFile() && /\.(html|js|css)$/.test(file)) {
      const content = fs.readFileSync(full, 'utf8');
      assert.doesNotMatch(content, /\+?228\s*71\s*95\s*45\s*38|71954538|wa\.me\//i, `${file}: ancien contact non confirmé`);
    }
  }
});


test('le build conserve les mentions de licence des dépendances', () => {
  assert.match(read('scripts/build-frontend.js'), /legalComments: 'eof'/);
});


test('le runtime de repli V6.1.1 évite une 404 si le bundle GSAP/Three.js n’est pas encore compilé', () => {
  const fallback = read('public/assets/v611-motion.js');
  assert.match(ui, /import\('\/assets\/v611-motion\.js'\)/);
  assert.match(fallback, /export default window\.NTMotion/);
  assert.match(fallback, /nt-three-fallback/);
  assert.match(ui, /import\('\/assets\/v611-motion\.bundle\.js'\)/);
  assert.match(read('scripts/build-frontend.js'), /v611-motion\.bundle\.js/);
});
