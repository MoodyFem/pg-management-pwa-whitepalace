let worker = null;
let requestCounter = 0;
const pendingRequests = new Map();
const changeListeners = new Set();
const backupListeners = new Set();
let initPromise = null;

function ensureWorker() {
  if (worker) return worker;

  worker = new Worker(new URL('./sqlite.worker.js', import.meta.url), {
    type: 'module'
  });

  worker.onmessage = (event) => {
    const msg = event.data || {};
    if (msg.type === 'DB_CHANGED') {
      for (const listener of changeListeners) {
        listener(msg);
      }
      return;
    }
    if (msg.type === 'BACKUP_SAVED' || msg.type === 'BACKUP_ERROR') {
      for (const listener of backupListeners) {
        listener(msg);
      }
      return;
    }

    const { requestId, ok, result, error } = msg;
    const deferred = pendingRequests.get(requestId);
    if (!deferred) return;
    pendingRequests.delete(requestId);
    if (ok) {
      deferred.resolve(result);
    } else {
      deferred.reject(new Error(error || 'Worker request failed'));
    }
  };

  worker.onerror = (err) => {
    console.error('[SQLite Worker Error]', err);
  };

  return worker;
}

function callWorker(action, payload = {}, transferables = []) {
  const w = ensureWorker();
  const requestId = ++requestCounter;
  return new Promise((resolve, reject) => {
    pendingRequests.set(requestId, { resolve, reject });
    w.postMessage({ requestId, action, payload }, transferables);
  });
}

export const dbClient = {
  init() {
    if (!initPromise) {
      initPromise = callWorker('INIT');
    }
    return initPromise;
  },

  query(sql, params = []) {
    return callWorker('QUERY', { sql, params });
  },

  queryOne(sql, params = []) {
    return callWorker('QUERY_ONE', { sql, params });
  },

  mutate(mutations, role) {
    const list = Array.isArray(mutations) ? mutations : [mutations];
    return callWorker('MUTATE', { mutations: list, role });
  },

  executeDDL({ sqlStatement, description, role }) {
    return callWorker('DDL', { sqlStatement, description, role });
  },

  getPendingOutbox() {
    return callWorker('GET_PENDING_OUTBOX');
  },

  getRejectedOutbox() {
    return callWorker('GET_REJECTED_OUTBOX');
  },

  dismissRejected() {
    return callWorker('DISMISS_REJECTED');
  },

  markOutbox(results) {
    return callWorker('MARK_OUTBOX', { results });
  },

  applyRemoteOps(ops) {
    return callWorker('APPLY_REMOTE_OPS', { ops });
  },

  getSyncState() {
    return callWorker('GET_SYNC_STATE');
  },

  exportDatabaseBuffer() {
    return callWorker('EXPORT_DB');
  },

  importDatabaseBuffer(buffer) {
    return callWorker('IMPORT_DB', { buffer }, [buffer]);
  },

  resetLocalDatabase() {
    return callWorker('RESET_LOCAL_DB');
  },

  onDbChange(listener) {
    changeListeners.add(listener);
    return () => changeListeners.delete(listener);
  },

  onBackupEvent(listener) {
    backupListeners.add(listener);
    return () => backupListeners.delete(listener);
  }
};