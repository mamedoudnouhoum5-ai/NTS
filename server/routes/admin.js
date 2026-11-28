'use strict';

const express = require('express');
const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const bcrypt = require('bcryptjs');
const { requireAuth, requireAdmin, requireOwner } = require('../middleware/auth');
const { all, get, run, transaction } = require('../db');
const { STATUSES } = require('../utils/validation');
const { sendNotification, sendReset } = require('../services/email');
const { randomToken, hashToken } = require('../utils/tokens');
const { decryptSecret, verifyTotp } = require('../utils/totp');
const { validateImage } = require('../utils/media-validation');
const { getMediaDirectory } = require('../utils/media-storage');

const router = express.Router();
router.use(requireAuth, requireAdmin);

const { canTransition } = require('../utils/request-workflow');
const ADMIN_LOG_EVENTS = [
  'login', '2fa_verify', 'totp_verify', 'email_otp_verify', 'totp_recovery', 'totp_enrollment_completed', 'mfa_account_locked', 'logout', 'client_suspended', 'client_reactivated',
  'access_denied', 'rate_limit', 'client_account_deleted', 'request_created', 'request_client_updated', 'request_quote_decision', 'request_status_changed', 'request_assigned',
  'request_internal_note', 'session_invalid', 'validation_error'
];
function maskIp(value) {
  const ip = String(value || '');
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip)) return ip.split('.').slice(0, 2).join('.') + '.x.x';
  if (ip.includes(':')) return ip.split(':').slice(0, 2).join(':') + ':…';
  return '—';
}
function csvCell(value) {
  const raw = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) ? "'" + raw : raw;
  return '"' + safe.replace(/"/g, '""') + '"';
}

async function writeAudit(tx, req, eventType, targetUserId = null, metadata = null) {
  await tx.run(`INSERT INTO security_logs (user_id,actor_user_id,target_user_id,metadata_json,event_type,status,ip,user_agent)
    VALUES (NULL,?,?,?,?,?,?,?)`, [req.user.id,targetUserId,metadata ? JSON.stringify(metadata) : null,eventType,'success',req.ip,String(req.get('user-agent') || '').slice(0,500)]);
}


router.get('/users', async (req, res) => {
  const rows = await all(`SELECT id,username,email,phone,city,quarter,role,is_active AS isActive,is_suspended AS isSuspended,created_at AS createdAt
    FROM users WHERE role='client' OR ?='owner' ORDER BY created_at DESC`, [req.user.role]);
  res.set('Cache-Control', 'no-store');
  res.json(rows);
});

router.post('/users', requireOwner, async (req, res) => {
  const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!/^[A-Za-zÀ-ÖØ-öø-ÿ0-9._-]{3,40}$/.test(username) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Nom d’utilisateur ou adresse email invalide.' });
  }
  try {
    const existing = await get('SELECT id FROM users WHERE username=? OR email=?', [username,email]);
    if (existing) return res.status(409).json({ error: 'Ce nom d’utilisateur ou cet email est déjà utilisé.' });
    const randomPassword = randomToken(48);
    const passwordHash = await bcrypt.hash(randomPassword,12);
    const resetToken = randomToken(32);
    const result = await transaction(async tx => {
      const created = await tx.run("INSERT INTO users (username,email,password_hash,role,is_active,token_version) VALUES (?,?,?,'admin',1,0)", [username,email,passwordHash]);
      await tx.run('INSERT INTO password_resets (user_id,token_hash,expires_at,created_at) VALUES (?,?,?,?)', [created.lastID,hashToken(resetToken),Date.now()+30*60*1000,Date.now()]);
      await tx.run("INSERT INTO security_logs (actor_user_id,target_user_id,event_type,status,ip,user_agent,metadata_json) VALUES (?,?, 'admin_created','success',?,?,?)", [req.user.id,created.lastID,req.ip,String(req.get('user-agent') || '').slice(0,500),JSON.stringify({ username, email })]);
      return { id: created.lastID };
    });
    const origin = (process.env.APP_ORIGIN || '').replace(/\/$/,'');
    if (!origin && process.env.NODE_ENV === 'production') return res.status(503).json({ error: 'Compte créé, mais APP_ORIGIN manque pour envoyer l’invitation. Utilisez le renvoi d’invitation après configuration.' });
    const resetUrl = `${origin || 'http://localhost:3000'}/reset-password.html?token=${encodeURIComponent(resetToken)}`;
    try { await sendReset(email,resetUrl); }
    catch (mailError) { console.error('[ADMIN INVITATION]',mailError.message); return res.status(502).json({ error: 'Compte administrateur créé, mais l’email d’invitation a échoué. Le propriétaire peut relancer l’invitation.' }); }
    res.status(201).json({ message: 'Compte administrateur créé. L’invitation a été envoyée ; le TOTP sera obligatoire à sa première connexion.', userId: result.id });
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT' || /UNIQUE/i.test(error.message)) return res.status(409).json({ error: 'Ce nom d’utilisateur ou cet email est déjà utilisé.' });
    console.error('[ADMIN CREATE]',error.message);
    res.status(500).json({ error: 'Impossible de créer le compte administrateur.' });
  }
});

router.post('/users/:id/invite', requireOwner, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Compte invalide.' });
  try {
    const target = await get("SELECT id,email,role,is_active FROM users WHERE id=?", [id]);
    if (!target || target.role !== 'admin' || target.is_active !== 1) return res.status(404).json({ error: 'Administrateur actif introuvable.' });
    const resetToken = randomToken(32);
    await transaction(async tx => {
      await tx.run('UPDATE password_resets SET used=1 WHERE user_id=? AND used=0', [id]);
      await tx.run('INSERT INTO password_resets (user_id,token_hash,expires_at,created_at) VALUES (?,?,?,?)', [id,hashToken(resetToken),Date.now()+30*60*1000,Date.now()]);
      await tx.run("INSERT INTO security_logs (actor_user_id,target_user_id,event_type,status,ip,user_agent) VALUES (?,?, 'admin_invitation_resent','success',?,?)", [req.user.id,id,req.ip,String(req.get('user-agent') || '').slice(0,500)]);
    });
    const origin = (process.env.APP_ORIGIN || 'http://localhost:3000').replace(/\/$/,'');
    await sendReset(target.email,`${origin}/reset-password.html?token=${encodeURIComponent(resetToken)}`);
    res.json({ message: 'Nouvelle invitation envoyée.' });
  } catch (error) { console.error('[ADMIN INVITE]',error.message); res.status(502).json({ error: 'Impossible d’envoyer l’invitation.' }); }
});

