import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import {
  INITIAL_SCHEMA_VERSION,
  SCHEMA_DDL_STATEMENTS,
  TABLE_COLUMNS,
  seedInitialPropertyData
} from './schema.js';
import { loadSnapshotFromIDB, saveSnapshotToIDB } from './idb.js';
import { generateUUID } from './uuid.js';

let SQL = null;
let db = null;
let backupTimer = null;

function ensureSchemaAndSeed() {
  for (const ddl of SCHEMA_DDL_STATEMENTS) {
    db.run(ddl);
  }

  // Safe migrations for existing IndexedDB snapshots
 /*
  const staysCols = queryRows('PRAGMA table_info(stays)');
  if (!staysCols.some((c) => c.name === 'prorata_divisor_mode')) {
    db.run("ALTER TABLE stays ADD COLUMN prorata_divisor_mode TEXT DEFAULT 'STANDARD_30'");
  }

  const unitsCols = queryRows('PRAGMA table_info(units)');
  if (!unitsCols.some((c) => c.name === 'sort_order')) {
    db.run('ALTER TABLE units ADD COLUMN sort_order INTEGER DEFAULT 100');
  }
 */
 const staysCols = queryRows('PRAGMA table_info(stays)');
  if (!staysCols.some((c) => c.name === 'prorata_divisor_mode')) {
    db.run("ALTER TABLE stays ADD COLUMN prorata_divisor_mode TEXT DEFAULT 'STANDARD_30'");
  }
  if (!staysCols.some((c) => c.name === 'grace_until_date')) {
    db.run('ALTER TABLE stays ADD COLUMN grace_until_date TEXT');
  }
  if (!staysCols.some((c) => c.name === 'grace_notes')) {
    db.run("ALTER TABLE stays ADD COLUMN grace_notes TEXT DEFAULT ''");
  }

  const bedsCols = queryRows('PRAGMA table_info(beds)');
  if (!bedsCols.some((c) => c.name === 'status')) {
    db.run("ALTER TABLE beds ADD COLUMN status TEXT NOT NULL DEFAULT 'FREE'");
  }

  const unitsCols = queryRows('PRAGMA table_info(units)');
  if (!unitsCols.some((c) => c.name === 'sort_order')) {
    db.run('ALTER TABLE units ADD COLUMN sort_order INTEGER DEFAULT 100');
  }
  seedInitialPropertyData(db);
}

