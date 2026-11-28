'use strict';

const crypto = require('crypto');
const { randomToken, cookieOptions } = require('./tokens');
const { get, run, transaction } = require('../db');

const SESSION_COOKIE = process.env.SESSION_COOKIE_NAME || 'sessionId';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const TOUCH_INTERVAL_MS = 60 * 1000;
const DEVELOPMENT_SESSION_PEPPER = crypto.randomBytes(32);

function hashSessionToken(token) {
  const pepper = process.env.SESSION_PEPPER || DEVELOPMENT_SESSION_PEPPER;
  return crypto.createHmac('sha256', pepper).update(token).digest('hex');
}

async function createSession(user, req) {
  const token = randomToken(32);
  const tokenHash = hashSessionToken(token);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  const role = user.role || (await get('SELECT role FROM users WHERE id=?', [user.id]))?.role;
  if (!role) throw new Error('Rôle utilisateur introuvable pour créer la session.');
  await transaction(async tx => {
    await tx.run('DELETE FROM sessions WHERE expires_at<=?', [now]);
    if (role === 'admin' || role === 'owner') {
      await tx.run('DELETE FROM sessions WHERE user_id=?', [user.id]);
    } else {
      const active = await tx.all('SELECT id_hash FROM sessions WHERE user_id=? ORDER BY created_at ASC,id_hash ASC', [user.id]);
      const excess = Math.max(0, active.length - 2);
      for (const row of active.slice(0, excess)) await tx.run('DELETE FROM sessions WHERE id_hash=?', [row.id_hash]);
    }
    await tx.run(
      'INSERT INTO sessions (id_hash,user_id,token_version,expires_at,created_at,last_seen_at,ip,user_agent) VALUES (?,?,?,?,?,?,?,?)',
      [tokenHash, user.id, Number(user.token_version || 0), expiresAt, now, now, req.ip, String(req.get('user-agent') || '').slice(0, 500)]
    );
  });
  return token;
}

async function getSessionUser(token) {
  if (typeof token !== 'string' || token.length < 40 || token.length > 128) return null;
  const now = Date.now();
  const tokenHash = hashSessionToken(token);
  const row = await get(
    `SELECT s.last_seen_at,u.id,u.username,u.email,u.role,u.phone,u.city,u.quarter,u.token_version,u.is_suspended,u.is_active
     FROM sessions s JOIN users u ON u.id=s.user_id
     WHERE s.id_hash=? AND s.expires_at>? AND u.token_version=s.token_version AND COALESCE(u.is_suspended,0)=0 AND COALESCE(u.is_active,1)=1`,
    [tokenHash, now]
  );
  if (!row) return null;
  if (Number(row.last_seen_at || 0) < now - TOUCH_INTERVAL_MS) {
    await run('UPDATE sessions SET last_seen_at=? WHERE id_hash=?', [now, tokenHash]);
  }
  return row;
}

async function revokeSession(token) {
  if (typeof token !== 'string' || !token) return;
  await run('DELETE FROM sessions WHERE id_hash=?', [hashSessionToken(token)]);
}

async function revokeUserSessions(userId) {
  await run('DELETE FROM sessions WHERE user_id=?', [userId]);
}

function setSessionCookie(res, token) {
  res.cookie(SESSION_COOKIE, token, cookieOptions(SESSION_TTL_MS));
}

function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE, cookieOptions(0));
}

module.exports = {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  createSession,
  getSessionUser,
  revokeSession,
  revokeUserSessions,
  setSessionCookie,
  clearSessionCookie
};
