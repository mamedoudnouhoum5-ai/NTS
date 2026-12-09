'use strict';

const crypto = require('crypto');
const { randomToken, cookieOptions } = require('./tokens');
const { sb, unwrap } = require('../db');

const SESSION_COOKIE = process.env.SESSION_COOKIE_NAME || 'sessionId';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const TOUCH_INTERVAL_MS = 60 * 1000;
const DEVELOPMENT_SESSION_PEPPER = crypto.randomBytes(32);

function hashSessionToken(token) {
  const pepper = process.env.SESSION_PEPPER || DEVELOPMENT_SESSION_PEPPER;
  return crypto.createHmac('sha256', pepper).update(token).digest('hex');
}

async function createSession(owner, req) {
  const token = randomToken(32);
  unwrap(await sb().from('sessions').insert({
    id_hash: hashSessionToken(token),
    owner_id: owner.id,
    token_version: Number(owner.token_version || 0),
    expires_at: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
    ip: req.ip,
    user_agent: String(req.get('user-agent') || '').slice(0, 500)
  }));
  return token;
}

async function getSessionOwner(token) {
  if (typeof token !== 'string' || token.length < 40 || token.length > 128) return null;
  const tokenHash = hashSessionToken(token);
  const row = unwrap(await sb().from('sessions')
    .select('last_seen_at,token_version,owners(id,username,email,token_version)')
    .eq('id_hash', tokenHash).gt('expires_at', new Date().toISOString()).maybeSingle());
  const owner = row?.owners;
  if (!owner || Number(owner.token_version) !== Number(row.token_version)) return null;
  if (Date.now() - new Date(row.last_seen_at).getTime() > TOUCH_INTERVAL_MS) {
    await sb().from('sessions').update({ last_seen_at: new Date().toISOString() }).eq('id_hash', tokenHash);
  }
  return owner;
}

async function revokeSession(token) {
  if (typeof token !== 'string' || !token) return;
  await sb().from('sessions').delete().eq('id_hash', hashSessionToken(token));
}

async function revokeOwnerSessions(ownerId) {
  await sb().from('sessions').delete().eq('owner_id', ownerId);
}

function setSessionCookie(res, token) { res.cookie(SESSION_COOKIE, token, cookieOptions(SESSION_TTL_MS)); }
function clearSessionCookie(res) { res.clearCookie(SESSION_COOKIE, cookieOptions(0)); }

module.exports = { SESSION_COOKIE, SESSION_TTL_MS, createSession, getSessionOwner, revokeSession, revokeOwnerSessions, setSessionCookie, clearSessionCookie };
