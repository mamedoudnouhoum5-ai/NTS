'use strict';

require('dotenv').config();
const express = require('express');
require('./server/utils/async-errors');
const path = require('path');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const db = require('./server/db');
const authRoutes = require('./server/routes/auth');
const requestRoutes = require('./server/routes/requests');
const adminRoutes = require('./server/routes/admin');
const galleryRoutes = require('./server/routes/gallery');
const serviceRoutes = require('./server/routes/services');
const mediaRoutes = require('./server/routes/media');
const commentRoutes = require('./server/routes/comments');
const { csrfProtection, issueCsrfToken } = require('./server/middleware/security');
const { requireOwnerPage } = require('./server/middleware/auth');
const { createRateLimitStore } = require('./server/utils/rate-limit-store');

process.on('unhandledRejection', (reason) => { console.error('[UNHANDLED REJECTION]', reason); });
process.on('uncaughtException', (err) => { console.error('[UNCAUGHT EXCEPTION]', err); process.exit(1); });

const app = express();
const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');

function validateRuntimeConfig() {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont obligatoires.');
  if (process.env.NODE_ENV !== 'production') return;
  if (process.env.COOKIE_SECURE !== 'true') throw new Error('COOKIE_SECURE=true est obligatoire en production.');
  for (const name of ['SESSION_PEPPER', 'CSRF_PEPPER']) {
    if (!process.env[name] || process.env[name].length < 32) throw new Error(`${name} doit contenir au moins 32 caractères aléatoires en production.`);
  }
  if (!process.env.APP_ORIGIN || /example\.com/i.test(process.env.APP_ORIGIN)) throw new Error('APP_ORIGIN doit être configuré avec le domaine réel du site.');
}

validateRuntimeConfig();

app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : false);

const supaOrigin = db.supabaseOrigin();
const cspDirectives = {
  defaultSrc: ["'self'"], baseUri: ["'self'"], formAction: ["'self'"], frameAncestors: ["'none'"],
  objectSrc: ["'none'"],
  scriptSrc: ["'self'", 'https://www.googletagmanager.com'],
  styleSrc: ["'self'"],
  imgSrc: ["'self'", 'data:', 'https://www.google-analytics.com', 'https://www.googletagmanager.com', ...(supaOrigin ? [supaOrigin] : [])],
  mediaSrc: ["'self'", ...(supaOrigin ? [supaOrigin] : [])],
  connectSrc: ["'self'", 'https://www.google-analytics.com', 'https://region1.google-analytics.com', 'https://www.googletagmanager.com']
};
if (process.env.NODE_ENV === 'production') cspDirectives.upgradeInsecureRequests = [];
app.use(helmet({ contentSecurityPolicy: { directives: cspDirectives }, crossOriginEmbedderPolicy: false }));

app.use(cors({
  origin: process.env.APP_ORIGIN || `http://localhost:${PORT}`,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Accept', 'X-CSRF-Token']
}));
app.use(express.json({ limit: '64kb', strict: true }));
app.use(express.urlencoded({ extended: false, limit: '32kb' }));
app.use(cookieParser());

