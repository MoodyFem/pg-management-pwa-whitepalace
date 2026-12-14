import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const defaultDbPath = path.resolve(process.cwd(), 'server', 'data', 'master.db');
const dbPath = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : defaultDbPath;

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS _oplog (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    client_op_id TEXT UNIQUE NOT NULL,
    device_id TEXT NOT NULL,
    role TEXT NOT NULL,
    op_type TEXT NOT NULL,
    table_name TEXT,
    record_id TEXT,
    action TEXT,
    payload_json TEXT NOT NULL,
    schema_version INTEGER DEFAULT 1,
    created_at TEXT NOT NULL,
    server_received_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_oplog_seq ON _oplog(seq);
  CREATE INDEX IF NOT EXISTS idx_oplog_table ON _oplog(table_name, record_id);

  CREATE TABLE IF NOT EXISTS server_config (
    config_key TEXT PRIMARY KEY,
    config_value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

const defaultConfigs = [
  ['admin_pin', process.env.ADMIN_PIN || '9999'],
  ['staff_pin', process.env.STAFF_PIN || '1234'],
  ['daily_rate_min', '300'],
  ['daily_rate_max', '500'],
  ['daily_rate_default', '400']
];

const insertConfigStmt = db.prepare(`
  INSERT OR IGNORE INTO server_config (config_key, config_value, updated_at)
  VALUES (?, ?, ?)
`);

const nowIso = new Date().toISOString();
for (const [k, v] of defaultConfigs) {
  insertConfigStmt.run(k, v, nowIso);
}

export function getServerConfig() {
  const rows = db.prepare('SELECT config_key, config_value FROM server_config').all();
  const map = {};
  for (const row of rows) {
    map[row.config_key] = row.config_value;
  }
  return {
    admin_pin: String(map.admin_pin || '9999'),
    staff_pin: String(map.staff_pin || '1234'),
    daily_rate_min: Number(map.daily_rate_min || 300),
    daily_rate_max: Number(map.daily_rate_max || 500),
    daily_rate_default: Number(map.daily_rate_default || 400)
  };
}

export function upsertServerConfig(key, value) {
  db.prepare(`
    INSERT INTO server_config (config_key, config_value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(config_key) DO UPDATE SET
      config_value = excluded.config_value,
      updated_at = excluded.updated_at
  `).run(key, String(value), new Date().toISOString());
}

export function getLatestSeq() {
  const row = db.prepare('SELECT COALESCE(MAX(seq), 0) AS max_seq FROM _oplog').get();
  return row ? row.max_seq : 0;
}

export function getOplogSince(sinceSeq) {
  return db.prepare(`
    SELECT seq, client_op_id, device_id, role, op_type, table_name, record_id,
           action, payload_json, schema_version, created_at, server_received_at
    FROM _oplog
    WHERE seq > ?
    ORDER BY seq ASC
  `).all(Number(sinceSeq) || 0);
}

export function appendOpLog(op) {
  const existing = db.prepare('SELECT * FROM _oplog WHERE client_op_id = ?').get(op.client_op_id);
  if (existing) {
    return { inserted: false, entry: existing };
  }

  const receivedAt = new Date().toISOString();
  const info = db.prepare(`
    INSERT INTO _oplog (
      client_op_id, device_id, role, op_type, table_name, record_id,
      action, payload_json, schema_version, created_at, server_received_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    op.client_op_id,
    op.device_id,
    op.role,
    op.op_type,
    op.table_name || null,
    op.record_id || null,
    op.action || null,
    op.payload_json,
    Number(op.schema_version || 1),
    op.created_at || receivedAt,
    receivedAt
  );

  const entry = db.prepare('SELECT * FROM _oplog WHERE seq = ?').get(info.lastInsertRowid);
  return { inserted: true, entry };
}