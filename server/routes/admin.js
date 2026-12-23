'use strict';

const express = require('express');
const crypto = require('crypto');
const multer = require('multer');
const { requireOwner } = require('../middleware/auth');
const { sb, unwrap, publicUrl, BUCKET } = require('../db');
const { STATUSES, clean } = require('../utils/validation');
const { detectMedia, MAX_BYTES } = require('../utils/media');
const { sendNotification } = require('../services/email');

const router = express.Router();
router.use(requireOwner);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, fieldSize: 2048, files: 1, fields: 2, parts: 3, fieldNestingDepth: 0, fieldArrayIndexLimit: 0 } });
const serviceUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, fieldSize: 2048, files: 1, fields: 5, parts: 7, fieldNestingDepth: 0, fieldArrayIndexLimit: 0 } });
const uploadOne = (req, res, next) => upload.single('file')(req, res, err => {
  if (!err) return next();
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Fichier trop lourd (50 Mo maximum).' });
  return res.status(400).json({ error: 'Envoi du fichier impossible.' });
});
const uploadServiceImage = (req, res, next) => serviceUpload.single('file')(req, res, err => {
  if (!err) return next();
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Photo trop lourde (5 Mo maximum).' });
  return res.status(400).json({ error: 'Envoi de la photo impossible.' });
});

const REQUEST_COLUMNS = `id,service,description,city,quarter,address_details,phone,visitor_name,visitor_email,preferred_date,preferred_time,status,admin_note,scheduled_date,scheduled_time,
 quote_amount,quote_currency,quote_status,invoice_number,invoice_amount,invoice_issued_at,tracking_code,created_at,updated_at,clients(client_code)`;
function requestView(r) {
  return {
    id: r.id, service: r.service, description: r.description, city: r.city, quarter: r.quarter, addressDetails: r.address_details, phone: r.phone,
    visitorName: r.visitor_name, visitorEmail: r.visitor_email, preferredDate: r.preferred_date, preferredTime: r.preferred_time,
    status: r.status, adminNote: r.admin_note, scheduledDate: r.scheduled_date, scheduledTime: r.scheduled_time,
    quoteAmount: r.quote_amount, quoteCurrency: r.quote_currency, quoteStatus: r.quote_status,
    invoiceNumber: r.invoice_number, invoiceAmount: r.invoice_amount, invoiceIssuedAt: r.invoice_issued_at,
    trackingCode: r.tracking_code, clientCode: r.clients?.client_code || null, createdAt: r.created_at, updatedAt: r.updated_at,
    requesterName: r.visitor_name || 'Visiteur', requesterEmail: r.visitor_email
  };
}

/* ---------- Demandes ---------- */
router.get('/requests', async (_req, res) => {
  const rows = unwrap(await sb().from('requests').select(REQUEST_COLUMNS).order('created_at', { ascending: false }).limit(1000));
  res.json(rows.map(requestView));
});

router.get('/search', async (req, res) => {
  const q = clean(req.query.q, 80).replace(/[%,()*\\]/g, ' ').trim();
  res.set('Cache-Control', 'no-store');
  if (q.length < 2) return res.json({ requests: [] });
  const rows = unwrap(await sb().from('requests').select('id,service,city,status,tracking_code,created_at')
    .or(`service.ilike.%${q}%,city.ilike.%${q}%,tracking_code.ilike.%${q}%,visitor_name.ilike.%${q}%`).order('created_at', { ascending: false }).limit(8));
  res.json({ requests: rows.map(r => ({ id: r.id, service: r.service, city: r.city, status: r.status, trackingCode: r.tracking_code, createdAt: r.created_at })) });
});

