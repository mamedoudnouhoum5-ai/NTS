'use strict';

const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { get, run, transaction } = require('../db');
const { validateRegistration } = require('../utils/validation');
const { randomToken, hashToken, cookieOptions } = require('../utils/tokens');
const { createSession, revokeSession, revokeUserSessions, setSessionCookie, clearSessionCookie, getSessionUser, SESSION_COOKIE } = require('../utils/sessions');
const { generateSecret, encryptSecret, decryptSecret, verifyTotp, provisioningUri, hashRecoveryCode, generateRecoveryCodes } = require('../utils/totp');
const { checkAdminPasswordGuard, recordAdminPasswordFailure, clearAdminAccountPasswordFailures, AdminPasswordGuardConfigError } = require('../utils/admin-password-guard');
const { sendOtp, sendReset } = require('../services/email');
const { logSecurity, csrfProtection } = require('../middleware/security');
const { requireAuth } = require('../middleware/auth');
const { createRateLimitStore } = require('../utils/rate-limit-store');

const router = express.Router();
const DEVELOPMENT_OTP_PEPPER = crypto.randomBytes(32);

function otpDigest(code) {
  const pepper = process.env.OTP_PEPPER || DEVELOPMENT_OTP_PEPPER;
  return crypto.createHmac('sha256', pepper).update(code).digest('hex');
}
const authWindowMs = 15 * 60 * 1000;
const resendWindowMs = 10 * 60 * 1000;
const authLimiter = rateLimit({ windowMs: authWindowMs, limit: 15, standardHeaders: 'draft-7', legacyHeaders: false, store: createRateLimitStore(authWindowMs, 'auth'), handler: (req,res) => { logSecurity('rate_limit','warning',req,null); res.status(429).json({ error: 'Trop de tentatives. Réessayez plus tard.' }); } });
const resendLimiter = rateLimit({ windowMs: resendWindowMs, limit: 4, standardHeaders: 'draft-7', legacyHeaders: false, store: createRateLimitStore(resendWindowMs, 'resend'), handler: (req,res) => { logSecurity('rate_limit','warning',req,null); res.status(429).json({ error: 'Trop de demandes de renvoi. Réessayez plus tard.' }); } });
router.use(csrfProtection);

function setPendingChallengeCookie(res, id, maxAge = 10 * 60 * 1000) {
  res.cookie('pending2fa', id, { ...cookieOptions(maxAge), httpOnly: true });
}

async function invalidatePendingChallenges(userId) {
  await run('UPDATE two_factor_challenges SET used=1 WHERE user_id=? AND used=0', [userId]);
}

async function recordMfaFailure(userId, req) {
  const now = Date.now();
  return transaction(async tx => {
    const user = await tx.get('SELECT mfa_failed_attempts,mfa_locked_until FROM users WHERE id=?', [userId]);
    if (!user) return { locked: true };
    if (Number(user.mfa_locked_until || 0) > now) return { locked: true, lockedUntil: Number(user.mfa_locked_until) };
    const expiredLock = Number(user.mfa_locked_until || 0) > 0 && Number(user.mfa_locked_until) <= now;
    const previous = expiredLock ? 0 : Number(user.mfa_failed_attempts || 0);
    const attempts = previous + 1;
    const locked = attempts >= 2;
    const lockedUntil = locked ? now + 2 * 60 * 60 * 1000 : null;
    await tx.run('UPDATE users SET mfa_failed_attempts=?,mfa_locked_until=? WHERE id=?', [attempts,lockedUntil,userId]);
    if (locked) {
      await tx.run('UPDATE two_factor_challenges SET used=1 WHERE user_id=? AND used=0', [userId]);
      await tx.run('DELETE FROM sessions WHERE user_id=?', [userId]);
    }
    await tx.run(`INSERT INTO security_logs (target_user_id,event_type,status,ip,user_agent,metadata_json)
      VALUES (?,?,?,?,?,?)`, [userId,locked ? 'mfa_account_locked' : '2fa_verify',locked ? 'locked' : 'failure',req.ip,String(req.get('user-agent') || '').slice(0,500),JSON.stringify({ attempts, lockedUntil })]);
    return { locked, lockedUntil, attempts };
  });
}

