'use strict';

const express = require('express');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { optionalAuth, requireAuth } = require('../middleware/auth');
const { get, all, run, transaction } = require('../db');
const { validateRequest } = require('../utils/validation');
const { sendNotification } = require('../services/email');
const { createRateLimitStore } = require('../utils/rate-limit-store');
const { logSecurity } = require('../middleware/security');

const router = express.Router();
const requestWindowMs = 15 * 60 * 1000;
const publicRequestLimiter = rateLimit({
  windowMs: requestWindowMs,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  store: createRateLimitStore(requestWindowMs, 'public-request'),
  handler: (req,res) => { logSecurity('rate_limit','warning',req,req.user?.id || null); res.status(429).json({ error: 'Trop de demandes depuis cette adresse. Réessayez plus tard.' }); }
});
const trackingLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  store: createRateLimitStore(15 * 60 * 1000, 'public-request-tracking'),
  handler: (req,res) => { logSecurity('rate_limit','warning',req,req.user?.id || null); res.status(429).json({ error: 'Trop de consultations. Réessayez plus tard.' }); }
});

async function isPublishedService(name) {
  const row = await get("SELECT id FROM service_catalog WHERE name=? AND status='published' AND archived_at IS NULL", [name]);
  return Boolean(row);
}

router.get('/track/:reference', trackingLimiter, async (req, res) => {
  const reference = String(req.params.reference || '').trim().toUpperCase();
  if (!/^NT-\d{4}-[A-Z0-9]{10}$/.test(reference)) return res.status(404).json({ error: 'Référence introuvable.' });
  const row = await get('SELECT status,updated_at AS updatedAt FROM requests WHERE tracking_code=?', [reference]);
  if (!row) return res.status(404).json({ error: 'Référence introuvable.' });
  res.json({ status: row.status, updatedAt: row.updatedAt });
});

router.get('/', requireAuth, async (req, res) => {
  const rows = await all(`SELECT id,service,description,city,quarter,phone,preferred_date AS preferredDate,preferred_time AS preferredTime,scheduled_date AS scheduledDate,scheduled_time AS scheduledTime,status,
    quote_amount AS quoteAmount,quote_currency AS quoteCurrency,quote_status AS quoteStatus,invoice_number AS invoiceNumber,invoice_amount AS invoiceAmount,invoice_issued_at AS invoiceIssuedAt,
    created_at AS createdAt,updated_at AS updatedAt FROM requests WHERE user_id=? ORDER BY created_at DESC`, [req.user.id]);
  res.json(rows);
});

router.get('/:id/history', requireAuth, async (req, res) => {
  const id = Number(req.params.id); if (!Number.isInteger(id)) return res.status(400).json({ error: 'Demande invalide.' });
  const owner = await get('SELECT id FROM requests WHERE id=? AND user_id=?', [id, req.user.id]); if (!owner) return res.status(404).json({ error: 'Demande introuvable.' });
  const rows = await all('SELECT status,created_at AS createdAt FROM request_events WHERE request_id=? ORDER BY created_at ASC', [id]);
  res.json(rows);
});

router.patch('/:id', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Demande invalide.' });
  const current = await get('SELECT id,status FROM requests WHERE id=? AND user_id=?', [id, req.user.id]);
  if (!current) return res.status(404).json({ error: 'Demande introuvable.' });
  if (current.status !== 'pending') return res.status(409).json({ error: 'Une demande ne peut être modifiée que lorsqu’elle est en attente.' });
  const v = validateRequest(req.body);
  if (v.error) { await logSecurity('validation_error','warning',req,req.user?.id || null); return res.status(400).json(v); }
  if (!(await isPublishedService(v.service))) return res.status(400).json({ error: 'Ce service n’est pas disponible.' });
  const changed = await transaction(async tx => {
    const result = await tx.run(`UPDATE requests SET service=?,description=?,city=?,quarter=?,phone=?,preferred_date=?,preferred_time=?,updated_at=datetime('now')
      WHERE id=? AND user_id=? AND status='pending'`, [v.service,v.description,v.city,v.quarter,v.phone,v.preferredDate,v.preferredTime,id,req.user.id]);
    if (result.changes) await tx.run(`INSERT INTO security_logs (user_id,actor_user_id,target_user_id,event_type,status,ip,user_agent,metadata_json)
      VALUES (?,?,?,'request_client_updated','success',?,?,?)`,[req.user.id,req.user.id,req.user.id,req.ip,String(req.get('user-agent')||'').slice(0,500),JSON.stringify({requestId:id})]);
    return result.changes;
  });
  if (!changed) return res.status(409).json({ error: 'La demande a changé d’état. Rechargez-la avant de réessayer.' });
  res.json({ message: 'Demande mise à jour.' });
});