function queryRows(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

function querySingle(sql, params = []) {
  const rows = queryRows(sql, params);
  return rows[0] || null;
}

function getMeta(key, fallback = null) {
  const row = querySingle('SELECT value FROM _sync_meta WHERE key = ?', [key]);
  return row ? row.value : fallback;
}

function setMeta(key, value) {
  db.run('INSERT OR REPLACE INTO _sync_meta (key, value) VALUES (?, ?)', [key, String(value)]);
}

function scheduleBackup() {
  if (backupTimer) {
    clearTimeout(backupTimer);
  }
  backupTimer = setTimeout(async () => {
    backupTimer = null;
    if (!db) return;
    try {
      const data = db.export();
      await saveSnapshotToIDB(data);
      self.postMessage({
        type: 'BACKUP_SAVED',
        savedAt: new Date().toISOString(),
        byteLength: data.byteLength
      });
    } catch (err) {
      self.postMessage({
        type: 'BACKUP_ERROR',
        error: err.message || 'IndexedDB backup failed'
      });
    }
  }, 300);
}

async function flushBackupNow() {
  if (backupTimer) {
    clearTimeout(backupTimer);
    backupTimer = null;
  }
  if (!db) return;
  const data = db.export();
  await saveSnapshotToIDB(data);
  self.postMessage({
    type: 'BACKUP_SAVED',
    savedAt: new Date().toISOString(),
    byteLength: data.byteLength
  });
}

function notifyDbChanged(source = 'local') {
  const pendingRow = querySingle(
    "SELECT COUNT(*) AS cnt FROM _sync_outbox WHERE status = 'PENDING'"
  );
  const seq = Number(getMeta('last_synced_seq', '0'));
  self.postMessage({
    type: 'DB_CHANGED',
    source,
    pendingOutboxCount: pendingRow ? Number(pendingRow.cnt) : 0,
    lastSyncedSeq: seq
  });
}

function upsertRowFromPayload(tableName, row) {
  const cols = TABLE_COLUMNS[tableName];
  if (!cols) {
    throw new Error(`Unknown table: ${tableName}`);
  }
  const placeholders = cols.map(() => '?').join(', ');
  const updates = cols
    .filter((c) => c !== 'id')
    .map((c) => `${c} = excluded.${c}`)
    .join(', ');

  const values = cols.map((c) => (row[c] === undefined ? null : row[c]));

  db.run(
    `INSERT INTO ${tableName} (${cols.join(', ')})
     VALUES (${placeholders})
     ON CONFLICT(id) DO UPDATE SET ${updates}`,
    values
  );
}

function executeDmlMutation(mutation, role) {
  const { table, action, record, id, patch } = mutation;
  const cols = TABLE_COLUMNS[table];
  if (!cols) {
    throw new Error(`Invalid table name: ${table}`);
  }

  const now = new Date().toISOString();

  if (action === 'INSERT') {
    const rowId = record.id || generateUUID();
    const fullRecord = {
      ...record,
      id: rowId,
      created_at: record.created_at || now,
      updated_at: now,
      deleted_at: record.deleted_at ?? null
    };
    upsertRowFromPayload(table, fullRecord);
    const saved = querySingle(`SELECT * FROM ${table} WHERE id = ?`, [rowId]);
    queueOutboxOp('DML', table, rowId, 'INSERT', saved, now);
    return saved;
  }

  if (action === 'UPDATE') {
    const targetId = id || record?.id;
    if (!targetId) throw new Error(`Missing id for UPDATE on ${table}`);
    const existing = querySingle(`SELECT * FROM ${table} WHERE id = ?`, [targetId]);
    if (!existing) throw new Error(`Record ${targetId} not found in ${table}`);

    const merged = {
      ...existing,
      ...(patch || record),
      id: targetId,
      updated_at: now
    };
    upsertRowFromPayload(table, merged);
    const saved = querySingle(`SELECT * FROM ${table} WHERE id = ?`, [targetId]);
    queueOutboxOp('DML', table, targetId, 'UPDATE', saved, now);
    return saved;
  }

  if (action === 'SOFT_DELETE') {
    if (role !== 'ADMIN') {
      throw new Error(`RBAC Denied: Staff cannot delete records from ${table}`);
    }
    const targetId = id || record?.id;
    if (!targetId) throw new Error(`Missing id for SOFT_DELETE on ${table}`);
    const existing = querySingle(`SELECT * FROM ${table} WHERE id = ?`, [targetId]);
    if (!existing) throw new Error(`Record ${targetId} not found in ${table}`);

    const merged = {
      ...existing,
      deleted_at: now,
      updated_at: now
    };
    upsertRowFromPayload(table, merged);
    const saved = querySingle(`SELECT * FROM ${table} WHERE id = ?`, [targetId]);
    queueOutboxOp('DML', table, targetId, 'SOFT_DELETE', saved, now);
    return saved;
  }

  throw new Error(`Unsupported DML action: ${action}`);
}

function queueOutboxOp(opType, tableName, recordId, action, payloadObj, createdAt) {
  const clientOpId = generateUUID();
  const schemaVer = Number(getMeta('schema_version', String(INITIAL_SCHEMA_VERSION)));
  db.run(
    `INSERT INTO _sync_outbox (
      client_op_id, op_type, table_name, record_id, action, payload_json, schema_version, created_at, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')`,
    [
      clientOpId,
      opType,
      tableName,
      recordId,
      action,
      JSON.stringify(payloadObj),
      schemaVer,
      createdAt
    ]
  );
}

function applyBatchMutations(mutations, role) {
  const results = [];
  db.run('BEGIN TRANSACTION');
  try {
    for (const m of mutations) {
      results.push(executeDmlMutation(m, role));
    }
    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }
  scheduleBackup();
  notifyDbChanged('local');
  return results;
}

function executeDdlMigration({ sqlStatement, description, role }) {
  if (role !== 'ADMIN') {
    throw new Error('RBAC Denied: Only Super Admin can execute schema changes.');
  }
  const trimmed = String(sqlStatement || '').trim();
  if (!/^(CREATE\s+TABLE|ALTER\s+TABLE|CREATE\s+INDEX)\s+/i.test(trimmed)) {
    throw new Error('DDL must start with CREATE TABLE, ALTER TABLE, or CREATE INDEX.');
  }
  const currentVersion = Number(getMeta('schema_version', String(INITIAL_SCHEMA_VERSION)));
  const nextVersion = currentVersion + 1;
  const now = new Date().toISOString();

  db.run('BEGIN TRANSACTION');
  try {
    db.run(trimmed);
    setMeta('schema_version', String(nextVersion));
    const clientOpId = generateUUID();
    db.run(
      `INSERT INTO _sync_outbox (
        client_op_id, op_type, table_name, record_id, action, payload_json, schema_version, created_at, status
      ) VALUES (?, 'DDL', NULL, NULL, 'ALTER', ?, ?, ?, 'PENDING')`,
      [
        clientOpId,
        JSON.stringify({
          schema_version: nextVersion,
          sql_statement: trimmed,
          description: description || `Schema v${nextVersion}`
        }),
        nextVersion,
        now
      ]
    );
    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }

  scheduleBackup();
  notifyDbChanged('local');
  return { schemaVersion: nextVersion };
}

function applyRemoteOps(ops) {
  if (!Array.isArray(ops) || ops.length === 0) {
    return { applied: 0, lastSyncedSeq: Number(getMeta('last_synced_seq', '0')) };
  }

  let applied = 0;
  let maxSeq = Number(getMeta('last_synced_seq', '0'));

  db.run('BEGIN TRANSACTION');
  try {
    for (const op of ops) {
      const payload =
        typeof op.payload_json === 'string' ? JSON.parse(op.payload_json) : op.payload_json;

      if (op.op_type === 'DDL') {
        const currentVer = Number(getMeta('schema_version', String(INITIAL_SCHEMA_VERSION)));
        const targetVer = Number(payload.schema_version || op.schema_version || currentVer);
        if (targetVer > currentVer && payload.sql_statement) {
          db.run(payload.sql_statement);
          setMeta('schema_version', String(targetVer));
          applied += 1;
        }
      } else if (op.op_type === 'DML' && TABLE_COLUMNS[op.table_name]) {
        const existing = querySingle(
          `SELECT updated_at FROM ${op.table_name} WHERE id = ?`,
          [payload.id]
        );

        if (!existing || String(payload.updated_at) >= String(existing.updated_at)) {
          upsertRowFromPayload(op.table_name, payload);
          applied += 1;
        }
      }

      if (Number(op.seq) > maxSeq) {
        maxSeq = Number(op.seq);
      }
    }

    setMeta('last_synced_seq', String(maxSeq));
    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }

  if (applied > 0) {
    scheduleBackup();
  }
  notifyDbChanged('remote');
  return { applied, lastSyncedSeq: maxSeq };
}

function markOutboxResults(results) {
  if (!Array.isArray(results) || results.length === 0) return;

  db.run('BEGIN TRANSACTION');
  try {
    for (const res of results) {
      if (res.status === 'SYNCED') {
        db.run(
          `UPDATE _sync_outbox SET status = 'SYNCED', error_message = NULL WHERE client_op_id = ?`,
          [res.client_op_id]
        );
        if (res.seq) {
          const curSeq = Number(getMeta('last_synced_seq', '0'));
          if (Number(res.seq) > curSeq) {
            setMeta('last_synced_seq', String(res.seq));
          }
        }
      } else if (res.status === 'REJECTED') {
        db.run(
          `UPDATE _sync_outbox SET status = 'REJECTED', error_message = ? WHERE client_op_id = ?`,
          [res.error || 'Rejected by server RBAC', res.client_op_id]
        );
      }
    }
    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }

  scheduleBackup();
  notifyDbChanged('ack');
}

async function initializeWorker() {
  const initFn = typeof initSqlJs === 'function' ? initSqlJs : initSqlJs.default;
  SQL = await initFn({
    locateFile: () => wasmUrl
  });

  const savedBytes = await loadSnapshotFromIDB();
  if (savedBytes && savedBytes.byteLength > 0) {
    try {
      db = new SQL.Database(new Uint8Array(savedBytes));
      ensureSchemaAndSeed();
    } catch {
      db = new SQL.Database();
      ensureSchemaAndSeed();
      await flushBackupNow();
    }
  } else {
    db = new SQL.Database();
    ensureSchemaAndSeed();
    await flushBackupNow();
  }

  const pendingRow = querySingle(
    "SELECT COUNT(*) AS cnt FROM _sync_outbox WHERE status = 'PENDING'"
  );
  return {
    ready: true,
    restoredFromIDB: Boolean(savedBytes),
    lastSyncedSeq: Number(getMeta('last_synced_seq', '0')),
    schemaVersion: Number(getMeta('schema_version', String(INITIAL_SCHEMA_VERSION))),
    pendingOutboxCount: pendingRow ? Number(pendingRow.cnt) : 0
  };
}

async function restoreFromBuffer(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const candidate = new SQL.Database(bytes);
  const check = candidate.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='units'");
  if (!check?.[0]?.values?.length) {
    candidate.close();
    throw new Error('Invalid backup file: missing PG Manager schema tables.');
  }
  if (db) {
    db.close();
  }
  db = candidate;
  ensureSchemaAndSeed();
  await flushBackupNow();
  notifyDbChanged('restore');
  return {
    lastSyncedSeq: Number(getMeta('last_synced_seq', '0')),
    schemaVersion: Number(getMeta('schema_version', String(INITIAL_SCHEMA_VERSION)))
  };
}

self.onmessage = async (event) => {
  const { requestId, action, payload } = event.data || {};
  try {
    let result;
    switch (action) {
      case 'INIT':
        result = await initializeWorker();
        break;
      case 'QUERY':
        result = queryRows(payload.sql, payload.params || []);
        break;
      case 'QUERY_ONE':
        result = querySingle(payload.sql, payload.params || []);
        break;
      case 'MUTATE':
        result = applyBatchMutations(payload.mutations, payload.role);
        break;
      case 'DDL':
        result = executeDdlMigration(payload);
        break;
      case 'GET_PENDING_OUTBOX':
        result = queryRows(
          "SELECT * FROM _sync_outbox WHERE status = 'PENDING' ORDER BY id ASC LIMIT 100"
        );
        break;
      case 'GET_REJECTED_OUTBOX':
        result = queryRows(
          "SELECT * FROM _sync_outbox WHERE status = 'REJECTED' ORDER BY id DESC LIMIT 20"
        );
        break;
      case 'DISMISS_REJECTED':
        db.run("DELETE FROM _sync_outbox WHERE status = 'REJECTED'");
        scheduleBackup();
        result = true;
        break;
      case 'MARK_OUTBOX':
        markOutboxResults(payload.results);
        result = true;
        break;
      case 'APPLY_REMOTE_OPS':
        result = applyRemoteOps(payload.ops);
        break;
      case 'GET_SYNC_STATE':
        result = {
          lastSyncedSeq: Number(getMeta('last_synced_seq', '0')),
          schemaVersion: Number(getMeta('schema_version', String(INITIAL_SCHEMA_VERSION))),
          pendingCount: Number(
            querySingle("SELECT COUNT(*) AS cnt FROM _sync_outbox WHERE status = 'PENDING'")?.cnt || 0
          )
        };
        break;
      case 'EXPORT_DB':
        await flushBackupNow();
        result = db.export().buffer;
        self.postMessage({ requestId, ok: true, result }, [result]);
        return;
      case 'IMPORT_DB':
        result = await restoreFromBuffer(payload.buffer);
        break;
      case 'RESET_LOCAL_DB':
        if (db) db.close();
        db = new SQL.Database();
        ensureSchemaAndSeed();
        await flushBackupNow();
        notifyDbChanged('reset');
        result = true;
        break;
      default:
        throw new Error(`Unknown worker action: ${action}`);
    }

    self.postMessage({ requestId, ok: true, result });
  } catch (err) {
    self.postMessage({
      requestId,
      ok: false,
      error: err.message || 'SQLite Worker error'
    });
  }
};