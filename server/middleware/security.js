'use strict';
const crypto = require('crypto');
const DEVELOPMENT_CSRF_PEPPER = crypto.randomBytes(32);

function csrfSignature(nonce) {
  const pepper = process.env.CSRF_PEPPER || DEVELOPMENT_CSRF_PEPPER;
  return crypto.createHmac('sha256', pepper).update(nonce).digest('hex');
}

function issueCsrfToken(req, res) {
  const nonce = crypto.randomBytes(32).toString('hex');
  const token = `${nonce}.${csrfSignature(nonce)}`;
  res.cookie('csrfToken', token, {
    httpOnly: false,
    secure: process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === 'true',
    sameSite: 'strict',
    path: '/'
  });
  return token;
}

async function csrfProtection(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const cookie = req.cookies.csrfToken;
  const header = req.get('X-CSRF-Token');
  if (!cookie || !header || cookie.length !== header.length || !crypto.timingSafeEqual(Buffer.from(cookie), Buffer.from(header))) {
    return res.status(403).json({ error: 'Jeton CSRF invalide.' });
  }
  const [nonce, signature] = cookie.split('.');
  const expected = nonce && csrfSignature(nonce);
  if (!expected || !signature || signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
    return res.status(403).json({ error: 'Jeton CSRF invalide.' });
  }
  next();
}

function logSecurity(eventType, status, req, userId = null, metadata = null) {
  const { run } = require('../db');
  return run(
    'INSERT INTO security_logs (user_id,actor_user_id,target_user_id,event_type,status,ip,user_agent,metadata_json) VALUES (?,?,?,?,?,?,?,?)',
    [userId, req.user?.id || null, userId, eventType, status, req.ip, String(req.get('user-agent') || '').slice(0, 500), metadata ? JSON.stringify(metadata) : null]
  ).catch(err => {
    // Do not silently hide audit failures; preserve the original application flow
    // while making the failure visible to operational monitoring.
    console.error('[SECURITY LOG]', err.message);
  });
}

module.exports = { issueCsrfToken, csrfProtection, logSecurity };
