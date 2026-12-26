'use strict';

const express = require('express');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { sb, unwrap } = require('../db');
const { validateRequest, normalizeClientCode } = require('../utils/validation');
const { newClientCode, newTrackingCode } = require('../utils/codes');
const { hashToken, randomToken } = require('../utils/tokens');
const { sendNotification } = require('../services/email');
const { createRateLimitStore } = require('../utils/rate-limit-store');

const router = express.Router();
const DEVICE_COOKIE = 'ntsDevice';
const DEVICE_TTL_MS = 2 * 365 * 24 * 60 * 60 * 1000;
const windowMs = 15 * 60 * 1000;
const limiter = (prefix, limit, message) => rateLimit({
  windowMs, limit, standardHeaders: 'draft-7', legacyHeaders: false,
  store: createRateLimitStore(windowMs, prefix), message: { error: message }
});
const createLimiter = limiter('public-request', 10, 'Trop de demandes depuis cette adresse. Réessayez plus tard.');
const lookupLimiter = limiter('client-lookup', 20, 'Trop de recherches. Réessayez plus tard.');
const trackLimiter = limiter('request-track', 30, 'Trop de consultations. Réessayez plus tard.');
const SUBMISSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function deviceCookieOptions() {
  return { httpOnly: true, secure: process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === 'true', sameSite: 'lax', path: '/', maxAge: DEVICE_TTL_MS };
}

async function clientFromDevice(req) {
  const token = req.cookies[DEVICE_COOKIE];
  if (typeof token !== 'string' || token.length < 40 || token.length > 128) return null;
  const row = unwrap(await sb().from('client_devices').select('client_id,clients(id,client_code)').eq('token_hash', hashToken(token)).maybeSingle());
  return row?.clients || null;
}

// Informations visibles par le client : jamais le numéro complet ni l'adresse.
function publicView(r) {
  return {
    trackingCode: r.tracking_code, service: r.service, status: r.status,
    createdAt: r.created_at, updatedAt: r.updated_at,
    scheduledDate: r.scheduled_date, scheduledTime: r.scheduled_time,
    quoteStatus: r.quote_status, quoteAmount: r.quote_status === 'sent' || r.quote_status === 'accepted' ? r.quote_amount : null,
    quoteCurrency: r.quote_currency, invoiceNumber: r.invoice_number,
    phoneMasked: r.phone ? `•••• ${String(r.phone).replace(/\D/g, '').slice(-2)}` : null
  };
}
const LIST_COLUMNS = 'tracking_code,service,status,created_at,updated_at,scheduled_date,scheduled_time,quote_status,quote_amount,quote_currency,invoice_number,phone';

async function listForClient(clientId) {
  const rows = unwrap(await sb().from('requests').select(LIST_COLUMNS).eq('client_id', clientId).order('created_at', { ascending: false }).limit(200));
  return rows.map(publicView);
}