router.patch('/users/:id/contact', requireOwner, async (req, res) => {
  const id = Number(req.params.id);
  const phone = typeof req.body.phone === 'string' ? req.body.phone.trim().slice(0, 20) : '';
  const city = typeof req.body.city === 'string' ? req.body.city.trim().slice(0, 100) : '';
  const quarter = typeof req.body.quarter === 'string' ? req.body.quarter.trim().slice(0, 120) : '';
  if (!Number.isSafeInteger(id) || id < 1 || !/^[+0-9][0-9 .()\-]{7,19}$/.test(phone) || city.length < 2 || quarter.length < 2) {
    return res.status(400).json({ error: 'Coordonnées invalides.' });
  }
  const target = await get('SELECT id,role FROM users WHERE id=?', [id]);
  if (!target || target.role !== 'client') return res.status(404).json({ error: 'Compte client introuvable.' });
  await transaction(async tx => {
    await tx.run("UPDATE users SET phone=?,city=?,quarter=?,updated_at=datetime('now'),token_version=token_version+1 WHERE id=? AND role='client'", [phone,city,quarter,id]);
    await tx.run('DELETE FROM sessions WHERE user_id=?', [id]);
    await tx.run('UPDATE two_factor_challenges SET used=1 WHERE user_id=? AND used=0', [id]);
    await writeAudit(tx,req,'client_contact_changed',id);
  });
  res.json({ message: 'Coordonnées mises à jour. Les sessions du compte ont été révoquées.' });
});

router.post('/users/:id/suspend', requireOwner, async (req, res) => {
  const id = Number(req.params.id);
  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
  if (!Number.isSafeInteger(id) || id < 1 || reason.length < 5) return res.status(400).json({ error: 'Un motif de suspension de cinq caractères minimum est obligatoire.' });
  try {
    const result = await transaction(async tx => {
      const target = await tx.get("SELECT id,username,email,role,is_suspended FROM users WHERE id=?", [id]);
      if (!target || target.role !== 'client') return { error: 'not_found' };
      if (target.is_suspended) return { error: 'already' };
      const updated = await tx.run("UPDATE users SET is_suspended=1,suspension_reason=?,suspended_at=datetime('now'),suspended_by=?,token_version=token_version+1,updated_at=datetime('now') WHERE id=? AND role='client' AND is_suspended=0", [reason,req.user.id,id]);
      if (!updated.changes) return { error: 'conflict' };
      await tx.run('DELETE FROM sessions WHERE user_id=?', [id]);
      await tx.run('UPDATE two_factor_challenges SET used=1 WHERE user_id=? AND used=0', [id]);
      await tx.run("INSERT INTO security_logs (actor_user_id,target_user_id,event_type,status,ip,user_agent,metadata_json) VALUES (?,?, 'client_suspended','success',?,?,?)", [req.user.id,id,req.ip,String(req.get('user-agent') || '').slice(0,500),JSON.stringify({ reason })]);
      await tx.run("INSERT INTO notifications (user_id,type,title,message) VALUES (?,'account_suspended','Compte suspendu',?)", [id,`Votre compte NOUH-TECH SERVICE a été suspendu. Motif : ${reason}`]);
      return { target };
    });
    if (result.error === 'not_found') return res.status(404).json({ error: 'Compte client introuvable.' });
    if (result.error === 'already') return res.status(409).json({ error: 'Ce compte est déjà suspendu.' });
    if (result.error) return res.status(409).json({ error: 'Le compte a changé pendant l’opération.' });
    if (result.target.email) sendNotification(result.target.email,'Compte NOUH-TECH SERVICE suspendu',`Votre compte a été suspendu. Motif : ${reason}`,`<p>Votre compte a été suspendu.</p><p>Motif : ${escapeHtml(reason)}</p>`).catch(err => console.error('[EMAIL SUSPENSION]',err.message));
    res.json({ message: 'Compte suspendu ; ses sessions et défis d’authentification ont été révoqués.' });
  } catch (error) { console.error('[CLIENT SUSPENSION]',error); res.status(500).json({ error: 'Impossible de suspendre ce compte.' }); }
});

router.post('/users/:id/reactivate', requireOwner, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Compte invalide.' });
  try {
    const result = await transaction(async tx => {
      const target = await tx.get("SELECT id,role,is_suspended,is_active FROM users WHERE id=?", [id]);
      if (!target || target.role !== 'client') return { error: 'not_found' };
      if (!target.is_suspended && target.is_active === 1) return { error: 'not_suspended' };
      await tx.run("UPDATE users SET is_suspended=0,is_active=1,suspension_reason=NULL,suspended_at=NULL,suspended_by=NULL,token_version=token_version+1,updated_at=datetime('now') WHERE id=? AND role='client'", [id]);
      await tx.run("INSERT INTO security_logs (actor_user_id,target_user_id,event_type,status,ip,user_agent) VALUES (?,?, 'client_reactivated','success',?,?)", [req.user.id,id,req.ip,String(req.get('user-agent') || '').slice(0,500)]);
      await tx.run("INSERT INTO notifications (user_id,type,title,message) VALUES (?,'account_reactivated','Compte réactivé','Votre compte NOUH-TECH SERVICE a été réactivé.')", [id]);
      return { ok: true };
    });
    if (result.error === 'not_found') return res.status(404).json({ error: 'Compte client introuvable.' });
    if (result.error === 'not_suspended') return res.status(409).json({ error: 'Ce compte n’est pas suspendu.' });
    res.json({ message: 'Compte réactivé. Le client devra se reconnecter.' });
  } catch (error) { console.error('[CLIENT REACTIVATION]',error); res.status(500).json({ error: 'Impossible de réactiver ce compte.' }); }
});

