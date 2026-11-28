'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const { canTransition } = require('../server/utils/request-workflow');

test('workflow V6.1.2 autorise uniquement les transitions validées', () => {
  assert.equal(canTransition('pending', 'review'), true);
  assert.equal(canTransition('pending', 'cancelled'), true);
  assert.equal(canTransition('review', 'scheduled'), true);
  assert.equal(canTransition('review', 'cancelled'), true);
  assert.equal(canTransition('scheduled', 'in_progress'), true);
  assert.equal(canTransition('scheduled', 'cancelled'), true);
  assert.equal(canTransition('in_progress', 'completed'), true);
  assert.equal(canTransition('completed', 'pending'), false);
  assert.equal(canTransition('cancelled', 'review'), false);
  assert.equal(canTransition('in_progress', 'cancelled'), false);
  assert.equal(canTransition('pending', 'completed'), false);
});

test('RBAC utilise role comme seule source de privilèges', () => {
  const auth = read('server/middleware/auth.js');
  const db = read('server/db.js');
  const authRoutes = read('server/routes/auth.js');
  assert.match(auth, /function hasAdminRole\(role\)/);
  assert.match(auth, /req\.user\?\.role !== 'owner'/);
  assert.doesNotMatch(auth, /access_level/);
  assert.match(db, /role IN \('client','admin','owner'\)/);
  assert.match(db, /VERIFIED_OWNER_IDS/);
  assert.match(db, /foreign_key_check/);
  assert.doesNotMatch(authRoutes, /accessLevel/);
});