router.patch('/requests/:id', async (req, res) => {
  const id = Number(req.params.id), status = typeof req.body.status === 'string' ? req.body.status : '';
  const note = typeof req.body.adminNote === 'string' ? req.body.adminNote.trim().slice(0, 2000) : null;
  const scheduledDate = typeof req.body.scheduledDate === 'string' && req.body.scheduledDate ? req.body.scheduledDate.trim() : null;
  const scheduledTime = typeof req.body.scheduledTime === 'string' && req.body.scheduledTime ? req.body.scheduledTime.trim() : null;
  if (scheduledDate && !/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate)) return res.status(400).json({ error: 'Date de rendez-vous invalide.' });
  if (scheduledTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(scheduledTime)) return res.status(400).json({ error: 'Heure de rendez-vous invalide.' });
  if (scheduledDate && scheduledDate < new Date().toISOString().slice(0, 10)) return res.status(400).json({ error: 'Le rendez-vous ne peut pas être dans le passé.' });
  const quoteAmount = req.body.quoteAmount === '' || req.body.quoteAmount == null ? null : Number(req.body.quoteAmount);
  const quoteStatus = typeof req.body.quoteStatus === 'string' ? req.body.quoteStatus : 'none';
  const invoiceAmount = req.body.invoiceAmount === '' || req.body.invoiceAmount == null ? null : Number(req.body.invoiceAmount);
  if (!Number.isInteger(id) || !STATUSES.has(status)) return res.status(400).json({ error: 'Statut invalide.' });
  const badAmount = v => v !== null && (!Number.isInteger(v) || v < 0 || v > 100000000);
  if (badAmount(quoteAmount) || badAmount(invoiceAmount)) return res.status(400).json({ error: 'Montant invalide.' });
  if (!['none', 'draft', 'sent', 'accepted', 'declined'].includes(quoteStatus)) return res.status(400).json({ error: 'Statut du devis invalide.' });

  const current = unwrap(await sb().from('requests').select('*').eq('id', id).maybeSingle());
  if (!current) return res.status(404).json({ error: 'Demande introuvable.' });
  let invoiceNumber = current.invoice_number, issuedAt = current.invoice_issued_at;
  if (invoiceAmount !== null && !invoiceNumber) { invoiceNumber = `FAC-${new Date().getFullYear()}-${String(id).padStart(5, '0')}`; issuedAt = new Date().toISOString(); }

  unwrap(await sb().from('requests').update({
    status, admin_note: note, scheduled_date: scheduledDate, scheduled_time: scheduledTime,
    quote_amount: quoteAmount, quote_status: quoteStatus, invoice_number: invoiceNumber, invoice_amount: invoiceAmount, invoice_issued_at: issuedAt
  }).eq('id', id));
  unwrap(await sb().from('request_events').insert({ request_id: id, status, admin_note: note, actor_owner_id: req.owner.id }));

  const destination = current.visitor_email;
  if (destination && (current.status !== status || quoteStatus === 'sent' || invoiceNumber)) {
    let message = `Votre demande ${current.tracking_code} est maintenant : ${statusLabel(status)}.`;
    if (scheduledDate) message += ` Rendez-vous : ${scheduledDate}${scheduledTime ? ` à ${scheduledTime}` : ''}.`;
    sendNotification(destination, 'Mise à jour de votre demande — NOUH-TECH SERVICE', message, `<p>${escapeHtml(message)}</p>`).catch(err => console.error('[EMAIL ADMIN]', err.message));
  }
  res.json({ message: 'Demande mise à jour.', invoiceNumber });
});

router.get('/clients', async (_req, res) => {
  const rows = unwrap(await sb().from('clients').select('client_code,created_at,requests(visitor_name,phone,city,quarter,created_at)').order('created_at', { ascending: false }).limit(500));
  res.json(rows.map(c => {
    const reqs = [...(c.requests || [])].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    const last = reqs[0] || {};
    return { clientCode: c.client_code, name: last.visitor_name || '—', phone: last.phone || null, city: last.city || null, quarter: last.quarter || null, requestCount: reqs.length, createdAt: c.created_at };
  }));
});

router.get('/logs', async (_req, res) => {
  const rows = unwrap(await sb().from('security_logs').select('id,event_type,status,ip,created_at,owners(username)').order('created_at', { ascending: false }).limit(300));
  res.json(rows.map(l => ({ id: l.id, type: l.event_type, status: l.status, ip: l.ip, date: l.created_at, user: l.owners?.username || 'Système' })));
});

