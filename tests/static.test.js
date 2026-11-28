'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const path=require('path');
const root=path.join(__dirname,'..','public');
const pages=['index.html','services1.html','services2.html','contact.html','login.html','register.html','verification.html','profil.html','demande.html','mes-demandes.html','reset-password.html','admin.html','mentions-legales.html','politique-confidentialite.html','realisations.html','comment-ca-marche.html','suivre-ma-demande.html','faq.html','zones-intervention.html','ressources.html','a-propos.html','404.html','merci.html','document.html'];
test('toutes les pages principales existent',()=>pages.forEach(p=>assert.ok(fs.existsSync(path.join(root,p)),p)));
test('les pages n’utilisent plus les endpoints legacy dans le HTML',()=>pages.forEach(p=>{const s=fs.readFileSync(path.join(root,p),'utf8');assert.equal(s.includes('services.html'),false,`${p}: services.html legacy`);assert.equal(s.includes('localStorage.setItem'),false,`${p}: JWT localStorage`);assert.equal(/\sstyle\s*=/.test(s),false,`${p}: inline style`);assert.equal(/\son[a-z]+\s*=/.test(s),false,`${p}: inline event handler`);}));
test('aucun compte admin propriétaire ni hash admin n’est intégré dans le code',()=>{const s=fs.readFileSync(path.join(__dirname,'..','server','db.js'),'utf8');assert.equal(s.includes('OWNER_PASSWORD_HASH'),false);assert.equal(s.includes('seedOwnerAdmins'),false);assert.equal(s.includes('owner_admins_initialized'),false);});
test('les scripts JavaScript sont syntaxiquement valides',()=>{for(const p of fs.readdirSync(path.join(root,'js')).filter(x=>x.endsWith('.js'))){require('child_process').execFileSync(process.execPath,['--check',path.join(root,'js',p)],{stdio:'ignore'});}});


test('toutes les images locales référencées par les pages HTML existent',()=>{
  for (const p of fs.readdirSync(root).filter(x=>x.endsWith('.html'))) {
    const html=fs.readFileSync(path.join(root,p),'utf8');
    for (const match of html.matchAll(/(?:src|href)=[\"']([^\"']+)[\"']/g)) {
      const url=match[1];
      if (!url.startsWith('/images/')) continue;
      const localPath=path.join(root,decodeURIComponent(url.slice(1)));
      assert.ok(fs.existsSync(localPath), `${p}: image locale manquante ${url}`);
    }
  }
});
test('les URLs de vérification et de remerciement utilisent les pages stables',()=>{
  const auth=fs.readFileSync(path.join(root,'js','auth.js'),'utf8');
  const req=fs.readFileSync(path.join(root,'js','request-form.js'),'utf8');
  assert.match(auth,/verification\.html/); assert.doesNotMatch(auth,/vérification\.html/);
  assert.match(req,/trackingCode/); assert.match(req,/window\.NT\.popup/);
});


test('aucun placeholder example.com ne reste dans les fichiers publiés',()=>{
  for (const p of [...rootFiles(root)].filter(p=>p.isFile())) {
    const content=p.readFileSync(p,'utf8');
    assert.equal(content.includes('example.com'),false,p.toString());
  }
});
function rootFiles(dir){const out=[]; for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,entry.name); if(entry.name==='node_modules') continue; if(entry.isDirectory()) out.push(...rootFiles(p)); else out.push({isFile:()=>true,toString:()=>p,readFileSync:(enc)=>fs.readFileSync(p,enc)});} return out;}


