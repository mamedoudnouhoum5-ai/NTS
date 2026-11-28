'use strict';

// Run only against this isolated local/preproduction environment.
// It is intentionally not part of `npm test` because it starts the application
// and creates temporary database data.
const fs = require('fs');
const net = require('net');
const path = require('path');
const crypto = require('crypto');

function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
function randomSecret() { return crypto.randomBytes(32).toString('hex'); }
async function freePort() {
  const srv = net.createServer();
  return new Promise((resolve, reject) => {
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(err => err ? reject(err) : resolve(port));
    });
  });
}
function parseSetCookies(headers) {
  const values = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  return values.map(v => v.split(';', 1)[0]).filter(Boolean);
}
function mergeCookieJar(jar, headers) {
  for (const pair of parseSetCookies(headers)) {
    const index = pair.indexOf('=');
    if (index < 1) continue;
    jar[pair.slice(0, index)] = pair.slice(index + 1);
  }
}
function cookieHeader(jar) { return Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '); }
async function request(base, pathName, options = {}, jar = {}) {
  const headers = new Headers(options.headers || {});
  const cookie = cookieHeader(jar);
  if (cookie) headers.set('Cookie', cookie);
  const response = await fetch(`${base}${pathName}`, { ...options, headers });
  mergeCookieJar(jar, response.headers);
  let body = null;
  const type = response.headers.get('content-type') || '';
  if (type.includes('application/json')) body = await response.json();
  else body = await response.text();
  return { response, body };
}
function assert(condition, message) { if (!condition) throw new Error(message); }

(async () => {
  if (process.env.RUN_DYNAMIC_SECURITY !== '1') {
    console.error('Refusé par défaut : définissez RUN_DYNAMIC_SECURITY=1 pour lancer cet audit sur une instance isolée.');
    process.exitCode = 2;
    return;
  }

  const requiredPackages = ['express', 'bcryptjs', 'sqlite3', 'cookie-parser', 'cors', 'helmet', 'express-rate-limit', 'nodemailer', 'redis'];
  const missing = requiredPackages.filter(name => { try { require.resolve(name); return false; } catch { return true; } });
  if (missing.length) {
    console.error(`Dépendances manquantes : ${missing.join(', ')}. Lancez npm ci dans un environnement ayant accès au registre npm avant l audit dynamique.`);
    process.exitCode = 2;
    return;
  }

  const port = await freePort();
  const tmpDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'nouh-tech-security-'));
  const dbFile = path.join(tmpDir, 'audit.sqlite');
  process.env.NODE_ENV = 'test';
  process.env.PORT = String(port);
  process.env.APP_ORIGIN = `http://127.0.0.1:${port}`;
  process.env.DB_FILE = dbFile;
  process.env.COOKIE_SECURE = 'false';
  process.env.SESSION_PEPPER = randomSecret();
  process.env.CSRF_PEPPER = randomSecret();
  process.env.OTP_PEPPER = randomSecret();
  process.env.RATE_LIMIT_STORE = 'sqlite';
  process.env.DEV_OTP_LOG = 'false';
  process.env.TOTP_ENCRYPTION_KEY = randomSecret();
  process.env.RECOVERY_CODE_PEPPER = randomSecret();
  process.env.AUTH_FAILURE_PEPPER = randomSecret();
  process.env.ADMIN_PASSWORD_ACCOUNT_LIMIT = '5';
  process.env.ADMIN_PASSWORD_ACCOUNT_WINDOW_SECONDS = '900';
  process.env.ADMIN_PASSWORD_IP_LIMIT = '12';
  process.env.ADMIN_PASSWORD_IP_WINDOW_SECONDS = '900';
  process.env.ADMIN_PASSWORD_DELAY_BASE_MS = '100';
  process.env.ADMIN_PASSWORD_DELAY_MULTIPLIER = '2';
  process.env.ADMIN_PASSWORD_DELAY_MAX_MS = '5000';

  try {
    const db = require('../server/db');
    await db.ready;
    const bcrypt = require('bcryptjs');
    const { createSession } = require('../server/utils/sessions');
    const passwordHash = await bcrypt.hash('Dynamic-Audit-Password-Only-For-Tests-93!', 12);
    const clientInsert = await db.run("INSERT INTO users (username,email,password_hash,role) VALUES (?,?,?,?)", ['audit-client', 'audit-client@example.invalid', passwordHash, 'client']);
    const adminInsert = await db.run("INSERT INTO users (username,email,password_hash,role) VALUES (?,?,?,?)", ['audit-admin', 'audit-admin@example.invalid', passwordHash, 'admin']);
    const ownerInsert = await db.run("INSERT INTO users (username,email,password_hash,role) VALUES (?,?,?,?)", ['audit-owner', 'audit-owner@example.invalid', passwordHash, 'owner']);
    const fakeReq = { ip: '127.0.0.1', get: name => name.toLowerCase() === 'user-agent' ? 'dynamic-security-audit' : '' };
    const clientToken = await createSession({ id: clientInsert.lastID, token_version: 0 }, fakeReq);
    const adminToken = await createSession({ id: adminInsert.lastID, token_version: 0 }, fakeReq);
    const ownerToken = await createSession({ id: ownerInsert.lastID, token_version: 0 }, fakeReq);

    const app = require('../server');
    void app;
    const base = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 40; i++) {
      try { const r = await fetch(`${base}/api/health`); if (r.ok) break; } catch {}
      await sleep(100);
    }

    const results = [];
    const record = async (name, fn) => {
      try { await fn(); results.push(`PASS ${name}`); }
      catch (err) { results.push(`FAIL ${name} :: ${err.message}`); throw err; }
    };

    await record('security headers', async () => {
      const { response } = await request(base, '/api/health');
      assert(response.ok, 'health indisponible');
      assert(response.headers.get('content-security-policy'), 'CSP absente');
      assert(response.headers.get('x-content-type-options') === 'nosniff', 'nosniff absent');
      assert(response.headers.get('x-powered-by') === null, 'X-Powered-By exposé');
    });

    const csrfJar = {};
    const csrf = await request(base, '/api/csrf', {}, csrfJar);
    assert(csrf.response.ok && typeof csrf.body.csrfToken === 'string', 'CSRF non obtenu');

    await record('CSRF bloque une mutation sans jeton', async () => {
      const r = await request(base, '/api/profile', { method: 'PUT', body: JSON.stringify({ phone: '+22890000000', city: 'Lomé', quarter: 'Test' }), headers: { 'Content-Type': 'application/json' } }, csrfJar);
      assert(r.response.status === 403, `attendu 403, obtenu ${r.response.status}`);
    });

    await record('CORS refuse une origine étrangère', async () => {
      const r = await request(base, '/api/health', { headers: { Origin: 'https://evil.example' } });
      assert(!r.response.headers.get('access-control-allow-origin'), 'origine étrangère autorisée');
    });

    await record('création de demande publique', async () => {
      const r = await request(base, '/api/requests', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf.body.csrfToken },
        body: JSON.stringify({ visitorName: 'Visiteur audit', visitorEmail: 'audit-visitor@example.invalid', service: 'Assistance informatique', description: 'Demande de test dynamique', city: 'Lomé', quarter: 'Test', phone: '+22890000001' })
      }, csrfJar);
      assert(r.response.status === 201, `attendu 201, obtenu ${r.response.status}`);
    });

    const clientJar = { sessionId: clientToken };
    const adminJar = { sessionId: adminToken };
    const ownerJar = { sessionId: ownerToken };
    const clientCsrfJar = {};
    const clientCsrf = await request(base, '/api/csrf', {}, clientCsrfJar);
    clientJar.csrfToken = clientCsrfJar.csrfToken;
    const adminCsrfJar = {};
    const adminCsrf = await request(base, '/api/csrf', {}, adminCsrfJar);
    adminJar.csrfToken = adminCsrfJar.csrfToken;
    const ownerCsrfJar = {};
    const ownerCsrf = await request(base, '/api/csrf', {}, ownerCsrfJar);
    ownerJar.csrfToken = ownerCsrfJar.csrfToken;

    await record('RBAC refuse client vers administration', async () => {
      const r = await request(base, '/api/admin/users');
      const withClient = await request(base, '/api/admin/users', {}, clientJar);
      assert(r.response.status === 401, `sans auth: ${r.response.status}`);
      assert(withClient.response.status === 403, `client: ${withClient.response.status}`);
    });

    await record('RBAC autorise owner vers administration', async () => {
      const r = await request(base, '/api/admin/users', {}, adminJar);
      assert(r.response.status === 200, `attendu 200, obtenu ${r.response.status}`);
      assert(Array.isArray(r.body) && r.body.some(u => u.username === 'audit-client'), 'client absent');
      assert(!r.body.some(u => u.username === 'audit-owner' || u.username === 'audit-admin'), 'données administrateur exposées à admin');
    });

    await record('export CSV des demandes réservé au owner', async () => {
      const denied = await request(base, '/api/admin/requests.csv', {}, adminJar);
      const allowed = await request(base, '/api/admin/requests.csv', {}, ownerJar);
      assert(denied.response.status === 403, `admin CSV: ${denied.response.status}`);
      assert(allowed.response.status === 200, `owner CSV: ${allowed.response.status}`);
    });

    await record('export des journaux réservé au owner', async () => {
      const denied = await request(base, '/api/admin/logs/export.csv', {}, adminJar);
      const allowed = await request(base, '/api/admin/logs/export.csv', {}, ownerJar);
      assert(denied.response.status === 403, `admin logs CSV: ${denied.response.status}`);
      assert(allowed.response.status === 200, `owner logs CSV: ${allowed.response.status}`);
    });

    await record('coordonnées officielles non modifiables par admin', async () => {
      const r = await request(base, '/api/admin/content/official.contact.email', {
        method:'PUT', headers:{'Content-Type':'application/json','X-CSRF-Token':adminCsrf.body.csrfToken},
        body:JSON.stringify({value:'changed@example.invalid',type:'text'})
      },adminJar);
      assert(r.response.status===403,`attendu 403, obtenu ${r.response.status}`);
    });

    await record('SVG direct refusé au téléversement', async () => {
      const r=await request(base,'/api/admin/media',{method:'POST',headers:{'Content-Type':'image/svg+xml','X-CSRF-Token':adminCsrf.body.csrfToken},body:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')},adminJar);
      assert(r.response.status===415,`attendu 415, obtenu ${r.response.status}`);
    });

    const workflowRequest=await request(base,'/api/requests',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':clientCsrf.body.csrfToken},body:JSON.stringify({service:'Assistance informatique',description:'Workflow audit',city:'Lomé',quarter:'Test',phone:'+22890000004'})},clientJar);
    assert(workflowRequest.response.status===201,'création demande workflow impossible');
    const workflowId=workflowRequest.body.request.id;
    await record('workflow refuse les transitions interdites et interdit la réouverture',async()=>{
      const patch=async(status,adminNote)=>request(base,`/api/admin/requests/${workflowId}`,{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':adminCsrf.body.csrfToken},body:JSON.stringify({status,adminNote})},adminJar);
      assert((await patch('completed')).response.status===409,'pending vers completed accepté');
      assert((await patch('review','Note interne audit')).response.status===200,'pending vers review refusé');
      assert((await patch('scheduled')).response.status===200,'review vers scheduled refusé');
      assert((await patch('in_progress')).response.status===200,'scheduled vers in_progress refusé');
      assert((await patch('cancelled')).response.status===409,'in_progress vers cancelled accepté');
      assert((await patch('completed')).response.status===200,'in_progress vers completed refusé');
      assert((await patch('review')).response.status===409,'completed réouvert');
    });

    await record('les notes internes ne figurent pas dans l’historique client',async()=>{
      const history=await request(base,`/api/requests/${workflowId}/history`,{},clientJar);
      assert(history.response.status===200,'historique client inaccessible');
      assert(!JSON.stringify(history.body).includes('Note interne audit'), 'note interne exposée');
    });

    const other = await db.run("INSERT INTO requests (user_id,service,description,city,quarter,phone) VALUES (?,?,?,?,?,?)", [adminInsert.lastID, 'Assistance informatique', 'Autre utilisateur', 'Lomé', 'Test', '+22890000002']);
    await record('IDOR refusé sur historique d un autre utilisateur', async () => {
      const r = await request(base, `/api/requests/${other.lastID}/history`, {}, clientJar);
      assert(r.response.status === 404, `attendu 404, obtenu ${r.response.status}`);
    });

    await record('session arbitraire refusée', async () => {
      const jar = { sessionId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' };
      const r = await request(base, '/api/auth/me', {}, jar);
      assert(r.response.status === 200 && r.body.authenticated === false, 'session arbitraire acceptée');
    });

    await record('rate limiting public activé', async () => {
      const jar = {};
      const c = await request(base, '/api/csrf', {}, jar);
      for (let i = 0; i < 11; i++) {
        const r = await request(base, '/api/requests', {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': c.body.csrfToken },
          body: JSON.stringify({ visitorName: '', service: 'Assistance informatique', description: 'x', city: 'Lomé', quarter: 'Test', phone: '+22890000003' })
        }, jar);
        if (i === 10) assert(r.response.status === 429, `11e requête: attendu 429, obtenu ${r.response.status}`);
      }
    });

    console.log(results.join('\n'));
    console.log(`DYNAMIC_SECURITY_AUDIT=PASS tmp=${tmpDir}`);
    process.exitCode = 0;
  } catch (err) {
    console.error(`[DYNAMIC SECURITY AUDIT] ${err.stack || err.message}`);
    process.exitCode = 1;
  }
})().finally(() => {
  setTimeout(() => process.exit(process.exitCode || 0), 100);
});
