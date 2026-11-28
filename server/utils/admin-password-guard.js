'use strict';

const crypto = require('crypto');

class AdminPasswordGuardConfigError extends Error {
  constructor(message) { super(message); this.name = 'AdminPasswordGuardConfigError'; }
}

function integerSetting(name, minimum = 1) {
  const raw = process.env[name];
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) throw new AdminPasswordGuardConfigError(`${name} doit être configuré explicitement.`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < minimum) throw new AdminPasswordGuardConfigError(`${name} doit être un entier supérieur ou égal à ${minimum}.`);
  return value;
}

function windowSetting(name) {
  const seconds = integerSetting(name,60);
  const milliseconds = seconds * 1000;
  if (!Number.isSafeInteger(milliseconds)) throw new AdminPasswordGuardConfigError(`${name} dépasse la plage numérique autorisée.`);
  return milliseconds;
}

function getPolicy() {
  const pepper = process.env.AUTH_FAILURE_PEPPER;
  if (typeof pepper !== 'string' || Buffer.byteLength(pepper) < 32) throw new AdminPasswordGuardConfigError('AUTH_FAILURE_PEPPER doit contenir au moins 32 octets aléatoires.');
  const multiplierRaw = process.env.ADMIN_PASSWORD_DELAY_MULTIPLIER;
  const multiplier = Number(multiplierRaw);
  if (!multiplierRaw || !Number.isFinite(multiplier) || multiplier <= 1 || multiplier > 10) throw new AdminPasswordGuardConfigError('ADMIN_PASSWORD_DELAY_MULTIPLIER doit être configuré entre 1 et 10, strictement supérieur à 1.');
  const policy = {
    accountLimit: integerSetting('ADMIN_PASSWORD_ACCOUNT_LIMIT'),
    accountWindowMs: windowSetting('ADMIN_PASSWORD_ACCOUNT_WINDOW_SECONDS'),
    ipLimit: integerSetting('ADMIN_PASSWORD_IP_LIMIT'),
    ipWindowMs: windowSetting('ADMIN_PASSWORD_IP_WINDOW_SECONDS'),
    delayBaseMs: integerSetting('ADMIN_PASSWORD_DELAY_BASE_MS'),
    delayMaxMs: integerSetting('ADMIN_PASSWORD_DELAY_MAX_MS'),
    delayMultiplier: multiplier,
    pepper
  };
  if (policy.delayMaxMs < policy.delayBaseMs) throw new AdminPasswordGuardConfigError('ADMIN_PASSWORD_DELAY_MAX_MS doit être supérieur ou égal à ADMIN_PASSWORD_DELAY_BASE_MS.');
  return policy;
}

function keyHash(policy, scope, value) {
  return crypto.createHmac('sha256',policy.pepper).update(`${scope}:${String(value).trim().toLowerCase()}`).digest('hex');
}

function getAdminPasswordKeys(userId, ip, policy = getPolicy()) {
  if (!Number.isSafeInteger(Number(userId)) || Number(userId) < 1) throw new Error('Identifiant administrateur invalide.');
  return {
    policy,
    account: keyHash(policy,'account',userId),
    ip: keyHash(policy,'ip',ip || 'unknown')
  };
}

function delayFor(failures, policy) {
  return Math.min(policy.delayMaxMs, Math.ceil(policy.delayBaseMs * (policy.delayMultiplier ** Math.max(0,failures - 1))));
}

async function checkAdminPasswordGuard(userId, ip) {
  const { all } = require('../db');
  const keys = getAdminPasswordKeys(userId,ip);
  const now = Date.now();
  const rows = await all('SELECT key_hash,scope,failures,window_started_at,locked_until FROM auth_failure_counters WHERE key_hash IN (?,?)', [keys.account,keys.ip]);
  let retryAfterMs = 0;
  for (const row of rows) {
    const windowMs = row.scope === 'account' ? keys.policy.accountWindowMs : keys.policy.ipWindowMs;
    const limit = row.scope === 'account' ? keys.policy.accountLimit : keys.policy.ipLimit;
    const windowEnd = Number(row.window_started_at) + windowMs;
    if (now >= windowEnd) continue;
    if (Number(row.failures) >= limit) retryAfterMs = Math.max(retryAfterMs,windowEnd-now);
    else if (Number(row.locked_until || 0) > now) retryAfterMs = Math.max(retryAfterMs,Number(row.locked_until)-now);
  }
  return { blocked: retryAfterMs > 0, retryAfterSeconds: Math.max(1,Math.ceil(retryAfterMs/1000)), keys };
}

async function recordAdminPasswordFailure(userId, ip) {
  const { transaction } = require('../db');
  const keys = getAdminPasswordKeys(userId,ip);
  const now = Date.now();
  return transaction(async tx => {
    let retryAfterMs = 0;
    for (const [scope,key,windowMs,limit] of [
      ['account',keys.account,keys.policy.accountWindowMs,keys.policy.accountLimit],
      ['ip',keys.ip,keys.policy.ipWindowMs,keys.policy.ipLimit]
    ]) {
      const current = await tx.get('SELECT failures,window_started_at,locked_until FROM auth_failure_counters WHERE key_hash=?',[key]);
      const expired = !current || now >= Number(current.window_started_at) + windowMs;
      const windowStartedAt = expired ? now : Number(current.window_started_at);
      const failures = (expired ? 0 : Number(current.failures)) + 1;
      const progressiveDelay = delayFor(failures,keys.policy);
      const windowEnd = windowStartedAt + windowMs;
      const lockedUntil = failures >= limit ? Math.max(now+progressiveDelay,windowEnd) : now+progressiveDelay;
      await tx.run(`INSERT INTO auth_failure_counters (key_hash,scope,failures,window_started_at,locked_until,updated_at)
        VALUES (?,?,?,?,?,?) ON CONFLICT(key_hash) DO UPDATE SET scope=excluded.scope,failures=excluded.failures,
        window_started_at=excluded.window_started_at,locked_until=excluded.locked_until,updated_at=excluded.updated_at`,
      [key,scope,failures,windowStartedAt,lockedUntil,now]);
      retryAfterMs = Math.max(retryAfterMs,lockedUntil-now);
    }
    return { retryAfterSeconds: Math.max(1,Math.ceil(retryAfterMs/1000)) };
  });
}

async function clearAdminAccountPasswordFailures(userId, ip) {
  const { run } = require('../db');
  const policy = getPolicy();
  const accountKey = keyHash(policy,'account',userId);
  await run('DELETE FROM auth_failure_counters WHERE key_hash=?',[accountKey]);
}

module.exports = {
  AdminPasswordGuardConfigError,
  getPolicy,
  getAdminPasswordKeys,
  delayFor,
  checkAdminPasswordGuard,
  recordAdminPasswordFailure,
  clearAdminAccountPasswordFailures
};