async function createEmailChallenge(user, req, res) {
  const code = String(crypto.randomInt(100000, 1000000));
  const id = randomToken(24);
  await invalidatePendingChallenges(user.id);
  await run("INSERT INTO two_factor_challenges (id,user_id,code_hash,challenge_type,expires_at,created_at) VALUES (?,?,?,'email',?,?)", [id, user.id, await bcrypt.hash(otpDigest(code), 10), Date.now() + 10 * 60 * 1000, Date.now()]);
  setPendingChallengeCookie(res, id);
  await sendOtp(user.email, code);
  await logSecurity('2fa_code_sent', 'success', req, user.id);
  return 'email';
}

async function createTotpChallenge(user, res) {
  const id = randomToken(24);
  await invalidatePendingChallenges(user.id);
  await run("INSERT INTO two_factor_challenges (id,user_id,challenge_type,expires_at,created_at) VALUES (?,?,'totp',?,?)", [id,user.id,Date.now()+10*60*1000,Date.now()]);
  setPendingChallengeCookie(res,id);
  return 'totp';
}

async function createTotpEnrollmentChallenge(user, res) {
  const id = randomToken(24);
  const secret = generateSecret();
  const encrypted = encryptSecret(secret);
  await invalidatePendingChallenges(user.id);
  await run("INSERT INTO two_factor_challenges (id,user_id,challenge_type,totp_secret_enc,expires_at,created_at) VALUES (?,?,'totp_enroll',?,?,?)", [id,user.id,encrypted,Date.now()+10*60*1000,Date.now()]);
  setPendingChallengeCookie(res,id);
  return { method: 'totp-enroll', totpSecret: secret, otpauthUrl: provisioningUri(secret,user.email || user.username) };
}

router.post('/register', authLimiter, async (req, res) => {
  try {
    const v = validateRegistration(req.body);
    if (v.error) return res.status(400).json(v);
    const passwordHash = await bcrypt.hash(v.password, 12);
    const result = await run('INSERT INTO users (username,email,password_hash) VALUES (?,?,?)', [v.username, v.email, passwordHash]);
    await logSecurity('registration', 'success', req, result.lastID);
    res.status(201).json({ message: 'Compte créé. Vous pouvez maintenant vous connecter.' });
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT' || /UNIQUE/i.test(err.message)) return res.status(409).json({ error: 'Ce nom d’utilisateur ou cet email est déjà utilisé.' });
    console.error(err); res.status(500).json({ error: 'Impossible de créer le compte.' });
  }
});

router.post('/login', authLimiter, async (req, res) => {
  try {
    const identifier = typeof req.body.identifier === 'string' ? req.body.identifier.trim().slice(0, 160) : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (!identifier || password.length < 1 || password.length > 128 || Buffer.byteLength(password,'utf8') > 72) return res.status(400).json({ error: 'Identifiants incorrects.' });
    const user = await get('SELECT * FROM users WHERE username=? OR email=?', [identifier, identifier]);
    const isAdminAccount = Boolean(user && ['admin','owner'].includes(user.role));
    if (isAdminAccount) {
      const guard = await checkAdminPasswordGuard(user.id,req.ip);
      if (guard.blocked) { res.set('Retry-After',String(guard.retryAfterSeconds)); return res.status(429).json({ error: 'Identifiants incorrects ou authentification temporairement limitée.' }); }
    }
    const valid = user ? await bcrypt.compare(password, user.password_hash) : false;
    if (!valid || user?.is_suspended || user?.is_active === 0) {
      if (isAdminAccount && !valid) {
        const delay = await recordAdminPasswordFailure(user.id,req.ip);
        res.set('Retry-After',String(delay.retryAfterSeconds));
      }
      await logSecurity('login', 'failure', req, user?.id || null);
      return res.status(401).json({ error: 'Identifiants incorrects ou authentification temporairement limitée.' });
    }
    if (isAdminAccount) await clearAdminAccountPasswordFailures(user.id,req.ip);
    if (['admin','owner'].includes(user.role) && Number(user.mfa_locked_until || 0) > Date.now()) {
      return res.status(423).json({ error: 'Compte temporairement verrouillé après des échecs MFA. Réessayez après expiration du délai de sécurité.' });
    }
    if (['admin','owner'].includes(user.role) && Number(user.mfa_locked_until || 0) > 0 && Number(user.mfa_locked_until) <= Date.now()) {
      await run('UPDATE users SET mfa_failed_attempts=0,mfa_locked_until=NULL WHERE id=?', [user.id]);
    }

    if (user.role === 'admin' || user.role === 'owner') {
      if (user.totp_secret_enc && user.totp_confirmed_at) {
        await createTotpChallenge(user, res);
        return res.json({ require2FA: true, method: 'totp' });
      }
      await createTotpEnrollmentChallenge(user, res);
      return res.json({ require2FA: true, method: 'totp-enroll' });
    }

    await createEmailChallenge(user, req, res);
    res.json({ require2FA: true, method: 'email' });
  } catch (err) {
    console.error('[LOGIN]', err.message);
    res.status(503).json({ error: err instanceof AdminPasswordGuardConfigError ? 'La politique anti-brute-force administrateur doit être configurée avant la connexion.' : 'Le service de vérification est momentanément indisponible. Vérifiez la configuration de sécurité.' });
  }
});