router.patch('/users/:id/role', requireOwner, async (req, res) => {
  const id = Number(req.params.id);
  const role = req.body.role;
  const isActive = req.body.isActive;
  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
  if (!Number.isSafeInteger(id) || id < 1 || !['client','admin'].includes(role) || (isActive !== undefined && typeof isActive !== 'boolean') || reason.length < 5) {
    return res.status(400).json({ error: 'Changement de rôle invalide : rôle, état actif et motif sont requis.' });
  }
  if (id === req.user.id) return res.status(403).json({ error: 'Le compte owner ne peut pas être modifié par la gestion ordinaire.' });
  try {
    const result = await transaction(async tx => {
      const target = await tx.get('SELECT id,role,is_active,is_suspended FROM users WHERE id=?', [id]);
      if (!target || target.role === 'owner') return { error: 'not_found' };
      if (target.role === 'client' && role === 'client') return { error: 'no_role_change' };
      if (target.role === 'client' && role === 'admin' && (target.is_suspended || target.is_active !== 1)) return { error: 'client_unavailable' };
      if (target.role === 'client' && isActive !== undefined) return { error: 'client_activation_via_suspension' };
      const active = isActive === undefined ? target.is_active : (isActive ? 1 : 0);
      await tx.run("UPDATE users SET role=?,is_active=?,totp_secret_enc=CASE WHEN ?='client' THEN NULL ELSE totp_secret_enc END,totp_confirmed_at=CASE WHEN ?='client' THEN NULL ELSE totp_confirmed_at END,totp_last_step=CASE WHEN ?='client' THEN -1 ELSE totp_last_step END,mfa_failed_attempts=0,mfa_locked_until=NULL,token_version=token_version+1,updated_at=datetime('now') WHERE id=?", [role,active,role,role,role,id]);
      if (role === 'client') await tx.run("UPDATE recovery_codes SET used_at=COALESCE(used_at,datetime('now')) WHERE user_id=? AND used_at IS NULL", [id]);
      if (target.role === 'admin' && (role !== 'admin' || !active)) await tx.run("UPDATE requests SET assigned_to=NULL,updated_at=datetime('now') WHERE assigned_to=?", [id]);
      await tx.run('DELETE FROM sessions WHERE user_id=?', [id]);
      await tx.run('UPDATE two_factor_challenges SET used=1 WHERE user_id=? AND used=0', [id]);
      await tx.run("INSERT INTO security_logs (actor_user_id,target_user_id,event_type,status,ip,user_agent,metadata_json) VALUES (?,?, 'admin_privilege_changed','success',?,?,?)", [req.user.id,id,req.ip,String(req.get('user-agent') || '').slice(0,500),JSON.stringify({ from: target.role, to: role, active: Boolean(active), reason })]);
      return { ok: true };
    });
    if (result.error === 'not_found') return res.status(404).json({ error: 'Compte non modifiable.' });
    if (result.error === 'no_role_change') return res.status(400).json({ error: 'Aucun changement de rôle demandé.' });
    if (result.error === 'client_unavailable') return res.status(409).json({ error: 'Un client suspendu ou désactivé doit d’abord être réactivé.' });
    if (result.error === 'client_activation_via_suspension') return res.status(400).json({ error: 'Utilisez la procédure de suspension/réactivation pour modifier l’état d’un client.' });
    res.json({ message: 'Privilèges mis à jour ; toutes les sessions et challenges précédents ont été révoqués.' });
  } catch (error) { console.error('[ROLE CHANGE]',error); res.status(500).json({ error: 'Impossible de modifier les privilèges.' }); }
});

router.delete('/users/:id', requireOwner, async (req, res) => {
  const id = Number(req.params.id);
  const confirmUsername = typeof req.body.confirmUsername === 'string' ? req.body.confirmUsername : '';
  const reason = typeof req.body.reason === 'string' ? req.body.reason.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,500) : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const totpCode = typeof req.body.totpCode === 'string' ? req.body.totpCode : '';
  if (!Number.isSafeInteger(id) || id < 1 || reason.length < 5 || password.length < 1 || !/^\d{6}$/.test(totpCode)) return res.status(400).json({ error: 'Confirmation renforcée, motif, mot de passe et code TOTP requis.' });
  try {
    const deleted = await transaction(async tx => {
      const owner = await tx.get("SELECT id,password_hash,totp_secret_enc,totp_last_step,role,is_active,is_suspended FROM users WHERE id=?",[req.user.id]);
      if (!owner || owner.role !== 'owner' || owner.is_active !== 1 || owner.is_suspended || !owner.totp_secret_enc) throw Object.assign(new Error('Compte propriétaire indisponible.'),{status:401});
      if (!(await bcrypt.compare(password,owner.password_hash))) throw Object.assign(new Error('Réauthentification propriétaire refusée.'),{status:401});
      const totpStep = verifyTotp(decryptSecret(owner.totp_secret_enc),totpCode);
      if (totpStep === null || totpStep <= Number(owner.totp_last_step ?? -1)) throw Object.assign(new Error('Code TOTP incorrect ou déjà utilisé.'),{status:401});
      const target = await tx.get('SELECT id,username,role FROM users WHERE id=?',[id]);
      if (!target || target.role !== 'client') throw Object.assign(new Error('Seul un compte client peut être supprimé par cette procédure.'),{status:404});
      if (target.username !== confirmUsername) throw Object.assign(new Error('Confirmation du nom d’utilisateur incorrecte.'),{status:400});
      const totpConsumed = await tx.run('UPDATE users SET totp_last_step=? WHERE id=? AND totp_last_step<?',[totpStep,owner.id,totpStep]);
      if (!totpConsumed.changes) throw Object.assign(new Error('Code TOTP déjà consommé.'),{status:409});
      await tx.run('UPDATE request_internal_notes SET author_user_id=NULL WHERE request_id IN (SELECT id FROM requests WHERE user_id=?)',[id]);
      await tx.run("UPDATE requests SET user_id=NULL,phone='',city='',quarter='',description='[Données personnelles supprimées]',visitor_name=NULL,visitor_email=NULL,preferred_date=NULL,preferred_time=NULL,scheduled_date=NULL,scheduled_time=NULL,tracking_code=NULL WHERE user_id=?",[id]);
      await tx.run('DELETE FROM users WHERE id=?',[id]);
      await tx.run("INSERT INTO security_logs (actor_user_id,target_user_id,event_type,status,ip,user_agent,metadata_json) VALUES (?,?, 'client_account_deleted','success',?,?,?)",[owner.id,id,req.ip,String(req.get('user-agent')||'').slice(0,500),JSON.stringify({reason,requestsAnonymized:true})]);
      return target.username;
    });
    res.json({ message: `Le compte client ${deleted} a été supprimé et ses demandes anonymisées.` });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('[ADMIN USER DELETE]',error.message);
    res.status(500).json({ error: 'Impossible de supprimer ce compte client.' });
  }
});

function slugify(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,80);
}

router.get('/services', async (_req,res) => {
  const rows = await all(`SELECT id,slug,name,category,media_id AS mediaId,description,price_amount AS priceAmount,price_currency AS priceCurrency,status,created_at AS createdAt,updated_at AS updatedAt
    FROM service_catalog ORDER BY name COLLATE NOCASE`);
  res.set('Cache-Control','no-store'); res.json(rows);
});

