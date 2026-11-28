'use strict';
const nodemailer = require('nodemailer');

function configured() { return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS); }
function transporter() {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
  });
}
async function sendMail(to, subject, text, html) {
  if (!configured()) {
    if (process.env.NODE_ENV !== 'production' && process.env.DEV_OTP_LOG === 'true') console.log(`[DEV EMAIL] ${to} | ${subject}\n${text}`);
    return;
  }
  await transporter().sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to, subject, text, html });
}
async function sendOtp(to, code) {
  return sendMail(to, 'Votre code de sécurité — NOUH-TECH SERVICE', `Votre code de sécurité est ${code}. Il expire dans 10 minutes. Ne le partagez avec personne.`, `<p>Votre code de sécurité est <strong>${code}</strong>.</p><p>Il expire dans 10 minutes. Ne le partagez avec personne.</p>`);
}
async function sendNotification(to, subject, text, html) { return sendMail(to, subject, text, html); }
async function sendReset(to, url) {
  return sendMail(to, 'Réinitialisation du mot de passe — NOUH-TECH SERVICE', `Utilisez ce lien pour réinitialiser votre mot de passe : ${url}\nCe lien expire dans 30 minutes.`, `<p><a href="${url}">Réinitialiser mon mot de passe</a></p><p>Ce lien expire dans 30 minutes.</p>`);
}
module.exports = { sendOtp, sendReset, sendNotification, configured };