router.get('/challenge-info', async (req, res) => {
  try {
    const challengeId = req.cookies.pending2fa;
    const challenge = challengeId ? await get('SELECT id,user_id,challenge_type,totp_secret_enc,recovery_codes_enc,expires_at,used FROM two_factor_challenges WHERE id=?', [challengeId]) : null;
    if (!challenge || challenge.used || challenge.expires_at < Date.now()) return res.status(401).json({ error: 'Vérification expirée. Reconnectez-vous.' });
    const user = await get('SELECT email,role,is_active,is_suspended FROM users WHERE id=?', [challenge.user_id]);
    if (!user || user.is_active === 0 || user.is_suspended) return res.status(401).json({ error: 'Compte indisponible.' });
    if (challenge.challenge_type === 'totp_enroll') {
      const secret = decryptSecret(challenge.totp_secret_enc);
      res.set('Cache-Control', 'no-store');
      return res.json({ method: 'totp-enroll', totpSecret: secret, otpauthUrl: provisioningUri(secret,user.email) });
    }
    if (challenge.challenge_type === 'totp_complete') {
      const recoveryCodes = JSON.parse(decryptSecret(challenge.recovery_codes_enc));
      res.set('Cache-Control', 'no-store');
      return res.json({ method: 'totp-complete', recoveryCodes });
    }
    res.set('Cache-Control', 'no-store');
    res.json({ method: challenge.challenge_type === 'totp' ? 'totp' : 'email' });
  } catch (err) {
    console.error('[CHALLENGE INFO]',err.message);
    res.status(503).json({ error: 'Informations de vérification indisponibles.' });
  }
});