test('la navigation ne marque pas plusieurs pages comme courantes',()=>{
  for (const p of fs.readdirSync(root).filter(x=>x.endsWith('.html'))) {
    const s=fs.readFileSync(path.join(root,p),'utf8');
    assert.ok((s.match(/aria-current=\"page\"/g)||[]).length<=2,`${p}: état courant dupliqué`);
  }
});

test('les endpoints SEO dynamiques sont déclarés côté serveur',()=>{
  const s=fs.readFileSync(path.join(__dirname,'..','server.js'),'utf8');
  assert.match(s,/app\.get\('\/sitemap\.xml'/); assert.match(s,/app\.get\('\/robots\.txt'/);
});


test('le serveur prévoit une redirection de connexion pour les pages protégées',()=>{
  const s=fs.readFileSync(path.join(__dirname,'..','server','middleware','auth.js'),'utf8');
  assert.match(s,/requirePageAuth/); assert.match(s,/login\.html\?next=/); assert.match(s,/requireAdminPage/);
});
test('le parcours de connexion conserve la destination après 2FA',()=>{
  const login=fs.readFileSync(path.join(root,'js','auth.js'),'utf8');
  const verify=fs.readFileSync(path.join(root,'js','verification.js'),'utf8');
  assert.match(login,/verification\.html/); assert.match(login,/safeNext/);
  assert.match(verify,/new URLSearchParams\(location\.search\).*next/s);
});

test('les sessions sont côté serveur et ne dépendent plus de JWT',()=>{
  const auth=fs.readFileSync(path.join(__dirname,'..','server','middleware','auth.js'),'utf8');
  const sessions=fs.readFileSync(path.join(__dirname,'..','server','utils','sessions.js'),'utf8');
  const tokens=fs.readFileSync(path.join(__dirname,'..','server','utils','tokens.js'),'utf8');
  const pkg=JSON.parse(fs.readFileSync(path.join(__dirname,'..','package.json'),'utf8'));
  assert.match(auth,/getSessionUser/);
  assert.match(sessions,/INSERT INTO sessions/);
  assert.match(sessions,/hashSessionToken/);
  assert.match(sessions,/SESSION_PEPPER/);
  assert.match(sessions,/DEVELOPMENT_SESSION_PEPPER/);
  assert.doesNotMatch(tokens,/jsonwebtoken|jwt\.sign|jwt\.verify/);
  assert.equal(Object.hasOwn(pkg.dependencies,'jsonwebtoken'),false);
});

test('la migration legacy hache en bcrypt avant suppression du mot de passe en clair',()=>{
  const db=fs.readFileSync(path.join(__dirname,'..','server','db.js'),'utf8');
  assert.match(db,/bcrypt\.hash/);
  assert.match(db,/ALTER TABLE users DROP COLUMN password/);
  assert.doesNotMatch(db,/password_hash=password/);
});

test('le rate limiting possède un état persistant SQLite et un backend Redis pour multi-instance',()=>{
  const store=fs.readFileSync(path.join(__dirname,'..','server','utils','rate-limit-store.js'),'utf8');
  const server=fs.readFileSync(path.join(__dirname,'..','server.js'),'utf8');
  assert.match(store,/rate_limit_counters/);
  assert.match(store,/require\('redis'\)/);
  assert.match(store,/client\.eval/);
  const security=fs.readFileSync(path.join(__dirname,'..','server','middleware','security.js'),'utf8');
  assert.match(security,/CSRF_PEPPER/);
  assert.match(security,/DEVELOPMENT_CSRF_PEPPER/);
  assert.match(server,/createRateLimitStore/);
});

test('la création de demande est publique et le suivi public ne révèle que le statut général',()=>{
  const requests=fs.readFileSync(path.join(__dirname,'..','server','routes','requests.js'),'utf8');
  assert.match(requests,/router\.post\('\/', publicRequestLimiter, optionalAuth/);
  assert.match(requests,/router\.get\('\/', requireAuth/);
  assert.match(requests,/visitorName/);
  assert.match(requests,/visitorEmail/); assert.match(requests,/router\.get\('\/track\/:reference'/); assert.match(requests,/trackingLimiter/); assert.match(requests,/SELECT status,updated_at AS updatedAt FROM requests WHERE tracking_code/);
});

test('le RBAC utilise role comme unique source de vérité',()=>{
  const auth=fs.readFileSync(path.join(__dirname,'..','server','middleware','auth.js'),'utf8');
  const db=fs.readFileSync(path.join(__dirname,'..','server','db.js'),'utf8');
  assert.match(auth,/function hasAdminRole\(role\)/);
  assert.match(auth,/req\.user\?\.role !== 'owner'/);
  assert.match(db,/role TEXT NOT NULL DEFAULT 'client' CHECK\(role IN \('client','admin','owner'\)\)/);
  assert.match(db,/VERIFIED_OWNER_IDS/);
  assert.match(db,/foreign_key_check/);
  assert.doesNotMatch(auth,/access_level/);
  const authRoutes=fs.readFileSync(path.join(__dirname,'..','server','routes','auth.js'),'utf8');
  assert.doesNotMatch(authRoutes,/accessLevel/);
});


test('la navigation admin se base uniquement sur role',()=>{
  const app=fs.readFileSync(path.join(__dirname,'..','public','js','app.js'),'utf8');
  assert.match(app,/!\['admin','owner'\]\.includes\(d\.role\)/);
  assert.doesNotMatch(app,/d\.accessLevel/);
});

test('Google Analytics reste bloqué sans consentement et dispose d’un accès aux préférences',()=>{
  const consent=fs.readFileSync(path.join(root,'js','consent.js'),'utf8');
  const server=fs.readFileSync(path.join(__dirname,'..','server.js'),'utf8');
  assert.match(consent,/G-BSS2BLJ3JX/);
  assert.match(consent,/if \(consent\?\.choice === 'accepted'\) loadAnalytics\(\)/);
  assert.match(consent,/else if \(!consent\) showBanner\(\)/);
  assert.match(consent,/data-consent-choice="rejected"/);
  assert.match(consent,/nt-cookie-settings/);
  assert.match(server,/https:\/\/www\.googletagmanager\.com/);
  for (const p of fs.readdirSync(root).filter(x=>x.endsWith('.html'))) {
    assert.match(fs.readFileSync(path.join(root,p),'utf8'),/\/js\/consent\.js/ ,`${p}: consent script absent`);
  }
});