router.post('/services', async (req,res) => {
  const name = typeof req.body.name === 'string' ? req.body.name.trim().slice(0,120) : '';
  const description = typeof req.body.description === 'string' ? req.body.description.trim().slice(0,3000) : '';
  const category = req.body.category === undefined ? 'other' : req.body.category;
  const priceAmount = req.user.role === 'owner' && req.body.priceAmount !== undefined && req.body.priceAmount !== null && req.body.priceAmount !== '' ? Number(req.body.priceAmount) : null;
  if (name.length < 3 || !['tv','it','documents','network','other'].includes(category) || description.length > 3000 || (req.user.role === 'owner' && priceAmount !== null && (!Number.isSafeInteger(priceAmount) || priceAmount < 0 || priceAmount > 100000000))) return res.status(400).json({ error: 'Nom, catégorie, description ou prix invalide.' });
  const slug = slugify(name); if (!slug) return res.status(400).json({ error: 'Identifiant de service invalide.' });
  try {
    const status = req.user.role === 'owner' ? 'published' : 'draft';
    const id = await transaction(async tx => {
      const created = await tx.run(`INSERT INTO service_catalog (slug,name,category,description,price_amount,status,created_by,approved_by,updated_by) VALUES (?,?,?,?,?,?,?,?,?)`, [slug,name,category,description,priceAmount,status,req.user.id,req.user.role === 'owner' ? req.user.id : null,req.user.id]);
      await writeAudit(tx,req,'service_created',null,{ serviceId:created.lastID,slug,status });
      return created.lastID;
    });
    res.status(201).json({ message: status === 'draft' ? 'Service créé en brouillon ; validation du propriétaire requise.' : 'Service publié.',id,status });
  } catch(error) {
    if (/UNIQUE/i.test(error.message)) return res.status(409).json({ error: 'Un service avec ce nom existe déjà.' });
    console.error('[SERVICE CREATE]',error.message); res.status(500).json({ error: 'Impossible de créer le service.' });
  }
});

router.patch('/services/:id', async (req,res) => {
  const id=Number(req.params.id); if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Service invalide.'});
  const current=await get('SELECT * FROM service_catalog WHERE id=?',[id]); if(!current)return res.status(404).json({error:'Service introuvable.'});
  const description=typeof req.body.description==='string'?req.body.description.trim():current.description;
  if(description.length>3000)return res.status(400).json({error:'Description trop longue.'});
  let name=current.name,category=current.category||'other',mediaId=current.media_id,priceAmount=current.price_amount,priceCurrency=current.price_currency;
  if(req.body.mediaId!==undefined){mediaId=req.body.mediaId===null||req.body.mediaId===''?null:Number(req.body.mediaId);if(mediaId!==null){const asset=await get('SELECT id FROM media_assets WHERE id=? AND archived_at IS NULL',[mediaId]);if(!asset)return res.status(400).json({error:'Média indisponible.'});}}
  if(req.user.role==='owner'){
    if(req.body.name!==undefined)name=typeof req.body.name==='string'?req.body.name.trim().slice(0,120):'';
    if(req.body.category!==undefined)category=req.body.category;
    if(req.body.priceAmount!==undefined)priceAmount=req.body.priceAmount===null||req.body.priceAmount===''?null:Number(req.body.priceAmount);
    if(req.body.priceCurrency!==undefined)priceCurrency=req.body.priceCurrency;
  } else if(req.body.name!==undefined||req.body.category!==undefined||req.body.priceAmount!==undefined||req.body.priceCurrency!==undefined) return res.status(403).json({error:'Seul le propriétaire peut modifier le nom, la catégorie ou le prix.'});
  if(name.length<3||!['tv','it','documents','network','other'].includes(category)||(priceAmount!==null&&(!Number.isSafeInteger(priceAmount)||priceAmount<0||priceAmount>100000000))||!['XOF'].includes(priceCurrency))return res.status(400).json({error:'Nom, catégorie ou prix invalide.'});
  try{await transaction(async tx=>{await tx.run("UPDATE service_catalog SET name=?,category=?,media_id=?,description=?,price_amount=?,price_currency=?,updated_by=?,updated_at=datetime('now') WHERE id=?",[name,category,mediaId,description,priceAmount,priceCurrency,req.user.id,id]);await writeAudit(tx,req,'service_updated',null,{serviceId:id,priceChanged:req.user.role==='owner'&&req.body.priceAmount!==undefined,mediaChanged:req.body.mediaId!==undefined});});res.json({message:'Service mis à jour.'});}
  catch(error){console.error('[SERVICE UPDATE]',error.message);res.status(500).json({error:'Impossible de modifier le service.'});}
});

router.post('/services/:id/approve',requireOwner,async(req,res)=>{
  const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Service invalide.'});
  const changed=await transaction(async tx=>{const result=await tx.run("UPDATE service_catalog SET status='published',archived_at=NULL,approved_by=?,updated_by=?,updated_at=datetime('now') WHERE id=? AND status='draft'",[req.user.id,req.user.id,id]);if(result.changes)await writeAudit(tx,req,'service_approved',null,{serviceId:id});return result.changes;});
  if(!changed)return res.status(404).json({error:'Brouillon de service introuvable.'});res.json({message:'Service approuvé et publié.'});
});

router.post('/services/:id/archive',async(req,res)=>{
  const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Service invalide.'});
  const changed=await transaction(async tx=>{const result=await tx.run("UPDATE service_catalog SET status='archived',archived_at=datetime('now'),updated_by=?,updated_at=datetime('now') WHERE id=? AND status!='archived'",[req.user.id,id]);if(result.changes)await writeAudit(tx,req,'service_archived',null,{serviceId:id});return result.changes;});
  if(!changed)return res.status(404).json({error:'Service introuvable ou déjà archivé.'});res.json({message:'Service archivé.'});
});

router.delete('/services/:id',requireOwner,async(req,res)=>{
  const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Service invalide.'});
  const changed=await transaction(async tx=>{const result=await tx.run('DELETE FROM service_catalog WHERE id=?',[id]);if(result.changes)await writeAudit(tx,req,'service_deleted',null,{serviceId:id});return result.changes;});
  if(!changed)return res.status(404).json({error:'Service introuvable.'});res.json({message:'Service supprimé du catalogue. Les demandes historiques conservent leur libellé.'});
});