router.post('/verify', authLimiter, async (req, res) => {
  try {
    const challengeId = req.cookies.pending2fa;
    const code = typeof req.body.code === 'string' ? req.body.code.trim() : '';
    if (!challengeId || !/^\d{6}$/.test(code)) return res.status(400).json({ error: 'Code de vérification invalide.' });
    const challenge = await get('SELECT * FROM two_factor_challenges WHERE id=?', [challengeId]);
    if (!challenge || challenge.used || challenge.expires_at < Date.now() || challenge.attempts >= 5 || challenge.challenge_type === 'totp_complete') return res.status(400).json({ error: 'Code incorrect ou expiré.' });
    const reserved = await run('UPDATE two_factor_challenges SET attempts=attempts+1 WHERE id=? AND used=0 AND expires_at>? AND attempts<5', [challengeId, Date.now()]);
    if (!reserved.changes) return res.status(400).json({ error: 'Code incorrect ou expiré.' });
    const user = await get('SELECT id,username,email,role,token_version,is_suspended,is_active,totp_secret_enc,totp_confirmed_at,totp_last_step,mfa_failed_attempts,mfa_locked_until FROM users WHERE id=?', [challenge.user_id]);
    if (!user || user.is_suspended || user.is_active === 0) return res.status(401).json({ error: 'Compte indisponible.' });
    if (['admin','owner'].includes(user.role) && Number(user.mfa_locked_until || 0) > Date.now()) return res.status(423).json({ error: 'Compte temporairement verrouillé après des échecs MFA.' });

    let matchedStep = null;
    let valid = false;
    if (challenge.challenge_type === 'email' && user.role === 'client') {
      valid = await bcrypt.compare(otpDigest(code), challenge.code_hash || '');
    } else if (challenge.challenge_type === 'totp' && ['admin','owner'].includes(user.role) && user.totp_secret_enc && user.totp_confirmed_at) {
      matchedStep = verifyTotp(decryptSecret(user.totp_secret_enc), code);
      valid = matchedStep !== null;
    } else if (challenge.challenge_type === 'totp_enroll' && ['admin','owner'].includes(user.role) && challenge.totp_secret_enc) {
      matchedStep = verifyTotp(decryptSecret(challenge.totp_secret_enc), code);
      valid = matchedStep !== null;
    }
    if (!valid) {
      if (['admin','owner'].includes(user.role) && challenge.challenge_type !== 'email') {
        const failure = await recordMfaFailure(user.id,req);
        if (failure.locked) return res.status(423).json({ error: 'Compte verrouillé pendant deux heures après deux échecs de vérification MFA.' });
      } else {
        await logSecurity('2fa_verify', 'failure', req, challenge.user_id);
      }
      return res.status(400).json({ error: 'Code incorrect ou expiré.' });
    }

    let recoveryCodes = null;
    if (challenge.challenge_type === 'totp_enroll') {
      recoveryCodes = generateRecoveryCodes(10);
      const completionChallengeId = randomToken(24);
      await transaction(async tx => {
        const claimed = await tx.run('UPDATE two_factor_challenges SET used=1 WHERE id=? AND used=0 AND expires_at>?', [challengeId, Date.now()]);
        if (!claimed.changes) throw new Error('Challenge déjà utilisé.');
        const updated = await tx.run("UPDATE users SET totp_secret_enc=?,totp_confirmed_at=datetime('now'),totp_last_step=?,mfa_failed_attempts=0,mfa_locked_until=NULL,token_version=token_version+1,updated_at=datetime('now') WHERE id=? AND role IN ('admin','owner') AND is_active=1 AND is_suspended=0", [challenge.totp_secret_enc,matchedStep,user.id]);
        if (!updated.changes) throw new Error('Compte indisponible pendant l’enrôlement TOTP.');
        await tx.run("UPDATE recovery_codes SET used_at=COALESCE(used_at,datetime('now')) WHERE user_id=? AND used_at IS NULL", [user.id]);
        for (const recoveryCode of recoveryCodes) await tx.run('INSERT INTO recovery_codes (user_id,code_hash) VALUES (?,?)', [user.id,hashRecoveryCode(recoveryCode)]);
        await tx.run("INSERT INTO two_factor_challenges (id,user_id,challenge_type,recovery_codes_enc,expires_at,created_at) VALUES (?,?,'totp_complete',?,?,?)", [completionChallengeId,user.id,encryptSecret(JSON.stringify(recoveryCodes)),Date.now()+30*60*1000,Date.now()]);
      });
      setPendingChallengeCookie(res,completionChallengeId,30*60*1000);
      res.set('Cache-Control','no-store');
      return res.json({ message: 'TOTP activé. Sauvegardez vos codes de récupération avant de terminer.', recoveryCodes });
    } else {
      await transaction(async tx => {
        if (challenge.challenge_type === 'totp') {
          const stepUpdate = await tx.run('UPDATE users SET totp_last_step=?,mfa_failed_attempts=0,mfa_locked_until=NULL WHERE id=? AND totp_last_step<? AND totp_confirmed_at IS NOT NULL', [matchedStep,user.id,matchedStep]);
          if (!stepUpdate.changes) throw new Error('Code TOTP déjà utilisé. Attendez le prochain code.');
        }
        const claimed = await tx.run('UPDATE two_factor_challenges SET used=1 WHERE id=? AND used=0 AND expires_at>?', [challengeId,Date.now()]);
        if (!claimed.changes) throw new Error('Challenge déjà utilisé.');
      });
    }

    const refreshedUser = await get('SELECT id,username,email,role,token_version FROM users WHERE id=?', [user.id]);
    req.user = refreshedUser;
    const sessionToken = await createSession(refreshedUser, req);
    res.clearCookie('pending2fa', { ...cookieOptions(0), httpOnly: true });
    setSessionCookie(res, sessionToken);
    await logSecurity(challenge.challenge_type === 'email' ? 'email_otp_verify' : 'totp_verify', 'success', req, user.id);
    await logSecurity('login','success',req,user.id);
    res.set('Cache-Control', 'no-store');
    res.json({ message: 'Connexion réussie.', ...(recoveryCodes ? { recoveryCodes } : {}) });
  } catch (err) {
    console.error('[2FA VERIFY]', err.message);
    if (/déjà utilisé|déjà utilisée/.test(err.message)) return res.status(409).json({ error: err.message });
    res.status(500).json({ error: 'Vérification impossible.' });
  }
});

