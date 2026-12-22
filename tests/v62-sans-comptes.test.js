'use strict';
// Tests V6.2 : site sans comptes clients, propriétaire unique, galerie, commentaires, Supabase.
process.env.NODE_ENV = 'test';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'fake-key-for-tests';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const http = require('http');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('les fichiers du serveur existent et sont syntaxiquement valides', () => {
  const files = ['server.js', 'server/db.js', 'server/middleware/auth.js', 'server/middleware/security.js', 'server/routes/auth.js', 'server/routes/requests.js',
    'server/routes/admin.js', 'server/routes/gallery.js', 'server/routes/comments.js', 'server/services/email.js', 'server/utils/validation.js',
    'server/utils/codes.js', 'server/utils/media.js', 'server/utils/sessions.js', 'server/utils/rate-limit-store.js', 'scripts/create-owner.js'];
  for (const f of files) {
    assert.ok(fs.existsSync(path.join(root, f)), f);
    cp.execFileSync(process.execPath, ['--check', path.join(root, f)], { stdio: 'ignore' });
  }
});

test('les comptes clients, le profil et SQLite ont disparu', () => {
  for (const f of ['server/routes/profile.js', 'server/routes/notifications.js', 'public/register.html', 'public/profil.html', 'public/login.html', 'public/verification.html']) {
    assert.equal(fs.existsSync(path.join(root, f)), false, `${f} ne doit plus exister`);
  }
  const pkg = JSON.parse(read('package.json'));
  assert.equal(Boolean(pkg.dependencies.sqlite3), false);
  assert.ok(pkg.dependencies['@supabase/supabase-js']);
  for (const f of fs.readdirSync(path.join(root, 'public')).filter((x) => x.endsWith('.html'))) {
    const html = read(`public/${f}`);
    assert.doesNotMatch(html, /\/(register|profil|login|verification)\.html/, `${f} référence encore une ancienne page`);
    assert.doesNotMatch(html, /user-only|guest-only|admin-only/, `${f} contient encore des marqueurs de compte`);
  }
});

test('un seul rôle : le propriétaire accède au panel administratif', () => {
  const auth = read('server/middleware/auth.js');
  assert.match(auth, /requireOwner/);
  assert.doesNotMatch(auth, /requireAdmin|access_level|role/);
  assert.match(read('server/routes/admin.js'), /router\.use\(requireOwner\)/);
  assert.match(read('public/js/admin.js'), /admin-login\.html/);
});

test('la navigation propose Galerie, Mes demandes et Panel administratif', () => {
  const home = read('public/index.html');
  assert.match(home, /href="\/galerie\.html"/);
  assert.match(home, /href="\/mes-demandes\.html"/);
  assert.match(home, /href="\/admin\.html"[^>]*aria-label="Panel administratif"/);
});

test('le formulaire de demande contient la case de précisions sur le domicile', () => {
  const html = read('public/demande.html');
  assert.match(html, /name="addressDetails"[^>]*required/, 'la case est obligatoire');
  assert.match(html, /Précisions sur votre domicile<\/label>/);
  assert.match(read('public/js/request-form.js'), /addressDetails/);
});

test('la galerie a deux blocs, photos et vidéos, et un formulaire de commentaires', () => {
  const html = read('public/galerie.html');
  assert.match(html, /id="gallery-photos"/);
  assert.match(html, /id="gallery-videos"/);
  assert.match(html, /id="comment-form"/);
});

test('Multer reste corrigé et les champs d’upload sont bornés', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  const admin = read('server/routes/admin.js');
  assert.match(pkg.dependencies.multer, /^\^2\.5\.0$/);
  assert.match(lock.packages['node_modules/multer'].version, /^2\.5\.0$/);
  assert.match(admin, /fieldSize:\s*2048/);
  assert.match(admin, /files:\s*1/);
  assert.match(admin, /fields:\s*2/);
  assert.match(admin, /parts:\s*3/);
  assert.match(admin, /fieldNestingDepth:\s*0/);
  assert.match(admin, /fieldArrayIndexLimit:\s*0/);
});