test('export CSV des demandes et export complet des journaux réservés à owner', () => {
  const admin = read('server/routes/admin.js');
  assert.match(admin, /router\.get\('\/requests\.csv', requireOwner/);
  assert.match(admin, /router\.get\('\/logs\/export\.csv', requireOwner/);
  assert.match(admin, /ADMIN_LOG_EVENTS/);
  assert.match(admin, /maskIp/);
});

test('notes internes séparées et absentes de l’historique client', () => {
  const db = read('server/db.js');
  const admin = read('server/routes/admin.js');
  const requests = read('server/routes/requests.js');
  assert.match(db, /CREATE TABLE IF NOT EXISTS request_internal_notes/);
  assert.match(admin, /INSERT INTO request_internal_notes/);
  assert.match(admin, /router\.get\('\/requests\/:id\/notes'/);
  assert.match(requests, /SELECT status,created_at AS createdAt FROM request_events/);
  assert.doesNotMatch(requests, /adminNote|admin_note/);
});

test('modification client limitée aux demandes pending', () => {
  const requests = read('server/routes/requests.js');
  assert.match(requests, /router\.patch\('\/:id', requireAuth/);
  assert.match(requests, /current\.status !== 'pending'/);
  assert.match(requests, /AND status='pending'/);
});

test('suspension, réactivation, suppression et changement de rôle réservés au owner', () => {
  const admin = read('server/routes/admin.js');
  assert.match(admin, /router\.post\('\/users\/:id\/suspend', requireOwner/);
  assert.match(admin, /router\.post\('\/users\/:id\/reactivate', requireOwner/);
  assert.match(admin, /router\.patch\('\/users\/:id\/role', requireOwner/);
  assert.match(admin, /router\.delete\('\/users\/:id', requireOwner/);
  assert.match(admin, /suspension_reason/);
  assert.match(admin, /token_version=token_version\+1/);
});

test('les transactions SQLite utilisent BEGIN IMMEDIATE et valident les clés étrangères', () => {
  const db = read('server/db.js');
  assert.match(db, /async function transaction\(callback\)/);
  assert.match(db, /BEGIN IMMEDIATE/);
  assert.match(db, /const foreignKeyViolations = await all\('PRAGMA foreign_key_check'\)/);
  assert.match(db, /if \(foreignKeyViolations\.length\)/);
});

test('TOTP RFC 6238 : vecteur de référence SHA-1 à 6 chiffres', () => {
  const { base32Encode, totpAt, verifyTotp } = require('../server/utils/totp');
  const secret = base32Encode(Buffer.from('12345678901234567890','ascii'));
  assert.equal(totpAt(secret, 59000), '287082');
  assert.equal(totpAt(secret, 1111111109000), '081804');
  assert.equal(totpAt(secret, 1234567890000), '005924');
  assert.equal(verifyTotp(secret, '287082', 59000), 1);
  assert.equal(verifyTotp(secret, '000000', 59000), null);
});

test('les secrets TOTP sont chiffrés et les codes de récupération hachés', () => {
  const previousKey = process.env.TOTP_ENCRYPTION_KEY;
  const previousPepper = process.env.RECOVERY_CODE_PEPPER;
  process.env.TOTP_ENCRYPTION_KEY = 'T'.repeat(48);
  process.env.RECOVERY_CODE_PEPPER = 'R'.repeat(48);
  try {
    const { generateSecret, encryptSecret, decryptSecret, generateRecoveryCodes, hashRecoveryCode } = require('../server/utils/totp');
    const secret = generateSecret();
    const encrypted = encryptSecret(secret);
    assert.notEqual(encrypted, secret);
    assert.equal(decryptSecret(encrypted), secret);
    const codes = generateRecoveryCodes();
    assert.equal(codes.length, 10);
    assert.equal(new Set(codes).size, 10);
    assert.match(hashRecoveryCode(codes[0]), /^[a-f0-9]{64}$/);
    assert.notEqual(hashRecoveryCode(codes[0]), codes[0]);
  } finally {
    if (previousKey === undefined) delete process.env.TOTP_ENCRYPTION_KEY; else process.env.TOTP_ENCRYPTION_KEY = previousKey;
    if (previousPepper === undefined) delete process.env.RECOVERY_CODE_PEPPER; else process.env.RECOVERY_CODE_PEPPER = previousPepper;
  }
});

test('administrateurs TOTP, clients OTP email, récupération et limites de sessions sont codés', () => {
  const auth = read('server/routes/auth.js');
  const sessions = read('server/utils/sessions.js');
  const server = read('server.js');
  assert.match(auth, /user\.role === 'admin' \|\| user\.role === 'owner'/);
  assert.match(auth, /createTotpChallenge/);
  assert.match(auth, /createEmailChallenge/);
  assert.match(auth, /router\.post\('\/recover-totp'/);
  assert.match(auth, /hashRecoveryCode/);
  assert.match(sessions, /role === 'admin' \|\| role === 'owner'/);
  assert.match(sessions, /active\.length - 2/);
  assert.match(server, /TOTP_ENCRYPTION_KEY/);
  assert.match(server, /RECOVERY_CODE_PEPPER/);
});

test('catalogue, contenus et médias ont des routes protégées par rôle', () => {
  const admin = read('server/routes/admin.js');
  const publicContent = read('server/routes/public-content.js');
  const media = read('server/routes/media.js');
  assert.match(admin, /router\.post\('\/services'/);
  assert.match(admin, /status = req\.user\.role === 'owner' \? 'published' : 'draft'/);
  assert.match(admin, /router\.post\('\/services\/:id\/approve',\s*requireOwner/);
  assert.match(admin, /router\.put\('\/content\/:key'/);
  assert.match(admin, /OWNER_ONLY_CONTENT_KEYS/);
  assert.match(admin, /router\.post\('\/media',\s*rawImageBody\(\)/);
  assert.match(admin, /router\.delete\('\/media\/:id',\s*requireOwner/);
  assert.match(publicContent, /status='published' AND archived_at IS NULL/);
  assert.match(media, /X-Content-Type-Options/);
});

test('validation médias accepte les formats annoncés et rejette les types incohérents', () => {
  const fs = require('node:fs');
  const { validateImage } = require('../server/utils/media-validation');
  const png = fs.readFileSync(path.join(root,'public','logo.png'));
  const jpeg = fs.readFileSync(path.join(root,'public','images','installation.jpg'));
  const webp = fs.readFileSync(path.join(root,'public','logo.webp'));
  assert.equal(validateImage(png,'image/png')?.mimeType,'image/png');
  assert.equal(validateImage(jpeg,'image/jpeg')?.mimeType,'image/jpeg');
  assert.equal(validateImage(webp,'image/webp')?.mimeType,'image/webp');
  assert.equal(validateImage(png,'image/jpeg'),null);
  assert.equal(validateImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),'image/svg+xml'),null);
  assert.equal(validateImage(Buffer.alloc(5*1024*1024+1),'image/png'),null);
});

test('la gestion des services et médias est présente dans le panneau administrateur', () => {
  const html = read('public/admin.html');
  const js = read('public/js/admin.js');
  assert.match(html,/services-panel/);
  assert.match(html,/content-panel/);
  assert.match(html,/media-panel/);
  assert.match(js,/\/api\/admin\/services/);
  assert.match(js,/\/api\/admin\/content/);
  assert.match(js,/\/api\/admin\/media/);
  assert.match(js,/\['admin','owner'\]/);
});

test('politique brute-force admin exige des seuils explicites et applique un délai progressif', () => {
  const names = ['AUTH_FAILURE_PEPPER','ADMIN_PASSWORD_ACCOUNT_LIMIT','ADMIN_PASSWORD_ACCOUNT_WINDOW_SECONDS','ADMIN_PASSWORD_IP_LIMIT','ADMIN_PASSWORD_IP_WINDOW_SECONDS','ADMIN_PASSWORD_DELAY_BASE_MS','ADMIN_PASSWORD_DELAY_MULTIPLIER','ADMIN_PASSWORD_DELAY_MAX_MS'];
  const previous = Object.fromEntries(names.map(name=>[name,process.env[name]]));
  try {
    names.forEach(name=>delete process.env[name]);
    const guard = require('../server/utils/admin-password-guard');
    assert.throws(()=>guard.getPolicy(),/AUTH_FAILURE_PEPPER/);
    process.env.AUTH_FAILURE_PEPPER='A'.repeat(48);
    process.env.ADMIN_PASSWORD_ACCOUNT_LIMIT='5';
    process.env.ADMIN_PASSWORD_ACCOUNT_WINDOW_SECONDS='900';
    process.env.ADMIN_PASSWORD_IP_LIMIT='12';
    process.env.ADMIN_PASSWORD_IP_WINDOW_SECONDS='900';
    process.env.ADMIN_PASSWORD_DELAY_BASE_MS='1000';
    process.env.ADMIN_PASSWORD_DELAY_MULTIPLIER='2';
    process.env.ADMIN_PASSWORD_DELAY_MAX_MS='8000';
    const policy=guard.getPolicy();
    assert.equal(guard.delayFor(1,policy),1000);
    assert.equal(guard.delayFor(2,policy),2000);
    assert.equal(guard.delayFor(4,policy),8000);
    assert.equal(guard.delayFor(8,policy),8000);
    const keys=guard.getAdminPasswordKeys(42,'192.0.2.10',policy);
    assert.match(keys.account,/^[a-f0-9]{64}$/);
    assert.match(keys.ip,/^[a-f0-9]{64}$/);
    assert.notEqual(keys.account,'42');
    assert.notEqual(keys.ip,'192.0.2.10');
  } finally {
    names.forEach(name=>{if(previous[name]===undefined)delete process.env[name];else process.env[name]=previous[name];});
  }
});

test('verrouillage MFA partagé : deuxième échec TOTP ou code de récupération verrouille 2 heures', () => {
  const auth=read('server/routes/auth.js');
  assert.match(auth,/attempts >= 2/);
  assert.match(auth,/2 \* 60 \* 60 \* 1000/);
  assert.match(auth,/recordMfaFailure\(user\.id,req\)/);
  assert.match(auth,/DELETE FROM sessions WHERE user_id=\?/);
  assert.match(auth,/mfa_failed_attempts=0,mfa_locked_until=NULL/);
});

test('l’enrôlement TOTP ne crée la session qu’après sauvegarde des codes de récupération', () => {
  const auth=read('server/routes/auth.js');
  const verification=read('public/js/verification.js');
  assert.match(auth,/challenge_type,recovery_codes_enc/);
  assert.match(auth,/router\.post\('\/complete-totp-enrollment'/);
  assert.match(auth,/UPDATE two_factor_challenges SET used=1,recovery_codes_enc=NULL/);
  assert.match(verification,/complete-totp-enrollment/);
  assert.match(verification,/totp-complete/);
});

test('la suppression client est réservée au propriétaire et les demandes sont anonymisées', () => {
  const profile=read('server/routes/profile.js');
  const admin=read('server/routes/admin.js');
  const profileHtml=read('public/profil.html');
  assert.match(profile,/router\.delete\('\/', async \(_req,res\) =>/);
  assert.match(profile,/suppression définitive d’un compte client est réservée au propriétaire/i);
  assert.match(admin,/router\.delete\('\/users\/:id', requireOwner/);
  assert.match(admin,/bcrypt\.compare\(password,owner\.password_hash\)/);
  assert.match(admin,/verifyTotp\(decryptSecret\(owner\.totp_secret_enc\),totpCode\)/);
  assert.match(admin,/visitor_name=NULL,visitor_email=NULL/);
  assert.match(admin,/tracking_code=NULL/);
  assert.match(profileHtml,/suppression définitive d’un compte client est effectuée uniquement par le propriétaire/i);
});

test('le verrouillage du mot de passe et le verrouillage MFA utilisent des compteurs distincts', () => {
  const db=read('server/db.js');
  const auth=read('server/routes/auth.js');
  const guard=read('server/utils/admin-password-guard.js');
  assert.match(db,/CREATE TABLE IF NOT EXISTS auth_failure_counters/);
  assert.match(guard,/\['account',keys\.account/);
  assert.match(guard,/\['ip',keys\.ip/);
  assert.match(guard,/delayMultiplier/);
  assert.match(auth,/recordAdminPasswordFailure/);
  assert.match(auth,/recordMfaFailure/);
});

test('bcrypt password inputs are limited to 72 UTF-8 bytes', () => {
  const validation=read('server/utils/validation.js');
  const auth=read('server/routes/auth.js');
  const bootstrap=read('scripts/create-admin.js');
  assert.match(validation,/Buffer\.byteLength\(password,'utf8'\) > 72/);
  assert.match(auth,/Buffer\.byteLength\(password,'utf8'\) > 72/);
  assert.match(auth,/Buffer\.byteLength\(next,'utf8'\) > 72/);
  assert.match(bootstrap,/Buffer\.byteLength\(password,'utf8'\) > 72/);
});