router.post('/complete-totp-enrollment', authLimiter, async (req,res) => {
  try {
    const challengeId = req.cookies.pending2fa;
    const challenge = challengeId ? await get("SELECT * FROM two_factor_challenges WHERE id=? AND challenge_type='totp_complete'",[challengeId]) : null;
    if (!challenge || challenge.used || challenge.expires_at < Date.now()) return res.status(400).json({ error: 'Confirmation de sauvegarde expirée. Reconnectez-vous.' });
    const user = await get("SELECT id,username,email,role,token_version,is_active,is_suspended,totp_confirmed_at FROM users WHERE id=?",[challenge.user_id]);
    if (!user || !['admin','owner'].includes(user.role) || user.is_active === 0 || user.is_suspended || !user.totp_confirmed_at) return res.status(401).json({ error: 'Compte indisponible.' });
    const claimed = await run("UPDATE two_factor_challenges SET used=1,recovery_codes_enc=NULL WHERE id=? AND used=0 AND expires_at>?",[challengeId,Date.now()]);
    if (!claimed.changes) return res.status(409).json({ error: 'Cette confirmation a déjà été utilisée.' });
    req.user = user;
    const sessionToken = await createSession(user,req);
    res.clearCookie('pending2fa',{...cookieOptions(0),httpOnly:true});
    setSessionCookie(res,sessionToken);
    await logSecurity('totp_enrollment_completed','success',req,user.id);
    await logSecurity('login','success',req,user.id);
    res.set('Cache-Control','no-store');
    res.json({ message: 'Authentification TOTP activée et codes sauvegardés.' });
  } catch(error) { console.error('[TOTP ENROLLMENT COMPLETE]',error.message); res.status(500).json({ error: 'Impossible de terminer l’enrôlement TOTP.' }); }
});

