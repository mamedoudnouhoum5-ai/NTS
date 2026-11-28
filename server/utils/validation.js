'use strict';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USER_RE = /^[A-Za-zÀ-ÖØ-öø-ÿ0-9._-]{3,40}$/;
const PHONE_RE = /^[+0-9][0-9 .()\-]{7,19}$/;
const STATUSES = new Set(['pending', 'review', 'scheduled', 'in_progress', 'completed', 'cancelled']);
const SERVICES = new Set([
  'Option Canal+', 'Option New World', 'Option Bercy et autres', 'Réalignement & pointage', 'Déménagement', 'Reprogrammation du décodeur',
  'Assistance informatique', 'Saisie & Documents', 'Word – Excel – PowerPoint', 'Formations bureautiques', 'Installation de logiciels & Windows', 'Support & Réseau', 'Accompagnement numérique'
]);
const clean = (v, max = 500) => typeof v === 'string' ? v.trim().replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, max) : '';

function validateRegistration(body) {
  const username = clean(body.username, 40), email = clean(body.email, 160).toLowerCase(), password = typeof body.password === 'string' ? body.password : '';
  if (!USER_RE.test(username) || !EMAIL_RE.test(email) || password.length < 12 || password.length > 128 || Buffer.byteLength(password,'utf8') > 72) return { error: 'Nom d’utilisateur, email ou mot de passe invalide.' };
  return { username, email, password };
}

function validateProfile(body) {
  const phone = clean(body.phone, 20), city = clean(body.city, 100), quarter = clean(body.quarter, 120);
  if (!PHONE_RE.test(phone) || city.length < 2 || quarter.length < 2) return { error: 'Téléphone, ville/village et quartier sont obligatoires.' };
  return { phone, city, quarter };
}

function validateRequest(body, { publicRequest = false } = {}) {
  const service = clean(body.service, 120), description = clean(body.description, 2000), city = clean(body.city, 100), quarter = clean(body.quarter, 120), phone = clean(body.phone, 20);
  const preferredDate = clean(body.preferredDate, 10), preferredTime = clean(body.preferredTime, 20);
  const visitorName = clean(body.visitorName, 120), visitorEmail = clean(body.visitorEmail, 160).toLowerCase();
  if (service.length < 2 || description.length < 5 || city.length < 2 || quarter.length < 2 || !PHONE_RE.test(phone)) return { error: 'Informations de demande invalides.' };
  if (preferredDate && !/^\d{4}-\d{2}-\d{2}$/.test(preferredDate)) return { error: 'Date souhaitée invalide.' };
  if (preferredDate && preferredDate < new Date().toISOString().slice(0, 10)) return { error: 'La date souhaitée ne peut pas être passée.' };
  if (preferredTime && !['Matin', 'Après-midi', 'Soir'].includes(preferredTime)) return { error: 'Créneau souhaité invalide.' };
  if (publicRequest && visitorName.length < 2) return { error: 'Votre nom est obligatoire pour une demande sans compte.' };
  if (visitorEmail && !EMAIL_RE.test(visitorEmail)) return { error: 'Adresse e-mail invalide.' };
  return { service, description, city, quarter, phone, preferredDate: preferredDate || null, preferredTime: preferredTime || null, visitorName: visitorName || null, visitorEmail: visitorEmail || null };
}

module.exports = { clean, validateRegistration, validateProfile, validateRequest, STATUSES, SERVICES };