const count = async (build) => { const r = await build; if (r.error) throw new Error(r.error.message); return r.count || 0; };
router.get('/stats', async (_req, res) => {
  const [clients, open, completed, alerts, pendingComments, invoices] = await Promise.all([
    count(sb().from('clients').select('id', { count: 'exact', head: true })),
    count(sb().from('requests').select('id', { count: 'exact', head: true }).not('status', 'in', '(completed,cancelled)')),
    count(sb().from('requests').select('id', { count: 'exact', head: true }).eq('status', 'completed')),
    count(sb().from('security_logs').select('id', { count: 'exact', head: true }).eq('status', 'failure')),
    count(sb().from('comments').select('id', { count: 'exact', head: true }).eq('status', 'pending')),
    sb().from('requests').select('invoice_amount').not('invoice_amount', 'is', null)
  ]);
  const revenue = unwrap(invoices).reduce((s, r) => s + Number(r.invoice_amount || 0), 0);
  res.json({ clients, openRequests: open, completed, alerts, pendingComments, revenueXof: revenue });
});

router.get('/stats/timeline', async (req, res) => {
  const spans = { '7d': 7, '30d': 30, '90d': 90, '12m': 365 };
  const period = spans[req.query.period] ? req.query.period : '30d';
  const since = new Date(Date.now() - spans[period] * 86400000).toISOString();
  const rows = unwrap(await sb().from('requests').select('status,created_at').gte('created_at', since).limit(5000));
  const byBucket = new Map(), statuses = new Map();
  for (const r of rows) {
    const bucket = period === '12m' ? r.created_at.slice(0, 7) : r.created_at.slice(0, 10);
    byBucket.set(bucket, (byBucket.get(bucket) || 0) + 1);
    statuses.set(r.status, (statuses.get(r.status) || 0) + 1);
  }
  res.set('Cache-Control', 'no-store');
  res.json({
    period, updatedAt: new Date().toISOString(),
    activity: [...byBucket].sort().map(([bucket, requests]) => ({ bucket, requests })),
    statuses: [...statuses].sort().map(([status, total]) => ({ status, total }))
  });
});

router.get('/requests.csv', async (_req, res) => {
  const rows = unwrap(await sb().from('requests').select(REQUEST_COLUMNS).order('created_at', { ascending: false }).limit(5000)).map(requestView);
  const headers = ['reference', 'identifiant_client', 'client', 'email', 'service', 'telephone', 'ville', 'quartier', 'precisions_domicile', 'statut', 'devis_xof', 'statut_devis', 'facture', 'facture_xof', 'cree_le'];
  const esc = v => { const s = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
  const lines = [headers.join(';'), ...rows.map(r => [r.trackingCode, r.clientCode, r.requesterName, r.requesterEmail, r.service, r.phone, r.city, r.quarter, r.addressDetails, r.status, r.quoteAmount, r.quoteStatus, r.invoiceNumber, r.invoiceAmount, r.createdAt].map(esc).join(';'))];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="nouh-tech-demandes.csv"');
  res.send('\ufeff' + lines.join('\n'));
});

/* ---------- Galerie ---------- */
const galleryView = r => ({ id: r.id, kind: r.kind, title: r.title, description: r.description, url: publicUrl(r.storage_path), mimeType: r.mime_type, sizeBytes: r.size_bytes, position: r.position, published: r.published, createdAt: r.created_at });

router.get('/gallery', async (_req, res) => {
  const rows = unwrap(await sb().from('gallery_items').select('*').order('kind').order('position').order('created_at', { ascending: false }).limit(500));
  res.json(rows.map(galleryView));
});

async function storeFile(file, kind) {
  const media = detectMedia(file?.buffer);
  if (!media) { const e = new Error('Format non accepté. Utilisez JPG, PNG, WebP, MP4 ou WebM.'); e.status = 415; throw e; }
  if (kind && media.kind !== kind) { const e = new Error('Le type du fichier ne correspond pas à l’élément existant.'); e.status = 415; throw e; }
  const storagePath = `${media.kind}s/${crypto.randomUUID()}.${media.ext}`;
  const up = await sb().storage.from(BUCKET).upload(storagePath, file.buffer, { contentType: media.mime, upsert: false });
  if (up.error) throw new Error(up.error.message);
  return { media, storagePath, size: file.buffer.length };
}

router.post('/gallery', uploadOne, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu.' });
  const title = clean(req.body.title, 120), description = clean(req.body.description, 500) || null;
  if (title.length < 2) return res.status(400).json({ error: 'Le titre est obligatoire.' });
  let stored;
  try { stored = await storeFile(req.file); } catch (e) { return res.status(e.status || 500).json({ error: e.status ? e.message : 'Envoi impossible.' }); }
  const inserted = await sb().from('gallery_items').insert({
    kind: stored.media.kind, title, description, storage_path: stored.storagePath, mime_type: stored.media.mime, size_bytes: stored.size
  }).select('*').single();
  if (inserted.error) { await sb().storage.from(BUCKET).remove([stored.storagePath]); throw new Error(inserted.error.message); }
  res.status(201).json(galleryView(inserted.data));
});

