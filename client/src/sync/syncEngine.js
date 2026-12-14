import { dbClient } from '../db/dbClient.js';
import { generateUUID } from '../db/uuid.js';

const STORAGE_DEVICE_ID_KEY = 'pg_manager_device_id';
const STORAGE_PIN_KEY = 'pg_manager_active_pin';
const STORAGE_ROLE_KEY = 'pg_manager_active_role';

function getOrCreateDeviceId() {
  let id = localStorage.getItem(STORAGE_DEVICE_ID_KEY);
  if (!id) {
    id = generateUUID();
    localStorage.setItem(STORAGE_DEVICE_ID_KEY, id);
  }
  return id;
}

function resolveWebSocketUrl() {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

class SyncEngine {
  constructor() {
    this.ws = null;
    this.deviceId = getOrCreateDeviceId();
    this.pin = localStorage.getItem(STORAGE_PIN_KEY) || '1234';
    this.role = localStorage.getItem(STORAGE_ROLE_KEY) || 'STAFF';
    this.status = navigator.onLine ? 'OFFLINE' : 'OFFLINE'; // 'ONLINE' | 'SYNCING' | 'OFFLINE'
    this.pendingCount = 0;
    this.lastSyncedSeq = 0;
    this.activeUsers = [];
    this.lastError = null;
    this.lastBackupAt = null;
    this.reconnectTimer = null;
    this.pingTimer = null;
    this.reconnectAttempts = 0;
    this.isPushing = false;
    this.listeners = new Set();
    this.started = false;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    fn(this.getSnapshot());
    return () => this.listeners.delete(fn);
  }

  getSnapshot() {
    return {
      status: this.status,
      role: this.role,
      deviceId: this.deviceId,
      pendingCount: this.pendingCount,
      lastSyncedSeq: this.lastSyncedSeq,
      activeUsers: this.activeUsers,
      lastError: this.lastError,
      lastBackupAt: this.lastBackupAt
    };
  }

  emit() {
    const snap = this.getSnapshot();
    for (const fn of this.listeners) {
      fn(snap);
    }
  }

  async start() {
    if (this.started) return;
    this.started = true;

    const state = await dbClient.getSyncState();
    this.pendingCount = state.pendingCount;
    this.lastSyncedSeq = state.lastSyncedSeq;

    // Validate stored local PIN against local SQLite settings for offline resilience
    await this.syncLocalRoleFromPin(this.pin);

    dbClient.onDbChange((evt) => {
      this.pendingCount = evt.pendingOutboxCount ?? this.pendingCount;
      this.lastSyncedSeq = evt.lastSyncedSeq ?? this.lastSyncedSeq;
      this.emit();
      if (evt.source === 'local' && this.pendingCount > 0) {
        this.pushOutbox();
      }
    });

    dbClient.onBackupEvent((evt) => {
      if (evt.type === 'BACKUP_SAVED') {
        this.lastBackupAt = evt.savedAt;
        this.emit();
      }
    });

    window.addEventListener('online', () => {
      this.connect();
    });
    window.addEventListener('offline', () => {
      this.status = 'OFFLINE';
      this.closeSocket();
      this.emit();
    });

    this.connect();
  }

  async syncLocalRoleFromPin(pin) {
    const rows = await dbClient.query(
      "SELECT setting_key, setting_value FROM settings WHERE setting_key IN ('admin_pin', 'staff_pin') AND deleted_at IS NULL"
    );
    const map = {};
    for (const r of rows) map[r.setting_key] = r.setting_value;
    const adminPin = String(map.admin_pin || '9999');
    const staffPin = String(map.staff_pin || '1234');

    if (String(pin) === adminPin) {
      this.role = 'ADMIN';
      this.pin = String(pin);
      localStorage.setItem(STORAGE_PIN_KEY, this.pin);
      localStorage.setItem(STORAGE_ROLE_KEY, 'ADMIN');
      return { ok: true, role: 'ADMIN' };
    }
    if (String(pin) === staffPin) {
      this.role = 'STAFF';
      this.pin = String(pin);
      localStorage.setItem(STORAGE_PIN_KEY, this.pin);
      localStorage.setItem(STORAGE_ROLE_KEY, 'STAFF');
      return { ok: true, role: 'STAFF' };
    }
    return { ok: false, error: 'Invalid PIN passcode.' };
  }

  async switchPin(newPin) {
    const check = await this.syncLocalRoleFromPin(newPin);
    if (!check.ok) {
      return check;
    }
    this.lastError = null;
    this.emit();
    // Re-authenticate WebSocket session with new role
    this.closeSocket();
    this.connect();
    return check;
  }

  closeSocket() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // ignore close errors
      }
      this.ws = null;
    }
  }

  connect() {
    if (!navigator.onLine) {
      this.status = 'OFFLINE';
      this.emit();
      return;
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.status = 'SYNCING';
    this.emit();

    const ws = new WebSocket(resolveWebSocketUrl());
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectAttempts = 0;
      this.send({
        type: 'AUTH',
        device_id: this.deviceId,
        pin: this.pin
      });

      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => {
        if (this.ws?.readyState === WebSocket.OPEN) {
          this.send({ type: 'PING' });
        }
      }, 25000);
    };

    ws.onmessage = async (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === 'AUTH_OK') {
        this.role = msg.role;
        this.lastError = null;
        localStorage.setItem(STORAGE_ROLE_KEY, msg.role);
        this.status = 'SYNCING';
        this.emit();

        // First pull any missed ops since lastSyncedSeq, then push local outbox
        const syncState = await dbClient.getSyncState();
        this.lastSyncedSeq = syncState.lastSyncedSeq;
        this.send({
          type: 'SYNC_PULL',
          last_synced_seq: this.lastSyncedSeq
        });
        return;
      }

      if (msg.type === 'AUTH_ERR') {
        this.lastError = msg.error || 'Authentication failed';
        this.status = 'OFFLINE';
        this.emit();
        return;
      }

      if (msg.type === 'SESSION_REPLACED') {
        this.lastError = msg.reason || 'Session replaced by another Admin device.';
        this.status = 'OFFLINE';
        this.emit();
        return;
      }

      if (msg.type === 'PRESENCE') {
        this.activeUsers = msg.users || [];
        this.emit();
        return;
      }

      if (msg.type === 'SYNC_PULL_RESPONSE') {
        if (Array.isArray(msg.ops) && msg.ops.length > 0) {
          const res = await dbClient.applyRemoteOps(msg.ops);
          this.lastSyncedSeq = res.lastSyncedSeq;
        }
        await this.pushOutbox();
        this.status = 'ONLINE';
        this.emit();
        return;
      }

      if (msg.type === 'SYNC_EVENT') {
        if (msg.op) {
          const res = await dbClient.applyRemoteOps([msg.op]);
          this.lastSyncedSeq = res.lastSyncedSeq;
        }
        this.emit();
        return;
      }

      if (msg.type === 'SYNC_ACK') {
        await dbClient.markOutbox(msg.results || []);
        const rejected = (msg.results || []).find((r) => r.status === 'REJECTED');
        if (rejected) {
          this.lastError = rejected.error || 'Operation rejected by server RBAC.';
        }
        const state = await dbClient.getSyncState();
        this.pendingCount = state.pendingCount;
        this.lastSyncedSeq = state.lastSyncedSeq;
        this.isPushing = false;

        if (this.pendingCount > 0) {
          await this.pushOutbox();
        } else {
          this.status = 'ONLINE';
          this.emit();
        }
      }
    };

    ws.onclose = (evt) => {
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      this.ws = null;
      this.isPushing = false;
      this.status = 'OFFLINE';
      this.emit();

      // Do not auto-reconnect immediately if Admin slot was explicitly replaced
      if (evt.code !== 4001 && navigator.onLine) {
        this.scheduleReconnect();
      }
    };

    ws.onerror = () => {
      this.status = 'OFFLINE';
      this.emit();
    };
  }

  scheduleReconnect() {
    if (this.reconnectTimer) return;
    const delay = Math.min(15000, 1000 * Math.pow(1.6, this.reconnectAttempts));
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  send(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  async pushOutbox() {
    if (this.isPushing) return;
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;

    const pending = await dbClient.getPendingOutbox();
    if (!pending || pending.length === 0) {
      this.pendingCount = 0;
      this.status = 'ONLINE';
      this.emit();
      return;
    }

    this.isPushing = true;
    this.status = 'SYNCING';
    this.emit();

    const sent = this.send({
      type: 'SYNC_PUSH',
      ops: pending
    });
    if (!sent) {
      this.isPushing = false;
      this.status = 'OFFLINE';
      this.emit();
    }
  }

  clearError() {
    this.lastError = null;
    this.emit();
  }
}

export const syncEngine = new SyncEngine();