router.post('/recover-totp', authLimiter, async (req, res) => {
  try {
    const challengeId = req.cookies.pending2fa;
    const code = typeof req.body.code === 'string' ? req.body.code.trim() : '';
    if (!challengeId || code.length < 8 || code.length > 40) return res.status(400).json({ error: 'Code de récupération invalide.' });
    const challenge = await get("SELECT * FROM two_factor_challenges WHERE id=? AND challenge_type='totp'", [challengeId]);
    if (!challenge || challenge.used || challenge.expires_at < Date.now() || challenge.attempts >= 5) return res.status(400).json({ error: 'Vérification expirée ou invalide.' });
    const reserved = await run('UPDATE two_factor_challenges SET attempts=attempts+1 WHERE id=? AND used=0 AND expires_at>? AND attempts<5', [challengeId,Date.now()]);
    if (!reserved.changes) return res.status(400).json({ error: 'Vérification expirée ou invalide.' });
    const user = await get("SELECT id,username,email,role,is_active,is_suspended FROM users WHERE id=?", [challenge.user_id]);
    if (!user || !['admin','owner'].includes(user.role) || user.is_active === 0 || user.is_suspended) return res.status(401).json({ error: 'Compte indisponible.' });
    const codeHash = hashRecoveryCode(code);
    const recovery = await get('SELECT id FROM recovery_codes WHERE user_id=? AND code_hash=? AND used_at IS NULL', [user.id,codeHash]);
    if (!recovery) {
      const failure = await recordMfaFailure(user.id,req);
      if (failure.locked) return res.status(423).json({ error: 'Compte verrouillé pendant deux heures après deux échecs de vérification MFA.' });
      return res.status(400).json({ error: 'Code de récupération incorrect ou déjà utilisé.' });
    }
    const newSecret = generateSecret();
    const encryptedSecret = encryptSecret(newSecret);
    const nextChallengeId = randomToken(24);
    await transaction(async tx => {
      const consumed = await tx.run('UPDATE recovery_codes SET used_at=datetime(\'now\') WHERE id=? AND used_at IS NULL', [recovery.id]);
      if (!consumed.changes) throw new Error('Code de récupération déjà consommé.');
      await tx.run('UPDATE two_factor_challenges SET used=1 WHERE user_id=? AND used=0', [user.id]);
      await tx.run('DELETE FROM sessions WHERE user_id=?', [user.id]);
      await tx.run("UPDATE recovery_codes SET used_at=COALESCE(used_at,datetime('now')) WHERE user_id=? AND used_at IS NULL", [user.id]);
      await tx.run("UPDATE users SET totp_secret_enc=NULL,totp_confirmed_at=NULL,totp_last_step=-1,mfa_failed_attempts=0,mfa_locked_until=NULL,token_version=token_version+1 WHERE id=?", [user.id]);
      await tx.run("INSERT INTO two_factor_challenges (id,user_id,challenge_type,totp_secret_enc,expires_at,created_at) VALUES (?,?,'totp_enroll',?,?,?)", [nextChallengeId,user.id,encryptedSecret,Date.now()+10*60*1000,Date.now()]);
      await tx.run("INSERT INTO security_logs (user_id,actor_user_id,target_user_id,event_type,status,ip,user_agent) VALUES (?,?,?,'totp_recovery','success',?,?)", [user.id,user.id,user.id,req.ip,String(req.get('user-agent') || '').slice(0,500)]);
    });
    setPendingChallengeCookie(res,nextChallengeId);
    res.set('Cache-Control','no-store');
    res.json({ requireTOTPEnrollment: true, message: 'Ancien TOTP invalidé. Enrôlez un nouvel authentificateur.', method: 'totp-enroll' });
  } catch (err) {
    console.error('[TOTP RECOVERY]',err.message);
    res.status(500).json({ error: 'Récupération TOTP impossible.' });
  }
});

router.post('/resend-code', resendLimiter, async (req, res) => {
  try {
    const challengeId = req.cookies.pending2fa;
    const challenge = challengeId ? await get('SELECT * FROM two_factor_challenges WHERE id=?', [challengeId]) : null;
    if (!challenge || challenge.used || challenge.expires_at < Date.now() || challenge.challenge_type !== 'email') return res.status(400).json({ error: 'Cette méthode ne permet pas le renvoi d’un code email.' });
    const user = await get("SELECT id,username,email,role,is_active,is_suspended FROM users WHERE id=?", [challenge.user_id]);
    if (!user || user.role !== 'client' || user.is_active === 0 || user.is_suspended) return res.status(400).json({ error: 'Session de vérification invalide.' });
    await createEmailChallenge(user, req, res);
    res.json({ message: 'Un nouveau code a été envoyé.' });
  } catch (err) { console.error('[OTP RESEND]',err.message); res.status(500).json({ error: 'Impossible de renvoyer le code.' }); }
});

router.get('/me', async (req, res) => {
  try {
    const user = await getSessionUser(req.cookies[SESSION_COOKIE]);
    if (!user) return res.json({ authenticated: false });
    res.json({
      authenticated: true, username: user.username, role: user.role,
      user: { username: user.username, email: user.email, phone: user.phone, city: user.city, quarter: user.quarter, role: user.role }
    });
  } catch { res.json({ authenticated: false }); }
});