const generalWindowMs = 15 * 60 * 1000;
const generalLimiterStore = createRateLimitStore(generalWindowMs, 'general');
const generalLimiter = rateLimit({ windowMs: generalWindowMs, limit: 300, standardHeaders: 'draft-7', legacyHeaders: false, store: generalLimiterStore });
app.use('/api/', generalLimiter);

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'NOUH-TECH SERVICE' }));
app.get('/api/csrf', (req, res) => res.json({ csrfToken: issueCsrfToken(req, res) }));
const PUBLIC_SITEMAP_PATHS = Object.freeze([
  '/', '/services1.html', '/services2.html', '/realisations.html',
  '/comment-ca-marche.html', '/suivre-ma-demande.html', '/faq.html',
  '/zones-intervention.html', '/ressources.html', '/a-propos.html',
  '/galerie.html', '/mes-demandes.html', '/contact.html', '/mentions-legales.html', '/politique-confidentialite.html'
]);
function buildSitemapXml(origin) {
  const normalizedOrigin = String(origin).replace(/\/$/, '');
  const body = PUBLIC_SITEMAP_PATHS.map((page) => `  <url><loc>${normalizedOrigin}${page}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}
app.get('/sitemap.xml', (_req, res) => {
  const origin = process.env.APP_ORIGIN || `http://localhost:${PORT}`;
  res.type('application/xml').send(buildSitemapXml(origin));
});
app.get('/robots.txt', (_req, res) => {
  const origin = (process.env.APP_ORIGIN || `http://localhost:${PORT}`).replace(/\/$/, '');
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admin.html\nDisallow: /admin-login.html\nDisallow: /demande.html\nDisallow: /merci.html\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`);
});

// Thème : sombre unique côté frontend (data-theme="dark").
// Le serveur ne stocke ni ne synchronise aucun thème ni préférence d'affichage.
app.use('/api/auth', authRoutes);
app.use('/api/requests', csrfProtection, requestRoutes);
app.use('/api/gallery', galleryRoutes);
app.use('/api/services', serviceRoutes);
app.use('/api/comments', csrfProtection, commentRoutes);
app.use('/api/admin', csrfProtection, adminRoutes);
app.use('/media', mediaRoutes);

// Panel administratif : réservé au propriétaire connecté.
app.get(/^\/admin(?:\.html)?\/?$/i, requireOwnerPage, (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'admin.html')));

// security.txt (RFC 9116) : servi explicitement car dotfiles: 'ignore' bloque le dossier .well-known.
app.get('/.well-known/security.txt', (_req, res) => {
  res.sendFile('.well-known/security.txt', { root: PUBLIC_DIR, dotfiles: 'allow', headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
});

app.use(express.static(PUBLIC_DIR, {
  extensions: ['html'],
  dotfiles: 'ignore',
  etag: true,
  maxAge: process.env.NODE_ENV === 'production' ? '7d' : 0,
  setHeaders: (res, filePath) => { if (filePath.endsWith('.html') || filePath.endsWith('/sw.js')) res.setHeader('Cache-Control', 'no-cache'); }
}));

app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Ressource API introuvable.' });
  next();
});
app.use((_req, res) => res.status(404).sendFile(path.join(PUBLIC_DIR, '404.html')));
app.use((err, _req, res, _next) => {
  console.error('[SERVER]', err);
  if (res.headersSent) return;
  res.status(500).json({ error: 'Une erreur interne est survenue.' });
});

const cleanup = async () => {
  try {
    const now = new Date().toISOString();
    await db.sb().from('sessions').delete().lt('expires_at', now);
    await db.sb().from('rate_limit_counters').delete().lt('reset_at', now);
  } catch (err) { console.error('[CLEANUP]', err.message); }
};

// Création automatique du propriétaire au démarrage, uniquement si les trois
// variables ADMIN_* sont présentes dans l'environnement (cas du plan gratuit
// Render, sans Shell). Le script refuse de créer un second compte : si un
// propriétaire existe déjà, rien n'est modifié. Toute erreur est seulement
// journalisée, le serveur continue de démarrer normalement.
async function ensureOwnerOnStartup() {
  const username = process.env.ADMIN_USERNAME?.trim();
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!username && !email && !password) return;
  try {
    const bcrypt = require('bcryptjs');
    if (!username || !email || !password) throw new Error('ADMIN_USERNAME, ADMIN_EMAIL et ADMIN_PASSWORD doivent être définis ensemble.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('ADMIN_EMAIL est invalide.');
    if (username.length < 3 || username.length > 80) throw new Error('ADMIN_USERNAME doit contenir entre 3 et 80 caractères.');
    if (password.length < 16) throw new Error('ADMIN_PASSWORD doit contenir au moins 16 caractères.');
    const existing = db.unwrap(await db.sb().from('owners').select('id,username').limit(1));
    if (existing.length) {
      console.log(`[OWNER] Propriétaire déjà présent (${existing[0].username}) : création automatique ignorée.`);
      return;
    }
    const created = db.unwrap(await db.sb().from('owners').insert({ username, email, password_hash: await bcrypt.hash(password, 12) }).select('id').single());
    await db.sb().from('security_logs').insert({ owner_id: created.id, event_type: 'owner_bootstrap', status: 'success', ip: 'bootstrap', user_agent: 'server startup' });
    console.log(`[OWNER] Compte propriétaire créé au démarrage : ${username}`);
  } catch (err) {
    console.error(`[OWNER] Création automatique ignorée : ${err.message}`);
  }
}

if (require.main === module) {
  cleanup();
  setInterval(cleanup, 60 * 60 * 1000).unref();
  ensureOwnerOnStartup().finally(() => {
    app.listen(PORT, () => console.log(`NOUH-TECH SERVICE — http://localhost:${PORT}`));
  });
}

module.exports = app;