const OWNER_ONLY_CONTENT_KEYS=new Set(['official.contact.phone','official.contact.email','official.contact.whatsapp','official.hours','official.location','official.address']);
function isEditableContentKey(key){return /^(home\.(hero|banner|section)\.[a-z0-9_.-]+|faq\.[a-z0-9_.-]+|practical\.[a-z0-9_.-]+)$/.test(key)||OWNER_ONLY_CONTENT_KEYS.has(key);}
router.get('/content',async(req,res)=>{
  const rows=await all(`SELECT content_key AS key,content_value AS value,content_type AS type,status,archived_at AS archivedAt,updated_at AS updatedAt FROM site_content ${req.user.role==='owner'?'':"WHERE content_key NOT LIKE 'official.%'"} ORDER BY content_key`);
  res.set('Cache-Control','no-store');res.json(rows);
});
router.put('/content/:key',async(req,res)=>{
  const key=String(req.params.key||'').trim().toLowerCase();const value=typeof req.body.value==='string'?req.body.value:'';const type=req.body.type==='json'?'json':'text';
  if(!isEditableContentKey(key))return res.status(400).json({error:'Clé de contenu non autorisée.'});
  if(OWNER_ONLY_CONTENT_KEYS.has(key)&&req.user.role!=='owner')return res.status(403).json({error:'Seul le propriétaire peut modifier les coordonnées officielles et les horaires.'});
  if(value.length>10000||/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value)||(type==='json'&&(()=>{try{JSON.parse(value);return false;}catch{return true;}})()))return res.status(400).json({error:'Contenu trop long, caractères de contrôle ou JSON invalide.'});
  if(key==='official.contact.email'&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()))return res.status(400).json({error:'Adresse email officielle invalide.'});
  if(key==='official.contact.phone'&&!/^[+0-9][0-9 .()\-]{7,19}$/.test(value.trim()))return res.status(400).json({error:'Téléphone officiel invalide.'});
  if(key==='official.contact.whatsapp'&&!/^\+?[0-9]{8,15}$/.test(value.replace(/[ .()\-]/g,'')))return res.status(400).json({error:'Numéro WhatsApp invalide.'});
  await transaction(async tx=>{await tx.run(`INSERT INTO site_content (content_key,content_value,content_type,updated_by,status,archived_at,updated_at) VALUES (?,?,?,?, 'published',NULL,datetime('now')) ON CONFLICT(content_key) DO UPDATE SET content_value=excluded.content_value,content_type=excluded.content_type,updated_by=excluded.updated_by,status='published',archived_at=NULL,updated_at=datetime('now')`,[key,value,type,req.user.id]);await writeAudit(tx,req,'site_content_published',null,{key,type,length:value.length});});
  res.json({message:'Contenu publié.'});
});
router.post('/content/:key/archive',async(req,res)=>{
  const key=String(req.params.key||'').trim().toLowerCase();if(!isEditableContentKey(key))return res.status(400).json({error:'Clé de contenu non autorisée.'});
  if(OWNER_ONLY_CONTENT_KEYS.has(key)&&req.user.role!=='owner')return res.status(403).json({error:'Seul le propriétaire peut archiver les coordonnées officielles.'});
  const changed=await transaction(async tx=>{const result=await tx.run("UPDATE site_content SET archived_at=datetime('now'),status='archived',updated_by=?,updated_at=datetime('now') WHERE content_key=? AND archived_at IS NULL",[req.user.id,key]);if(result.changes)await writeAudit(tx,req,'site_content_archived',null,{key});return result.changes;});
  if(!changed)return res.status(404).json({error:'Contenu introuvable ou déjà archivé.'});res.json({message:'Contenu archivé.'});
});
router.delete('/content/:key',requireOwner,async(req,res)=>{
  const key=String(req.params.key||'').trim().toLowerCase();if(!isEditableContentKey(key))return res.status(400).json({error:'Clé de contenu non autorisée.'});
  const changed=await transaction(async tx=>{const result=await tx.run('DELETE FROM site_content WHERE content_key=?',[key]);if(result.changes)await writeAudit(tx,req,'site_content_deleted',null,{key});return result.changes;});
  if(!changed)return res.status(404).json({error:'Contenu introuvable.'});res.json({message:'Contenu supprimé définitivement.'});
});

async function storeMedia(buffer,contentType,actor,req){
  const image=validateImage(buffer,contentType);if(!image)throw Object.assign(new Error('Image invalide. Seuls JPEG, PNG et WebP valides de 5 Mo maximum sont acceptés.'),{status:400});
  const root=await getMediaDirectory();const storageKey=crypto.randomBytes(24).toString('hex')+image.extension;const filePath=path.join(root,storageKey);
  await fs.writeFile(filePath,buffer,{flag:'wx',mode:0o600});const sha256=crypto.createHash('sha256').update(buffer).digest('hex');
  try{const id=await transaction(async tx=>{const inserted=await tx.run('INSERT INTO media_assets (storage_key,mime_type,size_bytes,sha256,uploaded_by) VALUES (?,?,?,?,?)',[storageKey,image.mimeType,buffer.length,sha256,actor.id]);await writeAudit(tx,req,'media_uploaded',null,{mediaId:inserted.lastID,mimeType:image.mimeType,sizeBytes:buffer.length,width:image.width,height:image.height,sha256});return inserted.lastID;});return{id,storageKey,mimeType:image.mimeType,sizeBytes:buffer.length,width:image.width,height:image.height};}
  catch(error){await fs.unlink(filePath).catch(()=>{});throw error;}
}
function rawImageBody(){return express.raw({type:['image/jpeg','image/png','image/webp'],limit:'5mb'});}
router.get('/media',async(req,res)=>{const includeArchived=req.user.role==='owner'&&req.query.includeArchived==='1';const rows=await all(`SELECT id,mime_type AS mimeType,size_bytes AS sizeBytes,sha256,created_at AS createdAt,archived_at AS archivedAt FROM media_assets ${includeArchived?'':'WHERE archived_at IS NULL'} ORDER BY created_at DESC`);res.set('Cache-Control','no-store');res.json(rows.map(row=>({...row,url:`/api/media/${row.id}`})));});
router.post('/media',rawImageBody(),async(req,res)=>{
  if(!Buffer.isBuffer(req.body))return res.status(415).json({error:'Envoyez une image JPEG, PNG ou WebP.'});const contentType=String(req.get('content-type')||'').split(';')[0].trim().toLowerCase();
  try{const stored=await storeMedia(req.body,contentType,req.user,req);res.status(201).json({message:'Média ajouté.',id:stored.id,url:`/api/media/${stored.id}`,mimeType:stored.mimeType,sizeBytes:stored.sizeBytes,width:stored.width,height:stored.height});}
  catch(error){console.error('[MEDIA UPLOAD]',error.message);res.status(error.status||500).json({error:error.status?error.message:'Impossible d’enregistrer ce média.'});}
});
router.post('/media/:id/replace',rawImageBody(),async(req,res)=>{
  const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1||!Buffer.isBuffer(req.body))return res.status(400).json({error:'Média ou fichier invalide.'});
  const old=await get('SELECT id FROM media_assets WHERE id=? AND archived_at IS NULL',[id]);if(!old)return res.status(404).json({error:'Média introuvable.'});
  const contentType=String(req.get('content-type')||'').split(';')[0].trim().toLowerCase();const image=validateImage(req.body,contentType);if(!image)return res.status(400).json({error:'Image invalide. Seuls JPEG, PNG et WebP valides de 5 Mo maximum sont acceptés.'});
  const root=await getMediaDirectory();const storageKey=crypto.randomBytes(24).toString('hex')+image.extension;const filePath=path.join(root,storageKey);const sha256=crypto.createHash('sha256').update(req.body).digest('hex');
  try{
    await fs.writeFile(filePath,req.body,{flag:'wx',mode:0o600});
    const newId=await transaction(async tx=>{
      const inserted=await tx.run('INSERT INTO media_assets (storage_key,mime_type,size_bytes,sha256,uploaded_by) VALUES (?,?,?,?,?)',[storageKey,image.mimeType,req.body.length,sha256,req.user.id]);
      await tx.run('UPDATE service_catalog SET media_id=? WHERE media_id=?',[inserted.lastID,id]);
      await tx.run("UPDATE media_assets SET archived_at=datetime('now') WHERE id=? AND archived_at IS NULL",[id]);
      await writeAudit(tx,req,'media_replaced',null,{oldMediaId:id,newMediaId:inserted.lastID,mimeType:image.mimeType,sizeBytes:req.body.length,sha256});
      return inserted.lastID;
    });
    res.status(201).json({message:'Média remplacé ; l’ancien fichier est archivé.',id:newId,url:`/api/media/${newId}`});
  }catch(error){await fs.unlink(filePath).catch(()=>{});console.error('[MEDIA REPLACE]',error.message);res.status(500).json({error:'Impossible de remplacer ce média.'});}
});