// Dépôt d'une demande, sans compte. Crée l'identifiant client au premier dépôt.
router.post('/', createLimiter, async (req, res) => {
  const v = validateRequest(req.body, new Set(), { checkActiveService: false });
  if (v.error) return res.status(400).json({ error: v.error });
  const submissionId = req.body.submissionId;
  if (submissionId !== undefined && (typeof submissionId !== 'string' || !SUBMISSION_ID_RE.test(submissionId))) {
    return res.status(400).json({ error: 'Identifiant de demande invalide.' });
  }
  const matchesPayload = (row) => row.service === v.service && row.description === v.description && row.city === v.city &&
    row.quarter === v.quarter && row.address_details === v.addressDetails && row.phone === v.phone &&
    row.visitor_name === v.visitorName && row.visitor_email === v.visitorEmail &&
    row.preferred_date === v.preferredDate && row.preferred_time === v.preferredTime;
  const replay = async () => {
    if (!submissionId) return null;
    const row = unwrap(await sb().from('requests').select('id,client_id,tracking_code,service,description,city,quarter,address_details,phone,visitor_name,visitor_email,preferred_date,preferred_time').eq('submission_id', submissionId).maybeSingle());
    if (!row) return null;
    if (!matchesPayload(row)) return res.status(409).json({ error: 'Cet identifiant de demande a déjà été utilisé.' });
    const client = unwrap(await sb().from('clients').select('client_code').eq('id', row.client_id).single());
    const deviceClient = await clientFromDevice(req);
    if (deviceClient?.id !== client.id) {
      const token = randomToken(32);
      unwrap(await sb().from('client_devices').insert({ token_hash: hashToken(token), client_id: client.id }));
      res.cookie(DEVICE_COOKIE, token, deviceCookieOptions());
    }
    return res.status(200).json({ message: 'Demande déjà enregistrée.', duplicate: true, trackingCode: row.tracking_code, clientCode: client.client_code, service: row.service });
  };
  const existing = await replay();
  if (existing) return existing;
  const services = unwrap(await sb().from('service_catalog').select('title').eq('active', true).limit(200));
  if (!services.some((service) => service.title === v.service)) return res.status(400).json({ error: 'Informations de demande invalides.' });

  let client = await clientFromDevice(req);
  let newDeviceToken = null;
  if (!client) {
    for (let i = 0; i < 5 && !client; i++) {
      const created = await sb().from('clients').insert({ client_code: newClientCode() }).select('id,client_code').single();
      if (!created.error) client = created.data;
      else if (created.error.code !== '23505') throw new Error(created.error.message);
    }
    if (!client) throw new Error('Impossible de générer un identifiant client.');
    newDeviceToken = randomToken(32);
    unwrap(await sb().from('client_devices').insert({ token_hash: hashToken(newDeviceToken), client_id: client.id }));
  }

  let request = null;
  for (let i = 0; i < 5 && !request; i++) {
    const inserted = await sb().from('requests').insert({
      client_id: client.id, tracking_code: newTrackingCode(), service: v.service, description: v.description,
      city: v.city, quarter: v.quarter, address_details: v.addressDetails, phone: v.phone, visitor_name: v.visitorName, visitor_email: v.visitorEmail,
      preferred_date: v.preferredDate, preferred_time: v.preferredTime, submission_id: submissionId || null
    }).select('id,tracking_code').single();
    if (!inserted.error) request = inserted.data;
    else if (inserted.error.code === '23505' && submissionId) {
      const duplicate = await replay();
      if (duplicate) return duplicate;
    } else if (inserted.error.code !== '23505') throw new Error(inserted.error.message);
  }
  if (!request) throw new Error('Impossible de générer une référence de demande.');

  if (newDeviceToken) res.cookie(DEVICE_COOKIE, newDeviceToken, deviceCookieOptions());
  if (v.visitorEmail) {
    const text = `Votre demande ${request.tracking_code} a été enregistrée. Votre identifiant client est ${client.client_code} : conservez-le pour retrouver vos demandes.`;
    sendNotification(v.visitorEmail, 'Demande reçue — NOUH-TECH SERVICE', text, `<p>${text}</p>`).catch(err => console.error('[EMAIL REQUEST]', err.message));
  }
  res.status(201).json({ message: 'Demande enregistrée.', trackingCode: request.tracking_code, clientCode: client.client_code, service: v.service });
});

// « Mes demandes » : liste directe pour l'appareil reconnu.
router.get('/mine', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const client = await clientFromDevice(req);
  if (!client) return res.json({ clientCode: null, requests: [] });
  res.json({ clientCode: client.client_code, requests: await listForClient(client.id) });
});

// Recherche par identifiant client, depuis n'importe quel appareil.
router.get('/client/:code', lookupLimiter, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const code = normalizeClientCode(req.params.code);
  const notFound = () => res.status(404).json({ error: 'Identifiant introuvable.' });
  if (!code) return notFound();
  const client = unwrap(await sb().from('clients').select('id,client_code').eq('client_code', code).maybeSingle());
  if (!client) return notFound();
  res.json({ clientCode: client.client_code, requests: await listForClient(client.id) });
});

// Suivi d'une seule demande par sa référence.
router.get('/track/:reference', trackLimiter, async (req, res) => {
  const reference = String(req.params.reference || '').trim().toUpperCase();
  if (!/^NTS-R-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(reference)) return res.status(404).json({ error: 'Référence introuvable.' });
  const row = unwrap(await sb().from('requests').select('status,updated_at').eq('tracking_code', reference).maybeSingle());
  if (!row) return res.status(404).json({ error: 'Référence introuvable.' });
  res.json({ status: row.status, updatedAt: row.updated_at });
});

module.exports = router;
