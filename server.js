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
const profileRoutes = require('./server/routes/profile');
const requestRoutes = require('./server/routes/requests');
const adminRoutes = require('./server/routes/admin');
const notificationRoutes = require('./server/routes/notifications');
const publicContentRoutes = require('./server/routes/public-content');
const mediaRoutes = require('./server/routes/media');
const { csrfProtection, issueCsrfToken } = require('./server/middleware/security');
const { requirePageAuth, requireAdminPage } = require('./server/middleware/auth');
const { createRateLimitStore, initializeRateLimitStores } = require('./server/utils/rate-limit-store');
const { getPolicy: getAdminPasswordPolicy } = require('./server/utils/admin-password-guard');

process.on('unhandledRejection', (reason) => { console.error('[UNHANDLED REJECTION]', reason); });
process.on('uncaughtException', (err) => { console.error('[UNCAUGHT EXCEPTION]', err); process.exit(1); });

const app = express();
const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');

function validateRuntimeConfig() {
  if (process.env.NODE_ENV !== 'production') return;
  if (!process.env.COOKIE_SECURE || process.env.COOKIE_SECURE !== 'true') throw new Error('COOKIE_SECURE=true est obligatoire en production.');
  if (!process.env.SESSION_PEPPER || process.env.SESSION_PEPPER.length < 32) throw new Error('SESSION_PEPPER doit contenir au moins 32 caractères aléatoires en production.');
  if (!process.env.CSRF_PEPPER || process.env.CSRF_PEPPER.length < 32) throw new Error('CSRF_PEPPER doit contenir au moins 32 caractères aléatoires en production.');
  if (!process.env.OTP_PEPPER || process.env.OTP_PEPPER.length < 32) throw new Error('OTP_PEPPER doit contenir au moins 32 caractères aléatoires en production.');
  if (!process.env.TOTP_ENCRYPTION_KEY || Buffer.byteLength(process.env.TOTP_ENCRYPTION_KEY) < 32) throw new Error('TOTP_ENCRYPTION_KEY doit contenir au moins 32 octets aléatoires en production.');
  if (!process.env.RECOVERY_CODE_PEPPER || Buffer.byteLength(process.env.RECOVERY_CODE_PEPPER) < 32) throw new Error('RECOVERY_CODE_PEPPER doit contenir au moins 32 octets aléatoires en production.');
  getAdminPasswordPolicy();
  if (!process.env.APP_ORIGIN || /example\.com/i.test(process.env.APP_ORIGIN)) throw new Error('APP_ORIGIN doit être configuré avec le domaine réel du site.');
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) throw new Error('SMTP_HOST, SMTP_USER et SMTP_PASS sont obligatoires en production pour la 2FA et les notifications.');
  const rateBackend = String(process.env.RATE_LIMIT_STORE || 'redis').toLowerCase();
  if (rateBackend === 'redis' && !process.env.RATE_LIMIT_REDIS_URL) throw new Error('RATE_LIMIT_REDIS_URL est obligatoire en production lorsque le rate limiting Redis est utilisé.');
}

validateRuntimeConfig();

app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : false);

const cspDirectives = {
  defaultSrc: ["'self'"], baseUri: ["'self'"], formAction: ["'self'"], frameAncestors: ["'none'"],
  objectSrc: ["'none'"],
  scriptSrc: ["'self'", 'https://www.googletagmanager.com'],
  styleSrc: ["'self'"],
  imgSrc: ["'self'", 'data:', 'https://www.google-analytics.com', 'https://www.googletagmanager.com'],
  mediaSrc: ["'self'"],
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
app.get('/sitemap.xml', (_req, res) => {
  const origin = (process.env.APP_ORIGIN || `http://localhost:${PORT}`).replace(/\/$/, '');
  const pages = ['/', '/services1.html', '/services2.html', '/realisations.html', '/comment-ca-marche.html', '/suivre-ma-demande.html', '/faq.html', '/zones-intervention.html', '/ressources.html', '/a-propos.html', '/contact.html', '/mentions-legales.html', '/politique-confidentialite.html'];
  const body = pages.map(p => `  <url><loc>${origin}${p}</loc></url>`).join('\n');
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>`);
});
app.get('/robots.txt', (_req, res) => {
  const origin = (process.env.APP_ORIGIN || `http://localhost:${PORT}`).replace(/\/$/, '');
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admin.html\nDisallow: /profil.html\nDisallow: /mes-demandes.html\nDisallow: /demande.html\nDisallow: /login.html\nDisallow: /register.html\nDisallow: /verification.html\nDisallow: /merci.html\nDisallow: /document.html\nDisallow: /reset-password.html\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`);
});

app.use('/api/public', publicContentRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/profile', csrfProtection, profileRoutes);
app.use('/api/requests', csrfProtection, requestRoutes);
app.use('/api/admin', csrfProtection, adminRoutes);
app.use('/api/notifications', csrfProtection, notificationRoutes);

// Pages protégées : avec ou sans ".html", avec ou sans "/" final, sans tenir compte de la casse.
app.get(/^\/(profil|mes-demandes|document)(?:\.html)?\/?$/i, requirePageAuth, (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, `${String(req.params[0]).toLowerCase()}.html`));
});
app.get(/^\/admin(?:\.html)?\/?$/i, requirePageAuth, requireAdminPage, (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'admin.html')));

// security.txt (RFC 9116) : servi explicitement car dotfiles: 'ignore' bloque le dossier .well-known.
app.get('/.well-known/security.txt', (_req, res) => {
  res.sendFile('.well-known/security.txt', { root: PUBLIC_DIR, dotfiles: 'allow', headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
});

app.use(express.static(PUBLIC_DIR, {
  extensions: ['html'],
  dotfiles: 'ignore',
  etag: true,
  maxAge: process.env.NODE_ENV === 'production' ? '7d' : 0,
  setHeaders: (res, filePath) => { if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache'); }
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

db.ready.then(async () => {
  await initializeRateLimitStores();
  const cleanup = async () => {
    try {
      await db.run('DELETE FROM sessions WHERE expires_at <= ?', [Date.now()]);
      await db.run('DELETE FROM rate_limit_counters WHERE reset_at < ?', [Date.now()]);
      try {
        const passwordPolicy = getAdminPasswordPolicy();
        const now = Date.now();
        await db.run(`DELETE FROM auth_failure_counters WHERE (scope='account' AND window_started_at + ? < ?) OR (scope='ip' AND window_started_at + ? < ?)`, [passwordPolicy.accountWindowMs,now,passwordPolicy.ipWindowMs,now]);
      } catch (error) { if (process.env.NODE_ENV === 'production') throw error; }
      await db.run('DELETE FROM two_factor_challenges WHERE expires_at < ? OR used=1', [Date.now() - 24 * 60 * 60 * 1000]);
      await db.run('DELETE FROM password_resets WHERE expires_at < ? OR used=1', [Date.now() - 7 * 24 * 60 * 60 * 1000]);
      await db.run("DELETE FROM notifications WHERE created_at < datetime('now','-180 days')");
      await db.run("DELETE FROM security_logs WHERE created_at < datetime('now','-365 days')");
    } catch (err) { console.error('[CLEANUP]', err); }
  };
  cleanup();
  setInterval(cleanup, 60 * 60 * 1000).unref();
  app.listen(PORT, () => console.log(`NOUH-TECH SERVICE — http://localhost:${PORT}`));
}).catch(() => process.exit(1));

module.exports = app;