router.patch('/gallery/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Élément invalide.' });
  const patch = {};
  if (typeof req.body.title === 'string') { patch.title = clean(req.body.title, 120); if (patch.title.length < 2) return res.status(400).json({ error: 'Titre invalide.' }); }
  if (typeof req.body.description === 'string') patch.description = clean(req.body.description, 500) || null;
  if (req.body.position !== undefined) { const p = Number(req.body.position); if (!Number.isInteger(p) || p < 0 || p > 100000) return res.status(400).json({ error: 'Position invalide.' }); patch.position = p; }
  if (typeof req.body.published === 'boolean') patch.published = req.body.published;
  if (!Object.keys(patch).length) return res.status(400).json({ error: 'Rien à modifier.' });
  const row = unwrap(await sb().from('gallery_items').update(patch).eq('id', id).select('*').maybeSingle());
  if (!row) return res.status(404).json({ error: 'Élément introuvable.' });
  res.json(galleryView(row));
});

// Remplacer le fichier d'un élément existant (même type : photo→photo, vidéo→vidéo).
router.post('/gallery/:id/replace', uploadOne, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || !req.file) return res.status(400).json({ error: 'Requête invalide.' });
  const current = unwrap(await sb().from('gallery_items').select('*').eq('id', id).maybeSingle());
  if (!current) return res.status(404).json({ error: 'Élément introuvable.' });
  let stored;
  try { stored = await storeFile(req.file, current.kind); } catch (e) { return res.status(e.status || 500).json({ error: e.status ? e.message : 'Envoi impossible.' }); }
  const updated = await sb().from('gallery_items').update({ storage_path: stored.storagePath, mime_type: stored.media.mime, size_bytes: stored.size }).eq('id', id).select('*').single();
  if (updated.error) { await sb().storage.from(BUCKET).remove([stored.storagePath]); throw new Error(updated.error.message); }
  await sb().storage.from(BUCKET).remove([current.storage_path]);
  res.json(galleryView(updated.data));
});

router.delete('/gallery/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Élément invalide.' });
  const row = unwrap(await sb().from('gallery_items').select('storage_path').eq('id', id).maybeSingle());
  if (!row) return res.status(404).json({ error: 'Élément introuvable.' });
  unwrap(await sb().from('gallery_items').delete().eq('id', id));
  await sb().storage.from(BUCKET).remove([row.storage_path]);
  res.json({ message: 'Élément supprimé.' });
});

/* ---------- Catalogue des services ---------- */
const SERVICE_CATEGORIES = new Set(['tv', 'informatique', 'documents', 'autre']);
const SERVICE_CATEGORY_LABELS = { tv: 'TV & paraboles', informatique: 'Informatique & réseau', documents: 'Documents & formation', autre: 'Autres services' };
const serviceView = row => ({
  id: row.id, slug: row.slug, category: row.category, categoryLabel: SERVICE_CATEGORY_LABELS[row.category] || SERVICE_CATEGORY_LABELS.autre,
  title: row.title, description: row.description, comment: row.comment || '', imageUrl: row.image_path ? `/media/gallery/${row.image_path}` : row.image_url,
  position: row.position, active: row.active, imagePath: row.image_path || null
});
const serviceSlug = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 90) || 'service';

