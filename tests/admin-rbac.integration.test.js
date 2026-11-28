'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nts-rbac-'));
const dbFile = path.join(tmp, 'rbac.sqlite');
const port = 34000 + Math.floor(Math.random() * 1000);
const pepper = 'integration-session-pepper-012345678901234567890';
const env = { ...process.env, NODE_ENV: 'test', DB_FILE: dbFile, PORT: String(port), SESSION_PEPPER: pepper, CSRF_PEPPER: 'integration-csrf-pepper-012345678901234567890', APP_ORIGIN: `http://127.0.0.1:${port}`, RATE_LIMIT_STORE: 'sqlite', COOKIE_SECURE: 'false', MEDIA_DIR: path.join(tmp, 'media'), SMTP_HOST: 'localhost', SMTP_PORT: '2525', SMTP_USER: 'test', SMTP_PASS: 'test' };
let server;
let fixture;

async function waitForServer() {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try { const res = await fetch(`${env.APP_ORIGIN}/api/health`); if (res.ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Le serveur HTTP de test n’a pas démarré.');
}
function cookieFor(role) { return `sessionId=${fixture.sessions[role]}`; }
async function csrf(role) {
  const res = await fetch(`${env.APP_ORIGIN}/api/csrf`, { headers: { Cookie: cookieFor(role) } });
  assert.equal(res.status, 200);
  const body = await res.json();
  const setCookie = res.headers.get('set-cookie') || '';
  const csrfCookie = setCookie.split(';')[0];
  return { token: body.csrfToken, cookie: `${cookieFor(role)}; ${csrfCookie}` };
}
async function request(role, method, route, body) {
  const headers = { Cookie: cookieFor(role), Accept: 'application/json' };
  const options = { method, headers };
  if (!['GET', 'HEAD'].includes(method)) {
    const token = await csrf(role);
    headers.Cookie = token.cookie;
    headers['X-CSRF-Token'] = token.token;
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body || {});
  }
  const res = await fetch(`${env.APP_ORIGIN}${route}`, options);
  let data; const text = await res.text();
  try { data = JSON.parse(text); } catch { data = text; }
  return { res, data };
}

test.before(async () => {
  const seeded = execFileSync(process.execPath, [path.join(root, 'tests/fixtures/seed-rbac.js')], { cwd: root, env, encoding: 'utf8' });
  fixture = JSON.parse(seeded.trim().split('\n').pop());
  server = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  await waitForServer();
});

test.after(() => {
  if (server && !server.killed) server.kill('SIGTERM');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('la matrice d’accès distingue anonyme, client, admin et owner', async () => {
  assert.equal((await fetch(`${env.APP_ORIGIN}/api/admin/users`)).status, 401);
  assert.equal((await request('client', 'GET', '/api/admin/users')).res.status, 403);
  assert.equal((await request('admin', 'GET', '/api/admin/users')).res.status, 200);
  assert.equal((await request('owner', 'GET', '/api/admin/users')).res.status, 200);
  assert.equal((await request('admin', 'GET', '/api/admin/logs/export.csv')).res.status, 403);
  assert.equal((await request('owner', 'GET', '/api/admin/logs/export.csv')).res.status, 200);
  assert.equal((await request('admin', 'GET', '/api/admin/requests.csv')).res.status, 403);
  assert.equal((await request('owner', 'GET', '/api/admin/requests.csv')).res.status, 200);
});

test('admin peut gérer un brouillon mais owner contrôle publication, prix et suppression', async () => {
  const created = await request('admin', 'POST', '/api/admin/services', { name: 'Service RBAC brouillon', category: 'it', description: 'Description de test' });
  assert.equal(created.res.status, 201);
  assert.equal(created.data.status, 'draft');
  const serviceId = created.data.id;
  const pricedByAdmin = await request('admin', 'PATCH', `/api/admin/services/${serviceId}`, { priceAmount: 5000 });
  assert.notEqual(pricedByAdmin.res.status, 200);
  const approved = await request('owner', 'POST', `/api/admin/services/${serviceId}/approve`);
  assert.equal(approved.res.status, 200);
  const deleted = await request('owner', 'DELETE', `/api/admin/services/${serviceId}`);
  assert.equal(deleted.res.status, 200);
  const ownerService = await request('owner', 'POST', '/api/admin/services', { name: 'Service owner publié', category: 'network', description: 'Publié immédiatement', priceAmount: 12500 });
  assert.equal(ownerService.res.status, 201);
  assert.equal(ownerService.data.status, 'published');
});

test('contenus et coordonnées officielles sont réservés aux administrateurs, avec suppression owner', async () => {
  const clientContent = await request('client', 'GET', '/api/admin/content');
  assert.equal(clientContent.res.status, 403);
  const updated = await request('admin', 'PUT', '/api/admin/content/home.banner.notice', { value: 'Information RBAC', type: 'text' });
  assert.equal(updated.res.status, 200);
  assert.equal((await request('admin', 'PUT', '/api/admin/content/official.contact.email', { value: 'contact@nts.test', type: 'text' })).res.status, 403);
  assert.equal((await request('owner', 'PUT', '/api/admin/content/official.contact.email', { value: 'contact@nts.test', type: 'text' })).res.status, 200);
  const ownerDelete = await request('owner', 'DELETE', '/api/admin/content/official.contact.email', {});
  assert.equal(ownerDelete.res.status, 200);
  const contact = await request('owner', 'PATCH', `/api/admin/users/${fixture.users.client}/contact`, { phone: '+22370000001', city: 'Bamako', quarter: 'ACI 2000' });
  assert.equal(contact.res.status, 200);
  assert.equal((await request('admin', 'PATCH', `/api/admin/users/${fixture.users.client}/contact`, { phone: '+22370000002', city: 'Bamako', quarter: 'ACI' })).res.status, 403);
});

test('owner suspend, réactive et change le rôle sans permettre une escalade', async () => {
  const suspended = await request('owner', 'POST', `/api/admin/users/${fixture.users.client2}/suspend`, { reason: 'Test de suspension' });
  assert.equal(suspended.res.status, 200);
  const promotionBlocked = await request('owner', 'PATCH', `/api/admin/users/${fixture.users.client2}/role`, { role: 'admin', reason: 'Promotion test' });
  assert.equal(promotionBlocked.res.status, 409);
  assert.equal((await request('owner', 'POST', `/api/admin/users/${fixture.users.client2}/reactivate`, {})).res.status, 200);
  assert.equal((await request('owner', 'PATCH', `/api/admin/users/${fixture.users.client2}/role`, { role: 'admin', reason: 'Promotion test' })).res.status, 200);
  const selfEscalation = await request('owner', 'PATCH', `/api/admin/users/${fixture.users.owner}/role`, { role: 'client', reason: 'Escalade inverse' });
  assert.equal(selfEscalation.res.status, 403);
});

test('admin traite une demande avec affectation, note interne, devis et facture', async () => {
  const update = await request('admin', 'PATCH', `/api/admin/requests/${fixture.requestId}`, { status: 'review', assignedToId: fixture.users.admin, adminNote: 'Note interne RBAC', quoteAmount: 25000, quoteStatus: 'sent', invoiceAmount: 25000 });
  assert.equal(update.res.status, 200);
  assert.match(update.data.invoiceNumber, /^FAC-/);
  const notes = await request('admin', 'GET', `/api/admin/requests/${fixture.requestId}/notes`);
  assert.equal(notes.res.status, 200);
  assert.equal(notes.data[0].note, 'Note interne RBAC');
  const clientCannot = await request('client', 'PATCH', `/api/admin/requests/${fixture.requestId}`, { status: 'scheduled' });
  assert.equal(clientCannot.res.status, 401);
});

test('la révocation de session suit le changement de privilège', async () => {
  const changed = await request('owner', 'PATCH', `/api/admin/users/${fixture.users.admin}/role`, { role: 'client', reason: 'Fin de mandat' });
  assert.equal(changed.res.status, 200);
  assert.equal((await request('admin', 'GET', '/api/admin/services')).res.status, 401);
});