router.get('/:id/document', requireAuth, async (req, res) => {
  const id = Number(req.params.id), type = req.query.type === 'invoice' ? 'invoice' : 'quote'; if (!Number.isInteger(id)) return res.status(400).json({ error: 'Document invalide.' });
  const row = await get(`SELECT r.id,r.service,r.description,r.city,r.quarter,r.phone,r.preferred_date AS preferredDate,r.preferred_time AS preferredTime,r.scheduled_date AS scheduledDate,r.scheduled_time AS scheduledTime,r.status,r.quote_amount AS quoteAmount,r.quote_currency AS quoteCurrency,r.quote_status AS quoteStatus,r.invoice_number AS invoiceNumber,r.invoice_amount AS invoiceAmount,r.invoice_issued_at AS invoiceIssuedAt,u.username,u.email FROM requests r JOIN users u ON u.id=r.user_id WHERE r.id=? AND r.user_id=?`, [id, req.user.id]);
  if (!row) return res.status(404).json({ error: 'Demande introuvable.' });
  if (type === 'quote' && !row.quoteAmount) return res.status(404).json({ error: 'Aucun devis disponible.' });
  if (type === 'invoice' && !row.invoiceNumber) return res.status(404).json({ error: 'Aucune facture disponible.' });
  res.json({ type, document: row });
});

router.patch('/:id/quote', requireAuth, async (req, res) => {
  const id = Number(req.params.id), decision = typeof req.body.decision === 'string' ? req.body.decision : '';
  if (!Number.isInteger(id) || !['accepted', 'declined'].includes(decision)) return res.status(400).json({ error: 'Décision de devis invalide.' });
  const row = await get('SELECT r.id,r.user_id,r.quote_amount,r.quote_status,u.email FROM requests r JOIN users u ON u.id=r.user_id WHERE r.id=? AND r.user_id=?', [id, req.user.id]);
  if (!row) return res.status(404).json({ error: 'Demande introuvable.' });
  if (row.quote_status !== 'sent') return res.status(400).json({ error: 'Ce devis n’est pas disponible pour réponse.' });
  const changed = await transaction(async tx=>{
    const updated=await tx.run("UPDATE requests SET quote_status=?,updated_at=datetime('now') WHERE id=? AND user_id=? AND quote_status='sent'",[decision,id,req.user.id]);
    if(updated.changes)await tx.run(`INSERT INTO security_logs (user_id,actor_user_id,target_user_id,event_type,status,ip,user_agent,metadata_json) VALUES (?,?,?,'request_quote_decision','success',?,?,?)`,[req.user.id,req.user.id,req.user.id,req.ip,String(req.get('user-agent')||'').slice(0,500),JSON.stringify({requestId:id,decision})]);
    return updated.changes;
  });
  if(!changed)return res.status(409).json({error:'Le devis a déjà été modifié.'});
  try{await run("INSERT INTO notifications (user_id,type,title,message) VALUES (?,'quote_decision','Réponse au devis enregistrée',?)", [req.user.id, `Votre réponse au devis de la demande #${String(id).padStart(5, '0')} a été enregistrée : ${decision === 'accepted' ? 'accepté' : 'refusé'}.`]);}catch(error){console.error('[QUOTE NOTIFICATION]',error.message);}
  sendNotification(row.email, 'Réponse au devis — NOUH-TECH SERVICE', `La réponse au devis #${id} est : ${decision}.`, `<p>Réponse au devis <strong>#${id}</strong> : ${decision}.</p>`).catch(err => console.error('[EMAIL QUOTE]', err.message));
  res.json({ message: 'Réponse au devis enregistrée.', quoteStatus: decision });
});