router.get('/services', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  const rows = unwrap(await sb().from('service_catalog').select('*').order('position').order('id').limit(500));
  res.json(rows.map(serviceView));
});

router.get('/services/stats', async (_req, res) => {
  const [services, events] = await Promise.all([
    sb().from('service_catalog').select('id,slug,category,title,position,active').order('position').order('id').limit(500),
    sb().from('service_view_events').select('service_id,viewed_at').order('viewed_at', { ascending: false }).limit(10000)
  ]);
  const serviceRows = unwrap(services);
  const eventRows = unwrap(events);
  const totals = new Map();
  eventRows.forEach((event) => totals.set(Number(event.service_id), (totals.get(Number(event.service_id)) || 0) + 1));
  const stats = serviceRows.map((service) => ({
    id: service.id, slug: service.slug, category: service.category,
    categoryLabel: SERVICE_CATEGORY_LABELS[service.category] || SERVICE_CATEGORY_LABELS.autre,
    title: service.title, active: service.active, position: service.position,
    views: totals.get(Number(service.id)) || 0
  })).sort((a, b) => b.views - a.views || a.position - b.position || a.id - b.id);
  res.set('Cache-Control', 'no-store');
  res.json({ updatedAt: new Date().toISOString(), totalViews: eventRows.length, services: stats });
});

function readServiceFields(body, partial = false) {
  const patch = {};
  if (!partial || body.title !== undefined) {
    patch.title = clean(body.title, 120);
    if (patch.title.length < 2) return { error: 'Le nom du service doit contenir au moins 2 caractères.' };
  }
  if (!partial || body.category !== undefined) {
    patch.category = clean(body.category, 30);
    if (!SERVICE_CATEGORIES.has(patch.category)) return { error: 'Catégorie invalide.' };
  }
  if (!partial || body.description !== undefined) {
    patch.description = clean(body.description, 1200);
    if (patch.description.length < 5) return { error: 'La description doit contenir au moins 5 caractères.' };
  }
  if (!partial || body.comment !== undefined) patch.comment = clean(body.comment, 1200);
  if (!partial || body.position !== undefined) {
    const position = body.position === undefined || body.position === '' ? 0 : Number(body.position);
    if (!Number.isInteger(position) || position < 0 || position > 100000) return { error: 'Ordre d’affichage invalide.' };
    patch.position = position;
  }
  if (body.active !== undefined) {
    if (body.active !== true && body.active !== false && body.active !== 'true' && body.active !== 'false') return { error: 'État de publication invalide.' };
    patch.active = body.active === true || body.active === 'true';
  }
  return { patch };
}

async function storeServiceImage(file) {
  const media = detectMedia(file?.buffer);
  if (!media || media.kind !== 'photo') { const e = new Error('Format photo non accepté. Utilisez JPG, PNG ou WebP.'); e.status = 415; throw e; }
  if (file.buffer.length > 5 * 1024 * 1024) { const e = new Error('Photo trop lourde (5 Mo maximum).'); e.status = 413; throw e; }
  const storagePath = `services/${crypto.randomUUID()}.${media.ext}`;
  const result = await sb().storage.from(BUCKET).upload(storagePath, file.buffer, { contentType: media.mime, upsert: false });
  if (result.error) throw new Error(result.error.message);
  return storagePath;
}

router.post('/services', uploadServiceImage, async (req, res) => {
  const parsed = readServiceFields(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  let imagePath = null;
  if (req.file) {
    try { imagePath = await storeServiceImage(req.file); }
    catch (error) { return res.status(error.status || 500).json({ error: error.status ? error.message : 'Envoi de la photo impossible.' }); }
  }
  const slug = serviceSlug(parsed.patch.title);
  const inserted = await sb().from('service_catalog').insert({ ...parsed.patch, slug, image_path: imagePath }).select('*').single();
  if (inserted.error) {
    if (imagePath) await sb().storage.from(BUCKET).remove([imagePath]);
    if (inserted.error.code === '23505') return res.status(409).json({ error: 'Un service avec ce nom existe déjà.' });
    throw new Error(inserted.error.message);
  }
  res.status(201).json(serviceView(inserted.data));
});

router.patch('/services/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Service invalide.' });
  const parsed = readServiceFields(req.body, true);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  if (!Object.keys(parsed.patch).length) return res.status(400).json({ error: 'Rien à modifier.' });
  if (parsed.patch.title) parsed.patch.slug = serviceSlug(parsed.patch.title);
  const updated = await sb().from('service_catalog').update(parsed.patch).eq('id', id).select('*').maybeSingle();
  if (updated.error?.code === '23505') return res.status(409).json({ error: 'Un service avec ce nom existe déjà.' });
  const row = unwrap(updated);
  if (!row) return res.status(404).json({ error: 'Service introuvable.' });
  res.json(serviceView(row));
});

