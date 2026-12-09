'use strict';

const fs = require('node:fs');
const path = require('node:path');
try { require('dotenv').config(); } catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error;
  // APP_ORIGIN peut être fourni directement dans l’environnement sans installer les dépendances du serveur.
}

const originValue = process.env.APP_ORIGIN;
if (!originValue) throw new Error('APP_ORIGIN est obligatoire pour générer un sitemap publiable.');
const originUrl = new URL(originValue);
if (!['http:', 'https:'].includes(originUrl.protocol) || originUrl.pathname !== '/' || originUrl.search || originUrl.hash) {
  throw new Error('APP_ORIGIN doit être une origine HTTP(S) sans chemin, paramètres ni fragment.');
}
const origin = originUrl.origin;
const pages = [
  '/', '/services1.html', '/services2.html', '/realisations.html',
  '/comment-ca-marche.html', '/suivre-ma-demande.html', '/faq.html',
  '/zones-intervention.html', '/ressources.html', '/a-propos.html',
  '/contact.html', '/mentions-legales.html', '/politique-confidentialite.html'
];
const escapeXml = (value) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const urls = pages.map((page) => `  <url><loc>${escapeXml(origin + page)}</loc></url>`).join('\n');
const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
const output = path.join(__dirname, '..', 'public', 'sitemap.xml');
fs.writeFileSync(output, xml, { encoding: 'utf8', mode: 0o644 });
process.stdout.write(`Sitemap généré : ${output} (${pages.length} URL, origine ${origin})\n`);
