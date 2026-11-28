'use strict';

const { get, run } = require('../db');

class SqliteRateLimitStore {
  constructor(windowMs, prefix) {
    this.windowMs = windowMs;
    this.prefix = prefix;
    this.ready = Promise.resolve();
  }

  init() {
    return this.ready;
  }

  async increment(key) {
    const fullKey = `${this.prefix}:${key}`;
    const now = Date.now();
    const resetAt = now + this.windowMs;
    await run(
      `INSERT INTO rate_limit_counters (key,total_hits,reset_at) VALUES (?,?,?)
       ON CONFLICT(key) DO UPDATE SET
         total_hits=CASE WHEN rate_limit_counters.reset_at<=? THEN 1 ELSE rate_limit_counters.total_hits+1 END,
         reset_at=CASE WHEN rate_limit_counters.reset_at<=? THEN ? ELSE rate_limit_counters.reset_at END`,
      [fullKey, 1, resetAt, now, now, resetAt]
    );
    const row = await get('SELECT total_hits,reset_at FROM rate_limit_counters WHERE key=?', [fullKey]);
    return { totalHits: Number(row?.total_hits || 0), resetTime: new Date(Number(row?.reset_at || resetAt)) };
  }

  async decrement(key) {
    const fullKey = `${this.prefix}:${key}`;
    await run('UPDATE rate_limit_counters SET total_hits=MAX(total_hits-1,0) WHERE key=?', [fullKey]);
  }

  async resetKey(key) {
    await run('DELETE FROM rate_limit_counters WHERE key=?', [`${this.prefix}:${key}`]);
  }
}

let redisClientPromise = null;
const activeStores = new Set();
function getRedisClient() {
  if (redisClientPromise) return redisClientPromise;
  const url = process.env.RATE_LIMIT_REDIS_URL;
  if (!url) return Promise.reject(new Error('RATE_LIMIT_REDIS_URL est requis pour le stockage Redis du rate limiting.'));
  let redis;
  try {
    redis = require('redis');
  } catch {
    return Promise.reject(new Error('Le paquet redis est requis lorsque RATE_LIMIT_STORE=redis. Exécutez npm install.'));
  }
  const client = redis.createClient({ url });
  client.on('error', err => console.error('[RATE LIMIT REDIS]', err.message));
  redisClientPromise = client.connect().then(() => client);
  return redisClientPromise;
}

class RedisRateLimitStore {
  constructor(windowMs, prefix) {
    this.windowMs = windowMs;
    this.prefix = prefix;
    this.ready = null;
  }

  init() {
    if (!this.ready) this.ready = getRedisClient();
    return this.ready;
  }

  async increment(key) {
    if (!this.ready) this.ready = getRedisClient();
    const client = await this.ready;
    const redisKey = `${this.prefix}:${key}`;
    const result = await client.eval(
      `local n=redis.call('INCR',KEYS[1]) if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]) end local ttl=redis.call('PTTL',KEYS[1]) return {n,ttl}`,
      { keys: [redisKey], arguments: [String(this.windowMs)] }
    );
    const totalHits = Number(result?.[0] || 0);
    const ttl = Math.max(Number(result?.[1] || this.windowMs), 0);
    return { totalHits, resetTime: new Date(Date.now() + ttl) };
  }

  async decrement(key) {
    if (!this.ready) this.ready = getRedisClient();
    const client = await this.ready;
    const redisKey = `${this.prefix}:${key}`;
    await client.eval(
      `local n=redis.call('DECR',KEYS[1]) if n<=0 then redis.call('DEL',KEYS[1]) end return n`,
      { keys: [redisKey], arguments: [] }
    );
  }

  async resetKey(key) {
    if (!this.ready) this.ready = getRedisClient();
    const client = await this.ready;
    await client.del(`${this.prefix}:${key}`);
  }
}

function createRateLimitStore(windowMs, prefix) {
  const backend = String(process.env.RATE_LIMIT_STORE || (process.env.NODE_ENV === 'production' ? 'redis' : 'sqlite')).toLowerCase();
  let store;
  if (backend === 'redis') store = new RedisRateLimitStore(windowMs, prefix);
  else if (backend === 'sqlite') store = new SqliteRateLimitStore(windowMs, prefix);
  else throw new Error('RATE_LIMIT_STORE doit être sqlite ou redis.');
  activeStores.add(store);
  return store;
}

async function initializeRateLimitStores() {
  await Promise.all([...activeStores].map(store => store.init?.()));
}

module.exports = { createRateLimitStore, initializeRateLimitStores };
