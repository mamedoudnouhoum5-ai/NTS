'use strict';

require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const BUCKET = 'gallery';
let client = null;

function sb() {
  if (client) return client;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont obligatoires (voir .env.example).');
  client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

// Lève une erreur si Supabase répond par une erreur, sinon renvoie les données.
function unwrap(result) {
  if (result.error) {
    const err = new Error(result.error.message || 'Erreur base de données.');
    err.code = result.error.code;
    throw err;
  }
  return result.data;
}

function publicUrl(storagePath) {
  return `${String(process.env.SUPABASE_URL).replace(/\/$/, '')}/storage/v1/object/public/${BUCKET}/${storagePath}`;
}

function supabaseOrigin() {
  try { return new URL(process.env.SUPABASE_URL).origin; } catch { return null; }
}

module.exports = { sb, unwrap, publicUrl, supabaseOrigin, BUCKET };
