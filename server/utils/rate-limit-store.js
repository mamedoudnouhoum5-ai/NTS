'use strict';

const { sb, unwrap } = require('../db');

// Stockage du rate limiting dans Supabase (fonction SQL atomique rate_limit_hit).
class SupabaseRateLimitStore {
  constructor(windowMs, prefix) { this.windowMs = windowMs; this.prefix = prefix; }
  init() { return Promise.resolve(); }
  async increment(key) {
    const rows = unwrap(await sb().rpc('rate_limit_hit', { p_key: `${this.prefix}:${key}`, p_window_ms: this.windowMs }));
    const row = Array.isArray(rows) ? rows[0] : rows;
    return { totalHits: Number(row?.hits || 1), resetTime: new Date(row?.resets_at || Date.now() + this.windowMs) };
  }
  async decrement() { /* non utilisé : compteur laissé tel quel */ }
  async resetKey(key) { await sb().from('rate_limit_counters').delete().eq('key', `${this.prefix}:${key}`); }
}

// Sans variable SUPABASE (tests), repli sur un compteur en mémoire.
class MemoryRateLimitStore {
  constructor(windowMs, prefix) { this.windowMs = windowMs; this.prefix = prefix; this.map = new Map(); }
  init() { return Promise.resolve(); }
  async increment(key) {
    const k = `${this.prefix}:${key}`, now = Date.now();
    let e = this.map.get(k);
    if (!e || e.reset <= now) e = { hits: 0, reset: now + this.windowMs };
    e.hits += 1; this.map.set(k, e);
    return { totalHits: e.hits, resetTime: new Date(e.reset) };
  }
  async decrement() {}
  async resetKey(key) { this.map.delete(`${this.prefix}:${key}`); }
}

function createRateLimitStore(windowMs, prefix) {
  const useSupabase = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NODE_ENV !== 'test';
  return useSupabase ? new SupabaseRateLimitStore(windowMs, prefix) : new MemoryRateLimitStore(windowMs, prefix);
}

module.exports = { createRateLimitStore };
