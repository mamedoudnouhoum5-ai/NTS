'use strict';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[+0-9][0-9 .()\-]{7,19}$/;
const STATUSES = new Set(['pending', 'review', 'scheduled', 'in_progress', 'completed', 'cancelled']);
const SERVICES = new Set([
  'Option Canal+', 'Option New World', 'Option Bercy et autres', 'Réalignement & pointage', 'Déménagement', 'Reprogrammation du décodeur',
  'Assistance informatique', 'Saisie & Documents', 'Word – Excel – PowerPoint', 'Formations bureautiques', 'Installation de logiciels & Windows', 'Support & Réseau', 'Accompagnement numérique'
]);
const clean = (v, max = 500) => typeof v === 'string' ? v.trim().replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, max) : '';

// Demande sans compte : le nom est obligatoire.
function validateRequest(body, activeServices = SERVICES, { checkActiveService = true } = {}) {
  const service = clean(body.service, 120), description = clean(body.description, 2000), city = clean(body.city, 100), quarter = clean(body.quarter, 120), phone = clean(body.phone, 20);
  const preferredDate = clean(body.preferredDate, 10), preferredTime = clean(body.preferredTime, 20);
  const addressDetails = clean(body.addressDetails, 300), visitorName = clean(body.visitorName, 120), visitorEmail = clean(body.visitorEmail, 160).toLowerCase();
  if ((checkActiveService && !activeServices.has(service)) || description.length < 5 || city.length < 2 || quarter.length < 2 || !PHONE_RE.test(phone)) return { error: 'Informations de demande invalides.' };
  if (preferredDate && !/^\d{4}-\d{2}-\d{2}$/.test(preferredDate)) return { error: 'Date souhaitée invalide.' };
  if (preferredDate && preferredDate < new Date().toISOString().slice(0, 10)) return { error: 'La date souhaitée ne peut pas être passée.' };
  if (preferredTime && !['Matin', 'Après-midi', 'Soir'].includes(preferredTime)) return { error: 'Créneau souhaité invalide.' };
  if (addressDetails.length < 5) return { error: 'Précisez votre domicile avec un repère connu (5 caractères minimum).' };
  if (visitorName.length < 2) return { error: 'Votre nom est obligatoire.' };
  if (visitorEmail && !EMAIL_RE.test(visitorEmail)) return { error: 'Adresse e-mail invalide.' };
  return { service, description, city, quarter, addressDetails, phone, preferredDate: preferredDate || null, preferredTime: preferredTime || null, visitorName, visitorEmail: visitorEmail || null };
}

function validateComment(body) {
  const authorName = clean(body.authorName, 80), message = clean(body.message, 1000);
  const rating = body.rating === undefined || body.rating === '' || body.rating === null ? null : Number(body.rating);
  if (authorName.length < 2 || message.length < 5) return { error: 'Nom (2 caractères min.) et message (5 caractères min.) obligatoires.' };
  if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) return { error: 'Note invalide.' };
  return { authorName, message, rating };
}

// Identifiant client : NTS-XXXX-XXXX-XXXX (sans caractères ambigus).
const CLIENT_CODE_RE = /^NTS-[A-Z0-9]{4}(-[A-Z0-9]{4}){2,}$/;
function normalizeClientCode(value) {
  const code = String(value || '').trim().toUpperCase().replace(/\s+/g, '');
  return CLIENT_CODE_RE.test(code) ? code : null;
}

module.exports = { clean, validateRequest, validateComment, normalizeClientCode, STATUSES, SERVICES, EMAIL_RE };
