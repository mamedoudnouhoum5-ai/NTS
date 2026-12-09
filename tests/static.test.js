'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const path=require('path');
const root=path.join(__dirname,'..','public');
const pages=['index.html','services1.html','services2.html','contact.html','demande.html','galerie.html','admin-login.html','mes-demandes.html','admin.html','mentions-legales.html','politique-confidentialite.html','realisations.html','comment-ca-marche.html','suivre-ma-demande.html','faq.html','zones-intervention.html','ressources.html','a-propos.html','404.html','merci.html'];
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
    assert.ok((s.match(/aria-current=\"page\"/g)||[]).length<=2,`${p}: état courant dupliqué (au plus un élément actif par barre de navigation)`);
  }
});

test('les endpoints SEO dynamiques sont déclarés côté serveur',()=>{
  const s=fs.readFileSync(path.join(__dirname,'..','server.js'),'utf8');
  assert.match(s,/app\.get\('\/sitemap\.xml'/); assert.match(s,/app\.get\('\/robots\.txt'/);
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
