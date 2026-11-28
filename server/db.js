'use strict';

const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const sqlite3 = require('sqlite3').verbose();
const { randomToken } = require('./utils/tokens');
const { SERVICES } = require('./utils/validation');

const dbFile = path.resolve(process.env.DB_FILE || path.join(__dirname, '..', 'data', 'nouh-tech.sqlite'));
fs.mkdirSync(path.dirname(dbFile), { recursive: true });
const db = new sqlite3.Database(dbFile);

function run(sql, params = []) {
  return new Promise((resolve, reject) => db.run(sql, params, function (err) { if (err) reject(err); else resolve(this); }));
}
function get(sql, params = []) {
  return new Promise((resolve, reject) => db.get(sql, params, (err, row) => err ? reject(err) : resolve(row)));
}
function all(sql, params = []) {
  return new Promise((resolve, reject) => db.all(sql, params, (err, rows) => err ? reject(err) : resolve(rows)));
}

async function transaction(callback) {
  const connection = new sqlite3.Database(dbFile);
  const txRun = (sql, params = []) => new Promise((resolve, reject) => connection.run(sql, params, function (err) { if (err) reject(err); else resolve(this); }));
  const txGet = (sql, params = []) => new Promise((resolve, reject) => connection.get(sql, params, (err, row) => err ? reject(err) : resolve(row)));
  const txAll = (sql, params = []) => new Promise((resolve, reject) => connection.all(sql, params, (err, rows) => err ? reject(err) : resolve(rows)));
  const close = () => new Promise((resolve, reject) => connection.close(err => err ? reject(err) : resolve()));
  try {
    await txRun('PRAGMA foreign_keys = ON');
    await txRun('PRAGMA busy_timeout = 5000');
    await txRun('BEGIN IMMEDIATE');
    const result = await callback({ run: txRun, get: txGet, all: txAll });
    await txRun('COMMIT');
    await close();
    return result;
  } catch (error) {
    try { await txRun('ROLLBACK'); } catch {}
    try { await close(); } catch {}
    throw error;
  }
}
function tableColumns(table) {
  return new Promise((resolve, reject) => db.all(`PRAGMA table_info(${table})`, (err, rows) => err ? reject(err) : resolve(new Set(rows.map(r => r.name)))));
}
function tableInfo(table) {
  return new Promise((resolve, reject) => db.all(`PRAGMA table_info(${table})`, (err, rows) => err ? reject(err) : resolve(rows)));
}
function isBcryptHash(value) {
  return typeof value === 'string' && /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(value);
}

function isRecognizedLegacyHash(value) {
  if (typeof value !== 'string') return false;
  if (isBcryptHash(value)) return true;
  if (/^\$[156]\$/.test(value)) return true;
  if (/^\$1\$/.test(value)) return true;
  if (/^[A-Fa-f0-9]{32}$/.test(value)) return true;
  if (/^[A-Fa-f0-9]{40}$/.test(value)) return true;
  if (/^[A-Fa-f0-9]{64}$/.test(value)) return true;
  if (/^[A-Fa-f0-9]{128}$/.test(value)) return true;
  return false;
}

