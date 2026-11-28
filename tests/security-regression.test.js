'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs');
const path=require('path');

const root=path.join(__dirname,'..');
const read=(p)=>fs.readFileSync(path.join(root,p),'utf8');

test('production exige un OTP_PEPPER dédié',()=>{
  const s=read('server.js');
  assert.match(s,/OTP_PEPPER/);
  assert.match(read('.env.example'),/OTP_PEPPER=/);
});

test('OTP est protégé par pepper et vérification à usage unique atomique',()=>{
  const s=read('server/routes/auth.js');
  assert.match(s,/createHmac\('sha256', pepper\)/);
  assert.match(s,/OTP_PEPPER/);
  assert.match(s,/used=1 WHERE id=\? AND used=0/);
});

test('la migration legacy ne bcrypt-hashe pas un hash connu',()=>{
  const s=read('server/db.js');
  assert.match(s,/isRecognizedLegacyHash/);
  assert.match(s,/!isRecognizedLegacyHash\(legacyValue\)/);
  assert.doesNotMatch(s,/const source = legacyPassword \|\| currentHash/);
});

test('export CSV protégé contre l injection de formules',()=>{
  const s=read('server/routes/admin.js');
  assert.match(s,/\[=\+\\-@\\t\\r\]/);
  assert.match(s,/safe.replace/);
});

test('les opérations mutantes utilisent le middleware CSRF',()=>{
  const server=read('server.js');
  assert.match(server,/app\.use\('\/api\/profile', csrfProtection/);
  assert.match(server,/app\.use\('\/api\/requests', csrfProtection/);
  assert.match(server,/app\.use\('\/api\/admin', csrfProtection/);
});

test('les réponses de login et OTP ne remettent aucun jeton JWT au client',()=>{
  for (const p of ['server/routes/auth.js','server/utils/sessions.js']) {
    const s=read(p);
    assert.doesNotMatch(s,/jsonwebtoken|jwt\.sign|jwt\.verify/i);
  }
});