router.post('/media/:id/archive',async(req,res)=>{const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Média invalide.'});const changed=await transaction(async tx=>{const result=await tx.run("UPDATE media_assets SET archived_at=datetime('now') WHERE id=? AND archived_at IS NULL",[id]);if(result.changes)await writeAudit(tx,req,'media_archived',null,{mediaId:id});return result.changes;});if(!changed)return res.status(404).json({error:'Média introuvable ou déjà archivé.'});res.json({message:'Média archivé.'});});
router.delete('/media/:id',requireOwner,async(req,res)=>{const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Média invalide.'});const asset=await get('SELECT storage_key FROM media_assets WHERE id=?',[id]);if(!asset)return res.status(404).json({error:'Média introuvable.'});await transaction(async tx=>{await tx.run('UPDATE service_catalog SET media_id=NULL WHERE media_id=?',[id]);await tx.run('DELETE FROM media_assets WHERE id=?',[id]);await writeAudit(tx,req,'media_deleted',null,{mediaId:id});});await fs.unlink(path.join(await getMediaDirectory(),asset.storage_key)).catch(error=>console.error('[MEDIA DELETE FILE]',error.message));res.json({message:'Média supprimé définitivement.'});});

router.get('/assignees',async(_req,res)=>{const rows=await all("SELECT id,username,role FROM users WHERE role IN ('admin','owner') AND is_active=1 AND is_suspended=0 ORDER BY role DESC,username COLLATE NOCASE");res.set('Cache-Control','no-store');res.json(rows);});

router.get('/search', async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim().replace(/[\u0000-\u001f]/g, '').slice(0, 80) : '';
  if (query.length < 2) return res.json({ users: [], requests: [] });
  const [users, requests] = await Promise.all([
    all(`SELECT id,username,city FROM users WHERE instr(lower(username),lower(?))>0 OR instr(lower(email),lower(?))>0 OR instr(lower(city),lower(?))>0 ORDER BY username LIMIT 8`, [query, query, query]),
    all(`SELECT id,service,city,status,created_at AS createdAt FROM requests WHERE instr(lower(service),lower(?))>0 OR instr(lower(city),lower(?))>0 OR CAST(id AS TEXT)=? ORDER BY created_at DESC LIMIT 8`, [query, query, query])
  ]);
  res.set('Cache-Control', 'no-store');
  res.json({ users, requests });
});

router.get('/requests', async (_req, res) => res.json(await all(`SELECT r.id,r.service,r.description,r.city,r.quarter,r.phone,r.visitor_name AS visitorName,r.visitor_email AS visitorEmail,
 r.preferred_date AS preferredDate,r.preferred_time AS preferredTime,r.status,r.assigned_to AS assignedTo,r.scheduled_date AS scheduledDate,r.scheduled_time AS scheduledTime,
 r.quote_amount AS quoteAmount,r.quote_currency AS quoteCurrency,r.quote_status AS quoteStatus,r.invoice_number AS invoiceNumber,r.invoice_amount AS invoiceAmount,r.invoice_issued_at AS invoiceIssuedAt,
 r.created_at AS createdAt,r.updated_at AS updatedAt,r.user_id AS userId,COALESCE(u.username,r.visitor_name,'Visiteur') AS requesterName,COALESCE(u.email,r.visitor_email) AS requesterEmail
 FROM requests r LEFT JOIN users u ON u.id=r.user_id ORDER BY r.created_at DESC`)));

router.patch('/requests/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const status = typeof req.body.status === 'string' ? req.body.status : '';
    const note = typeof req.body.adminNote === 'string' ? req.body.adminNote.trim().slice(0, 2000) : '';
    const hasAssignment = Object.prototype.hasOwnProperty.call(req.body, 'assignedToId');
    const assignedToId = req.body.assignedToId === null || req.body.assignedToId === '' ? null : Number(req.body.assignedToId);
    const hasScheduledDate = Object.prototype.hasOwnProperty.call(req.body, 'scheduledDate');
    const hasScheduledTime = Object.prototype.hasOwnProperty.call(req.body, 'scheduledTime');
    const hasQuoteAmount = Object.prototype.hasOwnProperty.call(req.body, 'quoteAmount');
    const hasQuoteStatus = Object.prototype.hasOwnProperty.call(req.body, 'quoteStatus');
    const hasInvoiceAmount = Object.prototype.hasOwnProperty.call(req.body, 'invoiceAmount');
    const scheduledDateInput = typeof req.body.scheduledDate === 'string' && req.body.scheduledDate ? req.body.scheduledDate.trim() : null;
    const scheduledTimeInput = typeof req.body.scheduledTime === 'string' && req.body.scheduledTime ? req.body.scheduledTime.trim() : null;
    const quoteAmountInput = req.body.quoteAmount === '' || req.body.quoteAmount == null ? null : Number(req.body.quoteAmount);
    const quoteStatusInput = typeof req.body.quoteStatus === 'string' ? req.body.quoteStatus : 'none';
    const invoiceAmountInput = req.body.invoiceAmount === '' || req.body.invoiceAmount == null ? null : Number(req.body.invoiceAmount);
    if (!Number.isInteger(id) || !STATUSES.has(status)) return res.status(400).json({ error: 'Statut invalide.' });
    if (hasAssignment && assignedToId !== null && (!Number.isSafeInteger(assignedToId) || assignedToId < 1)) return res.status(400).json({ error: 'Affectation invalide.' });
    if (scheduledDateInput && !/^\d{4}-\d{2}-\d{2}$/.test(scheduledDateInput)) return res.status(400).json({ error: 'Date de rendez-vous invalide.' });
    if (scheduledTimeInput && !/^([01]\d|2[0-3]):[0-5]\d$/.test(scheduledTimeInput)) return res.status(400).json({ error: 'Heure de rendez-vous invalide.' });
    if (scheduledDateInput && scheduledDateInput < new Date().toISOString().slice(0, 10)) return res.status(400).json({ error: 'Le rendez-vous ne peut pas être dans le passé.' });
    if ((quoteAmountInput !== null && (!Number.isInteger(quoteAmountInput) || quoteAmountInput < 0 || quoteAmountInput > 100000000)) || (invoiceAmountInput !== null && (!Number.isInteger(invoiceAmountInput) || invoiceAmountInput < 0 || invoiceAmountInput > 100000000))) return res.status(400).json({ error: 'Montant invalide.' });
    if (!['none', 'draft', 'sent', 'accepted', 'declined'].includes(quoteStatusInput)) return res.status(400).json({ error: 'Statut du devis invalide.' });

    const result = await transaction(async tx => {
      const current = await tx.get('SELECT r.*,u.email,u.username FROM requests r LEFT JOIN users u ON u.id=r.user_id WHERE r.id=?', [id]);
      if (!current) return { error: 'not_found' };
      const scheduledDate = hasScheduledDate ? scheduledDateInput : current.scheduled_date;
      const scheduledTime = hasScheduledTime ? scheduledTimeInput : current.scheduled_time;
      const quoteAmount = hasQuoteAmount ? quoteAmountInput : current.quote_amount;
      const quoteStatus = hasQuoteStatus ? quoteStatusInput : current.quote_status;
      const invoiceAmount = hasInvoiceAmount ? invoiceAmountInput : current.invoice_amount;
      if (!canTransition(current.status, status)) return { error: 'transition', currentStatus: current.status };
      if (hasAssignment && assignedToId !== null) {
        const assignee = await tx.get("SELECT id FROM users WHERE id=? AND role IN ('admin','owner') AND is_active=1 AND is_suspended=0", [assignedToId]);
        if (!assignee) return { error: 'assignee' };
      }
      let invoiceNumber = current.invoice_number, issuedAt = current.invoice_issued_at;
      if (invoiceAmount !== null && !invoiceNumber) { invoiceNumber = `FAC-${new Date().getFullYear()}-${String(id).padStart(5, '0')}`; issuedAt = new Date().toISOString(); }
      const nextAssignedTo = hasAssignment ? assignedToId : current.assigned_to;
      const assignmentChanged = hasAssignment && nextAssignedTo !== current.assigned_to;
      const changedStatus = current.status !== status;
      const update = await tx.run(`UPDATE requests SET status=?,scheduled_date=?,scheduled_time=?,quote_amount=?,quote_status=?,invoice_number=?,invoice_amount=?,invoice_issued_at=?,
        assigned_to=?,assigned_by=CASE WHEN ? THEN ? ELSE assigned_by END,assigned_at=CASE WHEN ? THEN datetime('now') ELSE assigned_at END,updated_at=datetime('now')
        WHERE id=? AND status=?`, [status, scheduledDate, scheduledTime, quoteAmount, quoteStatus, invoiceNumber, invoiceAmount, issuedAt,
        nextAssignedTo, assignmentChanged ? 1 : 0, req.user.id, assignmentChanged ? 1 : 0, id, current.status]);
      if (!update.changes) return { error: 'conflict' };
      if (changedStatus) {
        await tx.run('INSERT INTO request_events (request_id,status,actor_user_id) VALUES (?,?,?)', [id, status, req.user.id]);
        await writeAudit(tx, req, 'request_status_changed', current.user_id, { requestId: id, from: current.status, to: status });
      }
      if (assignmentChanged) await writeAudit(tx, req, 'request_assigned', current.user_id, { requestId: id, assignedToId: nextAssignedTo });
      if (note) {
        await tx.run('INSERT INTO request_internal_notes (request_id,author_user_id,note) VALUES (?,?,?)', [id, req.user.id, note]);
        await writeAudit(tx, req, 'request_internal_note', current.user_id, { requestId: id });
      }
      return { current, invoiceNumber, changedStatus, assignmentChanged, quoteAmount, quoteStatus, scheduledDate, scheduledTime };
    });

    if (result.error === 'not_found') return res.status(404).json({ error: 'Demande introuvable.' });
    if (result.error === 'transition') return res.status(409).json({ error: `Transition interdite depuis ${result.currentStatus}.` });
    if (result.error === 'assignee') return res.status(400).json({ error: 'Le compte choisi n’est pas un administrateur actif.' });
    if (result.error === 'conflict') return res.status(409).json({ error: 'La demande a été modifiée simultanément. Rechargez-la avant de réessayer.' });

    let message = `Votre demande #${String(id).padStart(5, '0')} est maintenant : ${statusLabel(status)}.`;
    if (result.quoteStatus === 'sent' && result.quoteAmount !== null) message += ` Un devis de ${result.quoteAmount.toLocaleString('fr-FR')} ${result.current.quote_currency || 'XOF'} est disponible.`;
    if (result.scheduledDate) message += ` Rendez-vous : ${result.scheduledDate}${result.scheduledTime ? ` à ${result.scheduledTime}` : ''}.`;
    if (result.invoiceNumber) message += ` Facture : ${result.invoiceNumber}.`;
    if (result.current.user_id) { try { await run("INSERT INTO notifications (user_id,type,title,message) VALUES (?, 'request_update','Mise à jour de votre demande',?)", [result.current.user_id, message]); } catch(error) { console.error('[ADMIN REQUEST NOTIFICATION]',error.message); } }
    const destinationEmail = result.current.email || result.current.visitor_email;
    if (destinationEmail && (result.changedStatus || result.quoteStatus === 'sent' || result.invoiceNumber || result.scheduledDate)) {
      sendNotification(destinationEmail, 'Mise à jour de votre demande — NOUH-TECH SERVICE', message, `<p>${escapeHtml(message)}</p>`).catch(err => console.error('[EMAIL ADMIN REQUEST]', err.message));
    }
    res.json({ message: 'Demande mise à jour.', invoiceNumber: result.invoiceNumber });
  } catch (err) { console.error('[ADMIN REQUEST]', err); res.status(500).json({ error: 'Impossible de mettre à jour la demande.' }); }
});

router.get('/requests/:id/notes', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Demande invalide.' });
  const exists = await get('SELECT id FROM requests WHERE id=?', [id]);
  if (!exists) return res.status(404).json({ error: 'Demande introuvable.' });
  const notes = await all(`SELECT n.id,n.note,n.created_at AS createdAt,u.username AS author
    FROM request_internal_notes n LEFT JOIN users u ON u.id=n.author_user_id
    WHERE n.request_id=? ORDER BY n.created_at DESC`, [id]);
  res.set('Cache-Control', 'no-store');
  res.json(notes);
});

