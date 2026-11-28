'use strict';

const { getSessionUser, SESSION_COOKIE } = require('../utils/sessions');
const { logSecurity } = require('./security');

async function optionalAuth(req, _res, next) {
  try { req.user = await getSessionUser(req.cookies[SESSION_COOKIE]); if (!req.user && req.cookies[SESSION_COOKIE]) await logSecurity('session_invalid','warning',req,null); } catch { req.user = null; }
  next();
}

async function requireAuth(req, res, next) {
  try {
    const user = await getSessionUser(req.cookies[SESSION_COOKIE]);
    if (!user) { if (req.cookies[SESSION_COOKIE]) await logSecurity('session_invalid','warning',req,null); return res.status(401).json({ error: 'Authentification requise.' }); }
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Session invalide ou expirée.' });
  }
}

function safeNextPath(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\') || value.startsWith('/api/')) return '/profil.html';
  return value;
}

async function requirePageAuth(req, res, next) {
  try {
    const user = await getSessionUser(req.cookies[SESSION_COOKIE]);
    if (!user) return res.redirect(`/login.html?next=${encodeURIComponent(req.originalUrl)}`);
    req.user = user;
    next();
  } catch {
    res.redirect(`/login.html?next=${encodeURIComponent(req.originalUrl)}`);
  }
}

function hasAdminRole(role) {
  return role === 'admin' || role === 'owner';
}

function requireAdminPage(req, res, next) {
  if (!hasAdminRole(req.user?.role)) return res.redirect('/profil.html');
  next();
}

function requireAdmin(req, res, next) {
  if (!hasAdminRole(req.user?.role)) { logSecurity('access_denied','warning',req,req.user?.id || null); return res.status(403).json({ error: 'Accès administrateur requis.' }); }
  next();
}

function requireOwner(req, res, next) {
  if (req.user?.role !== 'owner') { logSecurity('access_denied','warning',req,req.user?.id || null); return res.status(403).json({ error: 'Accès propriétaire requis.' }); }
  next();
}

module.exports = { optionalAuth, requireAuth, requirePageAuth, requireAdmin, requireAdminPage, requireOwner, hasAdminRole, safeNextPath };