router.post('/services/:id/image', uploadServiceImage, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || !req.file) return res.status(400).json({ error: 'Service ou photo invalide.' });
  const current = unwrap(await sb().from('service_catalog').select('*').eq('id', id).maybeSingle());
  if (!current) return res.status(404).json({ error: 'Service introuvable.' });
  let imagePath;
  try { imagePath = await storeServiceImage(req.file); }
  catch (error) { return res.status(error.status || 500).json({ error: error.status ? error.message : 'Envoi de la photo impossible.' }); }
  const updated = await sb().from('service_catalog').update({ image_path: imagePath }).eq('id', id).select('*').single();
  if (updated.error) { await sb().storage.from(BUCKET).remove([imagePath]); throw new Error(updated.error.message); }
  if (current.image_path) await sb().storage.from(BUCKET).remove([current.image_path]);
  res.json(serviceView(updated.data));
});

router.delete('/services/:id/image', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Service invalide.' });
  const current = unwrap(await sb().from('service_catalog').select('id,image_path').eq('id', id).maybeSingle());
  if (!current) return res.status(404).json({ error: 'Service introuvable.' });
  if (!current.image_path) return res.status(409).json({ error: 'Ce service utilise déjà son image par défaut.' });
  unwrap(await sb().from('service_catalog').update({ image_path: null }).eq('id', id));
  await sb().storage.from(BUCKET).remove([current.image_path]);
  const updated = unwrap(await sb().from('service_catalog').select('*').eq('id', id).single());
  res.json(serviceView(updated));
});

router.delete('/services/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Service invalide.' });
  const current = unwrap(await sb().from('service_catalog').select('id,image_path').eq('id', id).maybeSingle());
  if (!current) return res.status(404).json({ error: 'Service introuvable.' });
  unwrap(await sb().from('service_catalog').delete().eq('id', id));
  if (current.image_path) await sb().storage.from(BUCKET).remove([current.image_path]);
  res.json({ message: 'Service supprimé. Les demandes déjà enregistrées conservent le libellé choisi.' });
});

/* ---------- Commentaires ---------- */
router.get('/comments', async (req, res) => {
  const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : null;
  let query = sb().from('comments').select('*').order('created_at', { ascending: false }).limit(300);
  if (status) query = query.eq('status', status);
  res.json(unwrap(await query).map(c => ({ id: c.id, authorName: c.author_name, message: c.message, rating: c.rating, status: c.status, createdAt: c.created_at, moderatedAt: c.moderated_at })));
});

router.patch('/comments/:id', async (req, res) => {
  const id = Number(req.params.id), status = req.body.status;
  if (!Number.isInteger(id) || !['pending', 'approved', 'rejected'].includes(status)) return res.status(400).json({ error: 'Requête invalide.' });
  const row = unwrap(await sb().from('comments').update({ status, moderated_at: new Date().toISOString() }).eq('id', id).select('id').maybeSingle());
  if (!row) return res.status(404).json({ error: 'Commentaire introuvable.' });
  res.json({ message: 'Commentaire mis à jour.' });
});

router.delete('/comments/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Requête invalide.' });
  unwrap(await sb().from('comments').delete().eq('id', id));
  res.json({ message: 'Commentaire supprimé.' });
});

function statusLabel(s) { return { pending: 'En attente', review: 'En étude', scheduled: 'Planifiée', in_progress: 'En cours', completed: 'Terminée', cancelled: 'Annulée' }[s] || s; }
function escapeHtml(v) { return String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c])); }
module.exports = router;