test('les identifiants clients commencent par NTS et sont aléatoires', () => {
  const { newClientCode, newTrackingCode } = require('../server/utils/codes');
  const { normalizeClientCode } = require('../server/utils/validation');
  const seen = new Set();
  for (let i = 0; i < 500; i++) {
    const code = newClientCode();
    assert.match(code, /^NTS-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    assert.equal(normalizeClientCode(code.toLowerCase()), code);
    seen.add(code);
  }
  assert.equal(seen.size, 500);
  assert.match(newTrackingCode(), /^NTS-R-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(normalizeClientCode('NTS-1'), null);
  assert.equal(normalizeClientCode("NTS-AAAA-BBBB-CCCC'; DROP"), null);
});

test('la validation d’une demande sans compte exige le nom', () => {
  const { validateRequest } = require('../server/utils/validation');
  const valid = { service: 'Assistance informatique', description: 'Mon ordinateur ne démarre plus', city: 'Lomé', quarter: 'Agoè', addressDetails: 'Quartier Kparatao, en face du pure water Alafia Lim.', phone: '+22890000000', visitorName: 'Koffi' };
  assert.equal(validateRequest(valid).error, undefined);
  assert.ok(validateRequest({ ...valid, visitorName: '' }).error);
  assert.equal(validateRequest(valid).addressDetails, 'Quartier Kparatao, en face du pure water Alafia Lim.');
  assert.equal(validateRequest({ ...valid, addressDetails: 'x'.repeat(400) }).addressDetails.length, 300);
  assert.ok(validateRequest({ ...valid, addressDetails: '' }).error, 'les précisions de domicile sont obligatoires');
  assert.ok(validateRequest({ ...valid, service: 'Service inconnu' }).error);
  assert.ok(validateRequest({ ...valid, phone: 'abc' }).error);
});

test('la validation des commentaires', () => {
  const { validateComment } = require('../server/utils/validation');
  assert.equal(validateComment({ authorName: 'Ama', message: 'Très bon travail', rating: '5' }).rating, 5);
  assert.ok(validateComment({ authorName: 'A', message: 'ok' }).error);
  assert.ok(validateComment({ authorName: 'Ama', message: 'Très bon travail', rating: 9 }).error);
});

test('le type réel des fichiers de la galerie est vérifié par les premiers octets', () => {
  const { detectMedia, MAX_BYTES } = require('../server/utils/media');
  const pad = (b) => Buffer.concat([Buffer.from(b), Buffer.alloc(16)]);
  assert.equal(detectMedia(pad([0xff, 0xd8, 0xff, 0xe0])).mime, 'image/jpeg');
  assert.equal(detectMedia(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])).kind, 'photo');
  assert.equal(detectMedia(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(8)])).mime, 'image/webp');
  assert.equal(detectMedia(Buffer.concat([Buffer.alloc(4), Buffer.from('ftypmp42'), Buffer.alloc(8)])).kind, 'video');
  assert.equal(detectMedia(pad([0x1a, 0x45, 0xdf, 0xa3])).mime, 'video/webm');
  assert.equal(detectMedia(Buffer.from('<?php echo 1; ?> ........')), null);
  assert.equal(detectMedia(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(MAX_BYTES, 50 * 1024 * 1024);
});

test('le schéma Supabase et la configuration ne contiennent aucun secret', () => {
  const env = read('.env.example');
  assert.match(env, /SUPABASE_SERVICE_ROLE_KEY=\s*\n/);
  assert.doesNotMatch(env, /eyJ[A-Za-z0-9_-]{20,}/);
  assert.match(read('.gitignore'), /^\.env$/m);
  assert.doesNotMatch(read('public/js/admin.js') + read('public/js/gallery.js'), /service_role|SUPABASE_SERVICE_ROLE_KEY/);
});

test('API HTTP : protections et validations sans accès à la base', async () => {
  const app = require('../server');
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    // aucun accès admin sans connexion
    let res = await fetch(`${base}/api/admin/requests`);
    assert.equal(res.status, 401);
    res = await fetch(`${base}/admin.html`, { redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.match(res.headers.get('location'), /admin-login\.html/);
    // CSRF obligatoire pour déposer une demande ou un commentaire
    res = await fetch(`${base}/api/requests`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(res.status, 403);
    res = await fetch(`${base}/api/comments`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(res.status, 403);
    // identifiants mal formés : refus sans interroger la base
    res = await fetch(`${base}/api/requests/client/n-importe-quoi`);
    assert.equal(res.status, 404);
    res = await fetch(`${base}/api/requests/track/zzz`);
    assert.equal(res.status, 404);
    // avec jeton CSRF, une demande invalide est rejetée par la validation
    const csrf = await fetch(`${base}/api/csrf`);
    const { csrfToken } = await csrf.json();
    const cookie = csrf.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    res = await fetch(`${base}/api/requests`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken, Cookie: cookie }, body: JSON.stringify({ service: 'x' }) });
    assert.equal(res.status, 400);
    res = await fetch(`${base}/api/comments`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken, Cookie: cookie }, body: JSON.stringify({ authorName: 'A' }) });
    assert.equal(res.status, 400);
    // les anciennes routes de comptes n'existent plus
    for (const p of ['/api/profile', '/api/notifications']) { res = await fetch(`${base}${p}`); assert.notEqual(res.status, 200, p); }
    res = await fetch(`${base}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken, Cookie: cookie }, body: '{}' });
    assert.notEqual(res.status, 201);
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

test('le thème clair est le défaut et les deux thèmes sont commutables', () => {
  const init = read('public/js/theme-init.js'), app = read('public/js/app.js'), v = read('public/js/v611.js');
  assert.match(init, /let theme = 'light'/);
  assert.match(init, /new Set\(\['light', 'dark'\]\)/);
  assert.match(app, /const next = current === 'dark' \? 'light' : 'dark'/);
  assert.match(app, /applyTheme\(next, true\)/);
  assert.match(v, /new Set\(\['light', 'dark'\]\)/);
  assert.match(v, /input\.addEventListener\('input', \(\) => applyAccent\(input\.value, true\)\)/);
  for (const f of fs.readdirSync(path.join(root, 'public')).filter((x) => x.endsWith('.html'))) {
    assert.match(read(`public/${f}`), /<html lang="fr" data-theme="light">/, `${f}: thème par défaut`);
  }
  assert.equal(JSON.parse(read('public/site.webmanifest')).theme_color, '#f5f7fb');
});