router.get('/logs', async (req, res) => {
  await run("INSERT INTO security_logs (actor_user_id,target_user_id,event_type,status,ip,user_agent) VALUES (?,?, 'security_logs_viewed','success',?,?)", [req.user.id,req.user.id,req.ip,String(req.get('user-agent') || '').slice(0,500)]);
  const isOwner = req.user.role === 'owner';
  const rows = isOwner
    ? await all(`SELECT l.id,l.event_type AS type,l.status,l.ip,l.metadata_json AS details,l.created_at AS date,COALESCE(a.username,'Système') AS actor,COALESCE(t.username,'—') AS target FROM security_logs l LEFT JOIN users a ON a.id=l.actor_user_id LEFT JOIN users t ON t.id=l.target_user_id ORDER BY l.created_at DESC LIMIT 500`)
    : await all(`SELECT l.id,l.event_type AS type,l.status,l.ip,l.created_at AS date,COALESCE(a.username,'Système') AS actor FROM security_logs l LEFT JOIN users a ON a.id=l.actor_user_id WHERE l.event_type IN (${ADMIN_LOG_EVENTS.map(() => '?').join(',')}) ORDER BY l.created_at DESC LIMIT 200`, ADMIN_LOG_EVENTS);
  res.set('Cache-Control', 'no-store');
  res.json(rows.map(row => ({ ...row, ip: isOwner ? row.ip : maskIp(row.ip) })));
});

