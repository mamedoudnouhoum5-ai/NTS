'use strict';
const nodemailer = require('nodemailer');

// L'e-mail est facultatif : sans SMTP configuré, aucune notification n'est envoyée.
function configured() { return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS); }
function transporter() {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
  });
}
async function sendNotification(to, subject, text, html) {
  if (!configured()) return;
  await transporter().sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to, subject, text, html });
}
module.exports = { sendNotification, configured };
