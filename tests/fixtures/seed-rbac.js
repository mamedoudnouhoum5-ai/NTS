'use strict';

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { ready, run, get } = require('../../server/db');

const PEPPER = process.env.SESSION_PEPPER;
function sessionHash(token) {
  return crypto.createHmac('sha256', PEPPER).update(token).digest('hex');
}
async function createSession(userId, role, tokenVersion = 0) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  await run('INSERT INTO sessions (id_hash,user_id,token_version,expires_at,created_at,last_seen_at,ip,user_agent) VALUES (?,?,?,?,?,?,?,?)', [sessionHash(token), userId, tokenVersion, now + 3600000, now, now, '127.0.0.1', 'rbac-integration']);
  return token;
}
(async () => {
  await ready;
  const passwordHash = await bcrypt.hash('Integration-Pass-123!', 4);
  const users = {};
  for (const [username, role] of [['owner-test', 'owner'], ['admin-test', 'admin'], ['client-test', 'client'], ['client-two', 'client']]) {
    const result = await run('INSERT INTO users (username,email,password_hash,role,is_active,is_suspended,token_version) VALUES (?,?,?,?,1,0,0)', [username, `${username}@example.test`, passwordHash, role]);
    users[role === 'client' && users.client ? 'client2' : role] = result.lastID;
  }
  const request = await run("INSERT INTO requests (user_id,service,description,city,quarter,phone,tracking_code,status) VALUES (?,?,?,?,?,?,?,'pending')", [users.client, 'Support informatique', 'Demande de test RBAC', 'Bamako', 'ACI', '+22370000000', 'NT-TEST-RBAC']);
  const sessions = {};
  for (const role of ['owner', 'admin', 'client']) sessions[role] = await createSession(users[role], role);
  console.log(JSON.stringify({ users, requestId: request.lastID, sessions }));
})().catch(error => { console.error(error); process.exit(1); });