router.get('/logs/export.csv', requireOwner, async (_req, res) => {
  await run("INSERT INTO security_logs (actor_user_id,target_user_id,event_type,status,ip,user_agent) VALUES (?,?, 'security_logs_export','success',?,?)", [_req.user.id,_req.user.id,_req.ip,String(_req.get('user-agent') || '').slice(0,500)]);
  const rows = await all(`SELECT l.id,l.event_type,l.status,l.ip,l.user_agent,l.metadata_json,l.created_at,COALESCE(a.username,'Système') AS actor,COALESCE(t.username,'—') AS target
    FROM security_logs l LEFT JOIN users a ON a.id=l.actor_user_id LEFT JOIN users t ON t.id=l.target_user_id ORDER BY l.created_at DESC`);
  const header = ['id','event_type','status','ip','user_agent','metadata_json','created_at','actor','target'];
  const body = rows.map(row => header.map(key => csvCell(row[key])).join(';'));
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="nouh-tech-journaux-securite.csv"');
  res.send('\ufeff' + [header.join(';'), ...body].join('\n'));
});

router.get('/stats', async (_req, res) => {
  const [users, open, completed, alerts, revenue] = await Promise.all([
    get("SELECT COUNT(*) AS n FROM users WHERE role='client'"),
    get("SELECT COUNT(*) AS n FROM requests WHERE status NOT IN ('completed','cancelled')"),
    get("SELECT COUNT(*) AS n FROM requests WHERE status='completed'"),
    get("SELECT COUNT(*) AS n FROM security_logs WHERE status='failure'"),
    get('SELECT COALESCE(SUM(invoice_amount),0) AS n FROM requests WHERE invoice_amount IS NOT NULL')
  ]);
  res.json({ users: users.n, openRequests: open.n, completed: completed.n, alerts: alerts.n, revenueXof: revenue.n });
});

router.get('/stats/timeline', async (req, res) => {
  const requestedPeriod = typeof req.query.period === 'string' ? req.query.period : '30d';
  const periods = {
    '7d': { modifier: '-6 days', bucket: 'date(created_at)' },
    '30d': { modifier: '-29 days', bucket: 'date(created_at)' },
    '90d': { modifier: '-89 days', bucket: 'date(created_at)' },
    '12m': { modifier: '-11 months', bucket: "strftime('%Y-%m', created_at)" }
  };
  const period = periods[requestedPeriod] ? requestedPeriod : '30d';
  const config = periods[period];
  try {
    const [activity, statuses] = await Promise.all([
      all(`SELECT ${config.bucket} AS bucket, COUNT(*) AS requests
           FROM requests
           WHERE date(created_at) >= date('now', ?)
           GROUP BY bucket ORDER BY bucket ASC`, [config.modifier]),
      all(`SELECT status, COUNT(*) AS total FROM requests GROUP BY status ORDER BY status ASC`)
    ]);
    res.set('Cache-Control', 'no-store');
    res.json({ period, activity, statuses, updatedAt: new Date().toISOString() });
  } catch (error) {
    console.error('[ADMIN STATS TIMELINE]', error.message);
    res.status(500).json({ error: 'Les données des graphiques sont temporairement indisponibles.' });
  }
});

router.get('/requests.csv', requireOwner, async (_req, res) => {
  await run("INSERT INTO security_logs (actor_user_id,target_user_id,event_type,status,ip,user_agent) VALUES (?,?, 'requests_csv_export','success',?,?)", [_req.user.id,_req.user.id,_req.ip,String(_req.get('user-agent') || '').slice(0,500)]);
  const rows = await all(`SELECT r.id,COALESCE(u.username,r.visitor_name,'Visiteur') AS username,COALESCE(u.email,r.visitor_email) AS email,r.service,r.phone,r.city,r.quarter,r.preferred_date,r.preferred_time,r.status,r.quote_amount,r.quote_status,r.invoice_number,r.invoice_amount,r.created_at FROM requests r LEFT JOIN users u ON u.id=r.user_id ORDER BY r.created_at DESC`);
  const headers = ['id','client','email','service','telephone','ville','quartier','date_souhaitee','creneau','statut','devis_xof','statut_devis','facture','facture_xof','cree_le'];
  const esc = v => {
    const value = String(v ?? '');
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const lines = [headers.join(';'), ...rows.map(r => [r.id,r.username,r.email,r.service,r.phone,r.city,r.quarter,r.preferred_date,r.preferred_time,r.status,r.quote_amount,r.quote_status,r.invoice_number,r.invoice_amount,r.created_at].map(esc).join(';'))];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', 'attachment; filename="nouh-tech-demandes.csv"'); res.send('\ufeff' + lines.join('\n'));
});

function statusLabel(s) { return { pending:'En attente', review:'En étude', scheduled:'Planifiée', in_progress:'En cours', completed:'Terminée', cancelled:'Annulée' }[s] || s; }
function escapeHtml(v) { return String(v).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#039;' }[c])); }
module.exports = router;
