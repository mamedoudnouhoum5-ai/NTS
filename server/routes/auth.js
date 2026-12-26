'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { sb, unwrap } = require('../db');
const { createSession, revokeSession, revokeOwnerSessions, setSessionCookie, clearSessionCookie, SESSION_COOKIE } = require('../utils/sessions');
const { requireOwner } = require('../middleware/auth');
const { logSecurity } = require('../middleware/security');
const { createRateLimitStore } = require('../utils/rate-limit-store');
const { clean } = require('../utils/validation');

const router = express.Router();
const windowMs = 15 * 60 * 1000;
const loginLimiter = rateLimit({
  windowMs, limit: 8, standardHeaders: 'draft-7', legacyHeaders: false,
  store: createRateLimitStore(windowMs, 'owner-login'),
  message: { error: 'Trop de tentatives. Réessayez dans quelques minutes.' }
});
const loginIdentifierLimiter = rateLimit({
  windowMs, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false,
  store: createRateLimitStore(windowMs, 'owner-login-identifier'),
  keyGenerator: (req) => crypto.createHmac('sha256', process.env.SESSION_PEPPER || process.env.SUPABASE_SERVICE_ROLE_KEY)
    .update(clean(req.body?.identifier, 160).toLocaleLowerCase('en-US'))
    .digest('hex'),
  skip: (req) => !clean(req.body?.identifier, 160),
  message: { error: 'Trop de tentatives pour cet identifiant. Réessayez dans quelques minutes.' }
});
// Hash factice pour que la durée de réponse ne révèle pas si le compte existe.
const DUMMY_HASH = bcrypt.hashSync('nts-dummy-password-not-used', 12);

async function findOwner(identifier) {
  const byEmail = unwrap(await sb().from('owners').select('*').eq('email', identifier.toLowerCase()).maybeSingle());
  if (byEmail) return byEmail;
  return unwrap(await sb().from('owners').select('*').eq('username', identifier).maybeSingle());
}

router.post('/login', loginLimiter, loginIdentifierLimiter, async (req, res) => {
  const identifier = clean(req.body.identifier, 160);
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (!identifier || !password || password.length > 128) return res.status(400).json({ error: 'Identifiants invalides.' });
  const owner = await findOwner(identifier);
  const ok = await bcrypt.compare(password, owner ? owner.password_hash : DUMMY_HASH);
  if (!owner || !ok) {
    await logSecurity('owner_login', 'failure', req, owner?.id || null);
    return res.status(401).json({ error: 'Identifiants invalides.' });
  }
  const token = await createSession(owner, req);
  setSessionCookie(res, token);
  await logSecurity('owner_login', 'success', req, owner.id);
  res.json({ message: 'Connexion réussie.', username: owner.username });
});

router.get('/me', async (req, res) => {
  const { getSessionOwner } = require('../utils/sessions');
  const owner = await getSessionOwner(req.cookies[SESSION_COOKIE]).catch(() => null);
  res.set('Cache-Control', 'no-store');
  if (!owner) return res.json({ authenticated: false });
  res.json({ authenticated: true, owner: true, username: owner.username, email: owner.email });
});

router.post('/logout', async (req, res) => {
  await revokeSession(req.cookies[SESSION_COOKIE]).catch(() => {});
  clearSessionCookie(res);
  res.json({ message: 'Déconnexion réussie.' });
});

router.post('/change-password', loginLimiter, requireOwner, async (req, res) => {
  const current = typeof req.body.currentPassword === 'string' ? req.body.currentPassword : '';
  const next = typeof req.body.newPassword === 'string' ? req.body.newPassword : '';
  if (next.length < 12 || next.length > 128) return res.status(400).json({ error: 'Le nouveau mot de passe doit contenir 12 à 128 caractères.' });
  const owner = unwrap(await sb().from('owners').select('*').eq('id', req.owner.id).single());
  if (!(await bcrypt.compare(current, owner.password_hash))) {
    await logSecurity('password_change', 'failure', req, owner.id);
    return res.status(401).json({ error: 'Mot de passe actuel incorrect.' });
  }
  unwrap(await sb().from('owners').update({ password_hash: await bcrypt.hash(next, 12), token_version: owner.token_version + 1 }).eq('id', owner.id));
  await revokeOwnerSessions(owner.id);
  clearSessionCookie(res);
  await logSecurity('password_change', 'success', req, owner.id);
  res.json({ message: 'Mot de passe modifié. Reconnectez-vous.' });
});

module.exports = router;