router.post('/logout', async (req, res) => {
  try {
    const user = await getSessionUser(req.cookies[SESSION_COOKIE]);
    await revokeSession(req.cookies[SESSION_COOKIE]);
    if (user) await run("INSERT INTO security_logs (user_id,actor_user_id,target_user_id,event_type,status,ip,user_agent) VALUES (?,?,?,'logout','success',?,?)", [user.id,user.id,user.id,req.ip,String(req.get('user-agent') || '').slice(0,500)]);
  } catch (err) { console.error('[LOGOUT]', err.message); }
  clearSessionCookie(res);
  res.clearCookie('pending2fa', { ...cookieOptions(0), httpOnly: true });
  res.json({ message: 'Déconnexion réussie.' });
});

router.post('/change-password', authLimiter, requireAuth, async (req, res) => {
  try {
    const current = typeof req.body.currentPassword === 'string' ? req.body.currentPassword : '';
    const next = typeof req.body.newPassword === 'string' ? req.body.newPassword : '';
    if (current.length < 1 || next.length < 12 || next.length > 128 || Buffer.byteLength(next,'utf8') > 72) return res.status(400).json({ error: 'Mot de passe invalide.' });
    const user = await get('SELECT id,password_hash FROM users WHERE id=?', [req.user.id]);
    if (!user || !(await bcrypt.compare(current, user.password_hash))) return res.status(401).json({ error: 'Mot de passe actuel incorrect.' });
    if (current === next) return res.status(400).json({ error: 'Le nouveau mot de passe doit être différent.' });
    const hash = await bcrypt.hash(next, 12);
    await run("UPDATE users SET password_hash=?,token_version=token_version+1,updated_at=datetime('now') WHERE id=?", [hash, user.id]);
    await run('UPDATE two_factor_challenges SET used=1 WHERE user_id=? AND used=0',[user.id]);
    await revokeUserSessions(user.id);
    clearSessionCookie(res);
    await logSecurity('password_changed', 'success', req, user.id);
    res.json({ message: 'Mot de passe modifié. Reconnectez-vous.' });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Impossible de modifier le mot de passe.' }); }
});

router.post('/forgot-password', authLimiter, async (req, res) => {
  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const generic = { message: 'Si cette adresse correspond à un compte, un lien de récupération sera envoyé.' };
  try {
    const user = await get('SELECT id,email FROM users WHERE email=?', [email]);
    if (!user) return res.json(generic);
    const token = randomToken(32);
    await run('UPDATE password_resets SET used=1 WHERE user_id=? AND used=0', [user.id]);
    await run('INSERT INTO password_resets (user_id,token_hash,expires_at,created_at) VALUES (?,?,?,?)', [user.id, hashToken(token), Date.now() + 30 * 60 * 1000, Date.now()]);
    const origin = process.env.APP_ORIGIN || 'http://localhost:3000';
    await sendReset(user.email, `${origin}/reset-password.html?token=${encodeURIComponent(token)}`);
    await logSecurity('password_reset_requested', 'success', req, user.id);
    res.json(generic);
  } catch (err) { console.error(err); res.json(generic); }
});

router.post('/reset-password', authLimiter, async (req, res) => {
  try {
    const token = typeof req.body.token === 'string' ? req.body.token : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (!token || password.length < 12 || password.length > 128 || Buffer.byteLength(password,'utf8') > 72) return res.status(400).json({ error: 'Token ou mot de passe invalide.' });
    const row = await get('SELECT * FROM password_resets WHERE token_hash=?', [hashToken(token)]);
    if (!row || row.used || row.expires_at < Date.now()) return res.status(400).json({ error: 'Lien invalide ou expiré.' });
    const hash = await bcrypt.hash(password, 12);
    await run("UPDATE users SET password_hash=?,token_version=token_version+1,updated_at=datetime('now') WHERE id=?", [hash, row.user_id]);
    await run('UPDATE two_factor_challenges SET used=1 WHERE user_id=? AND used=0',[row.user_id]);
    await run('UPDATE password_resets SET used=1 WHERE id=?', [row.id]);
    await revokeUserSessions(row.user_id);
    await logSecurity('password_reset', 'success', req, row.user_id);
    res.json({ message: 'Mot de passe modifié avec succès.' });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Impossible de modifier le mot de passe.' }); }
});

module.exports = router;