// Public endpoint: a visitor can submit a request without creating an account.
router.post('/', publicRequestLimiter, optionalAuth, async (req, res) => {
  const authenticatedUser = req.user || null;
  const v = validateRequest(req.body, { publicRequest: !authenticatedUser });
  if (v.error) { await logSecurity('validation_error','warning',req,req.user?.id || null); return res.status(400).json(v); }
  if (!(await isPublishedService(v.service))) return res.status(400).json({ error: 'Ce service n’est pas disponible.' });

  try {
    const year = new Date().getUTCFullYear();
    const created = await transaction(async tx => {
      let trackingCode;
      do { trackingCode = `NT-${year}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`; }
      while (await tx.get('SELECT id FROM requests WHERE tracking_code=?', [trackingCode]));
      const result = await tx.run(
        'INSERT INTO requests (user_id,service,description,city,quarter,phone,visitor_name,visitor_email,tracking_code,preferred_date,preferred_time) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        [authenticatedUser?.id || null, v.service, v.description, v.city, v.quarter, v.phone, authenticatedUser ? null : v.visitorName, authenticatedUser ? null : v.visitorEmail, trackingCode, v.preferredDate, v.preferredTime]
      );
      await tx.run('INSERT INTO request_events (request_id,status,actor_user_id) VALUES (?,\'pending\',?)', [result.lastID, authenticatedUser?.id || null]);
      await tx.run(`INSERT INTO security_logs (user_id,actor_user_id,target_user_id,event_type,status,ip,user_agent,metadata_json) VALUES (?,?,?,'request_created','success',?,?,?)`,[authenticatedUser?.id||null,authenticatedUser?.id||null,authenticatedUser?.id||null,req.ip,String(req.get('user-agent')||'').slice(0,500),JSON.stringify({requestId:result.lastID,visitor:!authenticatedUser})]);
      return { id:result.lastID, trackingCode };
    });
    const trackingCode=created.trackingCode;
    if (authenticatedUser) {
      try { await run("INSERT INTO notifications (user_id,type,title,message) VALUES (?, 'request_created','Demande reçue',?)", [authenticatedUser.id, `Votre demande ${trackingCode} a bien été enregistrée. Nous vous contacterons pour la suite.`]); } catch(error) { console.error('[REQUEST NOTIFICATION]',error.message); }
      const user = await get('SELECT email FROM users WHERE id=?', [authenticatedUser.id]);
      if (user?.email) sendNotification(user.email, 'Demande reçue — NOUH-TECH SERVICE', `Votre demande ${trackingCode} a été enregistrée.`, `<p>Votre demande <strong>${trackingCode}</strong> a été enregistrée.</p>`).catch(err => console.error('[EMAIL REQUEST]', err.message));
    } else if (v.visitorEmail) {
      sendNotification(v.visitorEmail, 'Demande reçue — NOUH-TECH SERVICE', `Votre demande ${trackingCode} a été enregistrée.`, `<p>Votre demande <strong>${trackingCode}</strong> a été enregistrée.</p>`).catch(err => console.error('[EMAIL PUBLIC REQUEST]', err.message));
    }

    const row = await get('SELECT id,service,status,tracking_code AS trackingCode,phone,city,quarter,visitor_name AS visitorName,visitor_email AS visitorEmail,created_at AS createdAt FROM requests WHERE id=?', [created.id]);
    res.status(201).json({ message: 'Demande enregistrée.', request: row });
  } catch (err) {
    console.error('[REQUEST CREATE]', err);
    res.status(500).json({ error: 'Impossible d’enregistrer la demande.' });
  }
});

module.exports = router;