async function migrateLegacyUsers() {
  await run('BEGIN IMMEDIATE');
  try {
    let cols = await tableColumns('users');
    const additions = [
      ['password_hash', 'TEXT'], ['phone', 'TEXT'], ['city', 'TEXT'], ['quarter', 'TEXT'],
      ['token_version', 'INTEGER DEFAULT 0'],
      ['created_at', 'TEXT'], ['updated_at', 'TEXT'], ['totp_secret_enc', 'TEXT'],
      ['totp_confirmed_at', 'TEXT'], ['totp_last_step', 'INTEGER NOT NULL DEFAULT -1'], ['is_active', 'INTEGER NOT NULL DEFAULT 1'], ['mfa_failed_attempts', 'INTEGER NOT NULL DEFAULT 0'], ['mfa_locked_until', 'INTEGER'], ['is_suspended', 'INTEGER NOT NULL DEFAULT 0'],
      ['suspension_reason', 'TEXT'], ['suspended_at', 'TEXT'], ['suspended_by', 'INTEGER']
    ];
    for (const [name, def] of additions) {
      if (!cols.has(name)) await run(`ALTER TABLE users ADD COLUMN ${name} ${def}`);
    }
    cols = await tableColumns('users');

    const legacyOwners = cols.has('access_level')
      ? await all("SELECT id FROM users WHERE access_level='owner' ORDER BY id")
      : [];
    const verifiedOwnerIds = new Set(String(process.env.VERIFIED_OWNER_IDS || '')
      .split(',').map(value => value.trim()).filter(Boolean));
    const legacyOwnerIds = new Set(legacyOwners.map(row => String(row.id)));
    if ([...legacyOwnerIds].some(id => !verifiedOwnerIds.has(id))) {
      throw new Error('Migration RBAC interrompue : un ou plusieurs anciens comptes owner doivent être vérifiés puis déclarés dans VERIFIED_OWNER_IDS. Aucun propriétaire n’est promu automatiquement.');
    }
    if ([...verifiedOwnerIds].some(id => !legacyOwnerIds.has(id))) {
      throw new Error('Migration RBAC interrompue : VERIFIED_OWNER_IDS contient un identifiant qui ne correspond pas à un ancien access_level=owner.');
    }

    const selectAccess = cols.has('access_level') ? ', access_level' : '';
    const selectPassword = cols.has('password') ? ', password' : '';
    const rows = await all(`SELECT id,username,email,password_hash,role,phone,city,quarter,token_version,created_at,updated_at,totp_secret_enc,totp_confirmed_at,totp_last_step,is_active,mfa_failed_attempts,mfa_locked_until,is_suspended,suspension_reason,suspended_at,suspended_by${selectAccess}${selectPassword} FROM users`);
    for (const row of rows) {
      const currentHash = typeof row.password_hash === 'string' ? row.password_hash : '';
      if (!isBcryptHash(currentHash)) {
        const legacyValue = typeof row.password === 'string' ? row.password : '';
        const canMigratePlaintext = Boolean(legacyValue) && !isRecognizedLegacyHash(legacyValue);
        const passwordHash = canMigratePlaintext ? await bcrypt.hash(legacyValue, 12) : await bcrypt.hash(randomToken(32), 12);
        await run('UPDATE users SET password_hash=? WHERE id=?', [passwordHash, row.id]);
        if (!canMigratePlaintext) {
          await run("INSERT INTO security_logs (user_id,event_type,status,ip,user_agent) VALUES (?,'legacy_password_reset_required','warning','migration','database')", [row.id]);
        }
      }
    }
    if (cols.has('password')) await run('ALTER TABLE users DROP COLUMN password');

    const schema = await get("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'");
    const needsRoleRebuild = cols.has('access_level') || !/role IN\s*\('client','admin','owner'\)/i.test(schema?.sql || '');
    if (needsRoleRebuild) {
      const rowsAfterPassword = await all(`SELECT id,username,email,password_hash,role,phone,city,quarter,token_version,created_at,updated_at,totp_secret_enc,totp_confirmed_at,totp_last_step,is_active,mfa_failed_attempts,mfa_locked_until,is_suspended,suspension_reason,suspended_at,suspended_by${selectAccess} FROM users`);
      await run(`CREATE TABLE users_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'client' CHECK(role IN ('client','admin','owner')),
        phone TEXT, city TEXT, quarter TEXT,
        token_version INTEGER NOT NULL DEFAULT 0,
        totp_secret_enc TEXT, totp_confirmed_at TEXT, totp_last_step INTEGER NOT NULL DEFAULT -1, is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)), mfa_failed_attempts INTEGER NOT NULL DEFAULT 0, mfa_locked_until INTEGER,
        is_suspended INTEGER NOT NULL DEFAULT 0 CHECK(is_suspended IN (0,1)),
        suspension_reason TEXT, suspended_at TEXT, suspended_by INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`);
      for (const row of rowsAfterPassword) {
        const legacyLevel = row.access_level;
        const verifiedOwner = legacyLevel === 'owner' && verifiedOwnerIds.has(String(row.id));
        const role = verifiedOwner ? 'owner' : (row.role === 'admin' || legacyLevel === 'admin' ? 'admin' : 'client');
        await run(`INSERT INTO users_new (id,username,email,password_hash,role,phone,city,quarter,token_version,totp_secret_enc,totp_confirmed_at,totp_last_step,is_active,mfa_failed_attempts,mfa_locked_until,is_suspended,suspension_reason,suspended_at,suspended_by,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [row.id,row.username,row.email,row.password_hash,role,row.phone,row.city,row.quarter,row.token_version ?? 0,row.totp_secret_enc || null,row.totp_confirmed_at || null,row.totp_last_step ?? -1,row.is_active === 0 ? 0 : 1,row.mfa_failed_attempts ?? 0,row.mfa_locked_until || null,row.is_suspended ? 1 : 0,row.suspension_reason || null,row.suspended_at || null,row.suspended_by || null,row.created_at || new Date().toISOString(),row.updated_at || new Date().toISOString()]);
      }
      await run('DROP TABLE users');
      await run('ALTER TABLE users_new RENAME TO users');
    }

    const finalUserColumns = await tableColumns('users');
    if (finalUserColumns.has('two_factor_enabled')) await run('ALTER TABLE users DROP COLUMN two_factor_enabled');
    await run('UPDATE users SET token_version=0 WHERE token_version IS NULL');
    await run("UPDATE users SET created_at=datetime('now') WHERE created_at IS NULL");
    await run("UPDATE users SET updated_at=datetime('now') WHERE updated_at IS NULL");
    await run('CREATE INDEX IF NOT EXISTS idx_users_role ON users(role)');
    await run('CREATE INDEX IF NOT EXISTS idx_users_suspended ON users(is_suspended,role)');
  await run('CREATE INDEX IF NOT EXISTS idx_security_logs_created ON security_logs(created_at DESC)');
    await run('COMMIT');
  } catch (error) {
    try { await run('ROLLBACK'); } catch {}
    throw error;
  }
}

async function migrateInternalNotes() {
  const applied = await get('SELECT version FROM schema_migrations WHERE version=6');
  if (applied) return;
  await run('BEGIN IMMEDIATE');
  try {
    const requestColumns = await tableColumns('requests');
    if (requestColumns.has('admin_note')) {
      await run(`INSERT INTO request_internal_notes (request_id,author_user_id,note,created_at)
        SELECT id,NULL,substr(trim(admin_note),1,2000),COALESCE(updated_at,created_at)
        FROM requests WHERE admin_note IS NOT NULL AND trim(admin_note)!=''`);
      await run('ALTER TABLE requests DROP COLUMN admin_note');
    }
    const eventColumns = await tableColumns('request_events');
    if (eventColumns.has('admin_note')) {
      await run(`INSERT INTO request_internal_notes (request_id,author_user_id,note,created_at)
        SELECT request_id,actor_user_id,substr(trim(admin_note),1,2000),created_at
        FROM request_events WHERE admin_note IS NOT NULL AND trim(admin_note)!=''`);
      await run('ALTER TABLE request_events DROP COLUMN admin_note');
    }
    await run("INSERT OR IGNORE INTO schema_migrations (version,name) VALUES (6,'separate-internal-request-notes-from-client-history')");
    await run('COMMIT');
  } catch (error) {
    try { await run('ROLLBACK'); } catch {}
    throw error;
  }
}

async function migrateGuestRequests() {
  let cols = await tableColumns('requests');
  if (!cols.has('visitor_name')) await run('ALTER TABLE requests ADD COLUMN visitor_name TEXT');
  if (!cols.has('visitor_email')) await run('ALTER TABLE requests ADD COLUMN visitor_email TEXT');

  const info = await tableInfo('requests');
  const userIdColumn = info.find(col => col.name === 'user_id');
  const userForeignKey = (await all('PRAGMA foreign_key_list(requests)')).find(row => row.from === 'user_id');
  const needsRebuild = !userIdColumn || Number(userIdColumn.notnull) === 1 || !userForeignKey || String(userForeignKey.on_delete).toUpperCase() !== 'SET NULL';
  if (!needsRebuild) return;

  // Existing v3 databases made user_id mandatory. Rebuild that table once so
  // public visitors can create requests without inventing a fake client account.
  await run('BEGIN IMMEDIATE');
  try {
    await run(`CREATE TABLE requests_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER,service TEXT NOT NULL,description TEXT NOT NULL,city TEXT NOT NULL,quarter TEXT NOT NULL,phone TEXT NOT NULL,
      visitor_name TEXT,visitor_email TEXT,tracking_code TEXT UNIQUE,preferred_date TEXT,preferred_time TEXT,scheduled_date TEXT,scheduled_time TEXT,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','review','scheduled','in_progress','completed','cancelled')),
      admin_note TEXT,quote_amount INTEGER,quote_currency TEXT NOT NULL DEFAULT 'XOF',quote_status TEXT NOT NULL DEFAULT 'none' CHECK(quote_status IN ('none','draft','sent','accepted','declined')),
      invoice_number TEXT,invoice_amount INTEGER,invoice_issued_at TEXT,created_at TEXT NOT NULL DEFAULT (datetime('now')),updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      assigned_to INTEGER,assigned_by INTEGER,assigned_at TEXT,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
    )`);
    await run(`INSERT INTO requests_new (id,user_id,service,description,city,quarter,phone,visitor_name,visitor_email,tracking_code,preferred_date,preferred_time,scheduled_date,scheduled_time,status,admin_note,quote_amount,quote_currency,quote_status,invoice_number,invoice_amount,invoice_issued_at,created_at,updated_at,assigned_to,assigned_by,assigned_at)
      SELECT id,user_id,service,description,city,quarter,phone,visitor_name,visitor_email,tracking_code,preferred_date,preferred_time,scheduled_date,scheduled_time,status,admin_note,quote_amount,quote_currency,quote_status,invoice_number,invoice_amount,invoice_issued_at,created_at,updated_at,assigned_to,assigned_by,assigned_at FROM requests`);
    await run('DROP TABLE requests');
    await run('ALTER TABLE requests_new RENAME TO requests');
    await run('CREATE INDEX IF NOT EXISTS idx_requests_user ON requests(user_id,created_at DESC)');
    await run('CREATE INDEX IF NOT EXISTS idx_requests_status ON requests(status,created_at DESC)');
  await run('CREATE INDEX IF NOT EXISTS idx_requests_assigned ON requests(assigned_to,status,created_at DESC)');
    await run('COMMIT');
  } catch (error) {
    try { await run('ROLLBACK'); } catch {}
    throw error;
  }
}



async function initialize() {
  // Initialization/migrations run before the server accepts traffic. Foreign-key enforcement is restored before ready resolves.
  await run('PRAGMA foreign_keys = OFF');
  await run('PRAGMA journal_mode = WAL');
  await run('PRAGMA busy_timeout = 5000');
  await run(`CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT (datetime('now')))`);

  await run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE COLLATE NOCASE, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'client' CHECK(role IN ('client','admin','owner')), phone TEXT, city TEXT, quarter TEXT,
    token_version INTEGER NOT NULL DEFAULT 0, totp_secret_enc TEXT, totp_confirmed_at TEXT, totp_last_step INTEGER NOT NULL DEFAULT -1,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)), mfa_failed_attempts INTEGER NOT NULL DEFAULT 0, mfa_locked_until INTEGER, is_suspended INTEGER NOT NULL DEFAULT 0 CHECK(is_suspended IN (0,1)), suspension_reason TEXT, suspended_at TEXT, suspended_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  await run(`CREATE TABLE IF NOT EXISTS user_preferences (
    user_id INTEGER PRIMARY KEY,
    theme TEXT NOT NULL DEFAULT 'light' CHECK(theme IN ('light','aurora','dark')),
    accent_color TEXT NOT NULL DEFAULT '#176b4e',
    widget_layout TEXT NOT NULL DEFAULT '[]',
    intro_seen INTEGER NOT NULL DEFAULT 0 CHECK(intro_seen IN (0,1)),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  )`);
  await run('CREATE INDEX IF NOT EXISTS idx_user_preferences_updated ON user_preferences(updated_at)');

  await run(`CREATE TABLE IF NOT EXISTS sessions (
    id_hash TEXT PRIMARY KEY,user_id INTEGER NOT NULL,token_version INTEGER NOT NULL,expires_at INTEGER NOT NULL,created_at INTEGER NOT NULL,last_seen_at INTEGER NOT NULL,ip TEXT,user_agent TEXT,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  )`);
  await run(`CREATE TABLE IF NOT EXISTS two_factor_challenges (
    id TEXT PRIMARY KEY,user_id INTEGER NOT NULL,code_hash TEXT,challenge_type TEXT NOT NULL DEFAULT 'email',totp_secret_enc TEXT,recovery_codes_enc TEXT,expires_at INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,used INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  )`);
  const challengeColumns = await tableColumns('two_factor_challenges');
  for (const [name, def] of [['challenge_type', "TEXT NOT NULL DEFAULT 'email'"], ['totp_secret_enc', 'TEXT'], ['recovery_codes_enc', 'TEXT']]) {
    if (!challengeColumns.has(name)) await run(`ALTER TABLE two_factor_challenges ADD COLUMN ${name} ${def}`);
  }
  await run(`CREATE TABLE IF NOT EXISTS recovery_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, code_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), used_at TEXT,
    UNIQUE(user_id,code_hash), FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  )`);
  await run('CREATE INDEX IF NOT EXISTS idx_recovery_codes_user ON recovery_codes(user_id,used_at)');

  await run(`CREATE TABLE IF NOT EXISTS password_resets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL,token_hash TEXT NOT NULL UNIQUE,expires_at INTEGER NOT NULL,used INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  )`);
  await run(`CREATE TABLE IF NOT EXISTS requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER,service TEXT NOT NULL,description TEXT NOT NULL,city TEXT NOT NULL,quarter TEXT NOT NULL,phone TEXT NOT NULL,
    visitor_name TEXT,visitor_email TEXT,tracking_code TEXT UNIQUE,preferred_date TEXT,preferred_time TEXT,scheduled_date TEXT,scheduled_time TEXT,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','review','scheduled','in_progress','completed','cancelled')),
    admin_note TEXT,quote_amount INTEGER,quote_currency TEXT NOT NULL DEFAULT 'XOF',quote_status TEXT NOT NULL DEFAULT 'none' CHECK(quote_status IN ('none','draft','sent','accepted','declined')),
    invoice_number TEXT,invoice_amount INTEGER,invoice_issued_at TEXT,created_at TEXT NOT NULL DEFAULT (datetime('now')),updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
  )`);
  await run(`CREATE TABLE IF NOT EXISTS security_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER,actor_user_id INTEGER,target_user_id INTEGER,metadata_json TEXT,event_type TEXT NOT NULL,status TEXT NOT NULL,ip TEXT,user_agent TEXT,created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL, FOREIGN KEY(actor_user_id) REFERENCES users(id) ON DELETE SET NULL
  )`);
  const securityLogColumns = await tableColumns('security_logs');
  for (const [name, def] of [['actor_user_id', 'INTEGER'], ['target_user_id', 'INTEGER'], ['metadata_json', 'TEXT']]) {
    if (!securityLogColumns.has(name)) await run(`ALTER TABLE security_logs ADD COLUMN ${name} ${def}`);
  }

  await run(`CREATE TABLE IF NOT EXISTS request_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,request_id INTEGER NOT NULL,status TEXT NOT NULL,admin_note TEXT,actor_user_id INTEGER,created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(request_id) REFERENCES requests(id) ON DELETE CASCADE,FOREIGN KEY(actor_user_id) REFERENCES users(id) ON DELETE SET NULL
  )`);
  await run(`CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL,type TEXT NOT NULL,title TEXT NOT NULL,message TEXT NOT NULL,read_at TEXT,created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  )`);
  await run(`CREATE TABLE IF NOT EXISTS rate_limit_counters (
    key TEXT PRIMARY KEY,total_hits INTEGER NOT NULL,reset_at INTEGER NOT NULL
  )`);
  await run(`CREATE TABLE IF NOT EXISTS auth_failure_counters (
    key_hash TEXT PRIMARY KEY,scope TEXT NOT NULL CHECK(scope IN ('account','ip')),failures INTEGER NOT NULL,
    window_started_at INTEGER NOT NULL,locked_until INTEGER NOT NULL,updated_at INTEGER NOT NULL
  )`);
  await run('CREATE INDEX IF NOT EXISTS idx_auth_failure_updated ON auth_failure_counters(updated_at)');

  const requestColumnsForAssignment = await tableColumns('requests');
  for (const [name, def] of [['assigned_to', 'INTEGER'], ['assigned_by', 'INTEGER'], ['assigned_at', 'TEXT']]) {
    if (!requestColumnsForAssignment.has(name)) await run(`ALTER TABLE requests ADD COLUMN ${name} ${def}`);
  }
  await run(`CREATE TABLE IF NOT EXISTS request_internal_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, request_id INTEGER NOT NULL, author_user_id INTEGER,
    note TEXT NOT NULL CHECK(length(note) BETWEEN 1 AND 2000),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(request_id) REFERENCES requests(id) ON DELETE CASCADE,
    FOREIGN KEY(author_user_id) REFERENCES users(id) ON DELETE SET NULL
  )`);
  await run('CREATE INDEX IF NOT EXISTS idx_request_notes_request ON request_internal_notes(request_id,created_at DESC)');

  await run(`CREATE TABLE IF NOT EXISTS service_catalog (
    id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'other' CHECK(category IN ('tv','it','documents','network','other')), media_id INTEGER,
    description TEXT NOT NULL DEFAULT '', price_amount INTEGER, price_currency TEXT NOT NULL DEFAULT 'XOF',
    status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('draft','published','archived')),
    created_by INTEGER, approved_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY(approved_by) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY(media_id) REFERENCES media_assets(id) ON DELETE SET NULL
  )`);
  await run(`CREATE TABLE IF NOT EXISTS site_content (
    content_key TEXT PRIMARY KEY, content_value TEXT NOT NULL, content_type TEXT NOT NULL DEFAULT 'text',
    updated_by INTEGER, status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('draft','published','archived')), archived_at TEXT, updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(updated_by) REFERENCES users(id) ON DELETE SET NULL
  )`);
  const serviceColumns = await tableColumns('service_catalog');
  for (const [name, def] of [['category', "TEXT NOT NULL DEFAULT 'other'"], ['media_id', 'INTEGER'], ['updated_by', 'INTEGER'], ['archived_at', 'TEXT']]) {
    if (!serviceColumns.has(name)) await run(`ALTER TABLE service_catalog ADD COLUMN ${name} ${def}`);
  }
  const contentColumns = await tableColumns('site_content');
  for (const [name, def] of [['status', "TEXT NOT NULL DEFAULT 'published'"], ['archived_at', 'TEXT']]) {
    if (!contentColumns.has(name)) await run(`ALTER TABLE site_content ADD COLUMN ${name} ${def}`);
  }
  for (const name of SERVICES) {
    const slug = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
    const category = /canal|new world|bercy|parabole|pointage|déménagement|décodeur|réalignement/i.test(name) ? 'tv' : /document|word|excel|powerpoint|saisie|formation|cv/i.test(name) ? 'documents' : /réseau|support/i.test(name) ? 'network' : 'it';
    await run("INSERT OR IGNORE INTO service_catalog (slug,name,category,description,status) VALUES (?,?,?,?,'published')", [slug,name,category,'']);
    await run("UPDATE service_catalog SET category=? WHERE slug=? AND category='other'", [category,slug]);
  }

  await run(`CREATE TABLE IF NOT EXISTS media_assets (
    id INTEGER PRIMARY KEY AUTOINCREMENT, storage_key TEXT NOT NULL UNIQUE, mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL, sha256 TEXT NOT NULL, uploaded_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), archived_at TEXT,
    FOREIGN KEY(uploaded_by) REFERENCES users(id) ON DELETE SET NULL
  )`);

  await run('CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id,expires_at)');
  await run('CREATE INDEX IF NOT EXISTS idx_requests_user ON requests(user_id,created_at DESC)');
  await run('CREATE INDEX IF NOT EXISTS idx_requests_status ON requests(status,created_at DESC)');
  await run('CREATE INDEX IF NOT EXISTS idx_requests_assigned ON requests(assigned_to,status,created_at DESC)');
  await run('CREATE INDEX IF NOT EXISTS idx_security_logs_date ON security_logs(created_at DESC)');
  await run('CREATE INDEX IF NOT EXISTS idx_request_events_request ON request_events(request_id,created_at DESC)');
  await run('CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id,read_at,created_at DESC)');

  const requestCols = await tableColumns('requests');
  for (const [name, def] of [
    ['scheduled_date', 'TEXT'], ['scheduled_time', 'TEXT'], ['quote_amount', 'INTEGER'], ['quote_currency', "TEXT DEFAULT 'XOF'"],
    ['quote_status', "TEXT DEFAULT 'none'"], ['invoice_number', 'TEXT'], ['invoice_amount', 'INTEGER'], ['invoice_issued_at', 'TEXT'],
    ['visitor_name', 'TEXT'], ['visitor_email', 'TEXT'], ['tracking_code', 'TEXT']
  ]) if (!requestCols.has(name)) await run(`ALTER TABLE requests ADD COLUMN ${name} ${def}`);

  const { randomBytes } = require('crypto');
  const untracked = await all("SELECT id,created_at FROM requests WHERE tracking_code IS NULL OR tracking_code = ''");
  for (const row of untracked) {
    let code;
    do { code = `NT-${String(row.created_at || '').slice(0,4) || new Date().getUTCFullYear()}-${randomBytes(5).toString('hex').toUpperCase()}`; }
    while (await get('SELECT id FROM requests WHERE tracking_code=?', [code]));
    await run('UPDATE requests SET tracking_code=? WHERE id=?', [code, row.id]);
  }
  await run('CREATE UNIQUE INDEX IF NOT EXISTS idx_requests_tracking_code ON requests(tracking_code)');

  await migrateLegacyUsers();
  await migrateGuestRequests();
  await migrateInternalNotes();
  await run('PRAGMA foreign_keys = ON');
  const foreignKeyViolations = await all('PRAGMA foreign_key_check');
  if (foreignKeyViolations.length) {
    const details = foreignKeyViolations.slice(0, 10).map(row => `${row.table}:${row.rowid}->${row.parent}`).join(', ');
    throw new Error(`Violations de clés étrangères après migration SQLite : ${details}`);
  }
  for (const [version,name] of [
    [1,'single-role-rbac-and-owner-verification'],
    [2,'session-limits-totp-recovery-and-split-mfa-lockout'],
    [3,'request-workflow-assignment-and-internal-notes'],
    [4,'client-suspension-and-account-audit'],
    [5,'service-catalog-content-and-media-metadata'],
    [6,'separate-internal-request-notes-from-client-history'],
    [7,'admin-password-account-ip-limits-and-progressive-delay']
  ]) await run('INSERT OR IGNORE INTO schema_migrations (version,name) VALUES (?,?)', [version,name]);

  await run('DELETE FROM sessions WHERE expires_at <= ?', [Date.now()]);
  await run('DELETE FROM two_factor_challenges WHERE expires_at < ? OR used=1', [Date.now() - 24 * 60 * 60 * 1000]);
  await run('DELETE FROM password_resets WHERE expires_at < ? OR used=1', [Date.now() - 7 * 24 * 60 * 60 * 1000]);
  await run('DELETE FROM rate_limit_counters WHERE reset_at < ?', [Date.now()]);
}

const ready = initialize().catch(err => { console.error('[DB initialization]', err); throw err; });
module.exports = { db, run, get, all, transaction, ready };
