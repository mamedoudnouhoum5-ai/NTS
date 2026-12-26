'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateRequest, SERVICES } = require('../server/utils/validation');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const requestPayload = (service) => ({
  service, description: 'Installation demandée pour mon équipement.', city: 'Bafilo', quarter: 'Centre',
  addressDetails: 'À côté du marché principal', phone: '+22890123456', visitorName: 'Mamedoud', visitorEmail: ''
});

test('catalogue services : migration idempotente, données initiales et sécurité RLS', () => {
  const sql = read('supabase/migrations/20261223163500_service_catalog.sql');
  const comments = read('supabase/migrations/20261223170400_service_comments.sql');
  const views = read('supabase/migrations/20261223182300_service_view_events.sql');
  assert.match(sql, /create table if not exists public\.service_catalog/);
  assert.match(sql, /alter table public\.service_catalog enable row level security/);
  assert.match(sql, /revoke all on public\.service_catalog from anon, authenticated/);
  assert.match(sql, /on conflict \(slug\) do nothing/);
  assert.equal((sql.match(/^  \('/gm) || []).length, 13, 'les 13 services existants doivent être préremplis');
  assert.match(comments, /add column if not exists comment text not null default ''/);
  assert.match(views, /create table if not exists public\.service_view_events/);
  assert.match(views, /service_id bigint not null references public\.service_catalog\(id\) on delete cascade/);
  assert.match(views, /alter table public\.service_view_events enable row level security/);
  assert.match(views, /revoke all on public\.service_view_events from anon, authenticated/);
});

test('catalogue services : API publique en lecture seule et mutations réservées au propriétaire', () => {
  const publicRoute = read('server/routes/services.js');
  const adminRoute = read('server/routes/admin.js');
  const server = read('server.js');
  assert.match(publicRoute, /router\.get\('\//);
  assert.match(publicRoute, /\.eq\('active', true\)/);
  assert.match(server, /app\.use\('\/api\/services', serviceRoutes\)/);
  assert.match(server, /app\.use\('\/api\/admin', csrfProtection, adminRoutes\)/);
  assert.match(adminRoute, /router\.use\(requireOwner\)/);
  for (const action of ["router.get('/services'", "router.post('/services'", "router.patch('/services/:id'", "router.post('/services/:id/image'", "router.delete('/services/:id/image'", "router.delete('/services/:id'"]) {
    assert.ok(adminRoute.includes(action), `route de service manquante : ${action}`);
  }
  assert.match(adminRoute, /5 \* 1024 \* 1024/);
  assert.match(adminRoute, /Le nom du service doit contenir/);
  assert.match(adminRoute, /comment: row\.comment \|\| ''/);
  assert.match(adminRoute, /Les demandes déjà enregistrées conservent le libellé/);
  assert.match(publicRoute, /router\.post\('\/:id\/view'/);
  assert.match(publicRoute, /viewLimiter/);
  assert.match(adminRoute, /router\.get\('\/services\/stats'/);
  assert.match(adminRoute, /service_view_events/);
  assert.match(adminRoute, /count: 'exact', head: true/);
  assert.doesNotMatch(adminRoute, /limit\(10000\)/);
});

test('catalogue services : pages publiques et formulaire consomment la liste active', () => {
  const client = read('public/js/services.js');
  const admin = read('public/js/admin.js');
  const adminHtml = read('public/admin.html');
  const requestRoute = read('server/routes/requests.js');
  assert.match(client, /fetch\('\/api\/services'/);
  assert.match(read('public/services1.html'), /data-service-catalog="tv"/);
  assert.match(read('public/services2.html'), /data-service-catalog="digital"/);
  assert.match(read('public/demande.html'), /\/js\/services\.js/);
  assert.match(requestRoute, /from\('service_catalog'\)\.select\('title'\)\.eq\('active', true\)/);
  assert.match(requestRoute, /validateRequest\(req\.body, new Set/);
  assert.match(adminHtml, /data-target="services-panel"/);
  assert.match(adminHtml, /id="services-admin-list"/);
  assert.match(adminHtml, /id="service-edit-form"/);
  assert.match(adminHtml, /id="service-remove-image"/);
  assert.match(adminHtml, /id="service-category-filter"[\s\S]*value="tv"[\s\S]*value="digital"/);
  assert.doesNotMatch(adminHtml, /id="service-search"|id="service-sort"|id="service-show-all"/);
  assert.match(admin, /card\.addEventListener\('click', \(\) => showServiceEditor\(item\)\)/);
  assert.match(admin, /servicePageCategory = \(item\) => item\.category === 'tv' \? 'tv' : 'digital'/);
  assert.match(admin, /nt-service-admin-category/);
  assert.doesNotMatch(admin, /service-search|service-sort|service-show-all/);
  assert.match(admin, /preview\.src = item\.imageUrl \|\| '\/logo\.webp'/);
  assert.match(admin, /comment: editor\.elements\.comment\.value/);
  assert.match(client, /comment\.textContent = service\.comment/);
  assert.match(client, /api\/services\/\$\{encodeURIComponent\(service\.id\)\}\/view/);
  assert.match(client, /if \(!Array\.isArray\(services\)\) throw/);
  assert.match(client, /const visible = services\.filter/);
  assert.match(adminHtml, /id="service-stats-body"/);
  assert.match(adminHtml, /Services les plus consultés/);
  assert.match(admin, /api\/admin\/services\/stats/);
  assert.match(admin, /tab\.dataset\.target === 'services-panel'\)\s*\{\s*loadServices\(\)/);
  assert.doesNotMatch(admin, /nt-service-edit-existing'\);\s*existingServices\?\.addEventListener\('toggle'/);
  assert.doesNotMatch(read('public/js/v611.js'), /\/api\/(?:profile\/preferences|profile\/search|admin\/search)/);
  assert.doesNotMatch(read('public/sitemap.xml'), /localhost/);
});

test('la validation accepte les prestations actives ajoutées et rejette celles retirées', () => {
  const custom = 'Installation de caméra IP';
  assert.equal(validateRequest(requestPayload(custom), new Set([custom])).service, custom);
  assert.equal(validateRequest(requestPayload(custom), new Set(), { checkActiveService: false }).service, custom);
  assert.ok(validateRequest(requestPayload(custom), new Set()).error);
  const existing = [...SERVICES][0];
  assert.equal(validateRequest(requestPayload(existing)).service, existing);
});

test('galerie hors ligne : le proxy ne sert que les médias générés par le dépôt', () => {
  const media = read('server/routes/media.js');
  const gallery = read('server/routes/gallery.js');
  assert.match(media, /SAFE_OBJECT/);
  assert.match(media, /Readable\.fromWeb/);
  assert.match(media, /req\.get\('Range'\)/);
  assert.match(gallery, /`\/media\/gallery\/\$\{r\.storage_path\}`/);
});
