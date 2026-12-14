import { WebSocketServer, WebSocket } from 'ws';
import {
  appendOpLog,
  getLatestSeq,
  getOplogSince,
  getServerConfig,
  upsertServerConfig
} from './db.js';
import { validateOperation, verifyPinRole } from './rbac.js';

const MAX_CONCURRENT_DEVICES = 5;
const MAX_CONCURRENT_STAFF = 4;

const SYNCED_CONFIG_KEYS = new Set([
  'admin_pin',
  'staff_pin',
  'daily_rate_min',
  'daily_rate_max',
  'daily_rate_default'
]);

export function attachSyncWebSocketServer(httpServer) {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
  const activeSessions = new Map(); // deviceId -> ws

  function sendJson(ws, message) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  }

  function broadcastPresence() {
    const users = [];
    for (const sock of activeSessions.values()) {
      if (sock.readyState === WebSocket.OPEN) {
        users.push({
          device_id: sock.deviceId,
          role: sock.role,
          connected_at: sock.connectedAt
        });
      }
    }
    const msg = {
      type: 'PRESENCE',
      active_count: users.length,
      max_users: MAX_CONCURRENT_DEVICES,
      users
    };
    for (const sock of activeSessions.values()) {
      sendJson(sock, msg);
    }
  }

  wss.on('connection', (ws) => {
    ws.isAuthenticated = false;
    ws.deviceId = null;
    ws.role = null;
    ws.isAlive = true;

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', (rawData) => {
      let msg;
      try {
        msg = JSON.parse(rawData.toString());
      } catch {
        sendJson(ws, { type: 'ERROR', error: 'Invalid JSON frame.' });
        return;
      }

      if (msg.type === 'PING') {
        sendJson(ws, { type: 'PONG', server_time: new Date().toISOString() });
        return;
      }

      if (msg.type === 'AUTH') {
        const deviceId = String(msg.device_id || '').trim();
        if (!deviceId) {
          sendJson(ws, { type: 'AUTH_ERR', error: 'Missing device_id.' });
          return;
        }

        const serverConfig = getServerConfig();
        const authResult = verifyPinRole(msg.pin, serverConfig);
        if (!authResult.valid) {
          sendJson(ws, { type: 'AUTH_ERR', error: authResult.error });
          return;
        }

        const existingSocketForDevice = activeSessions.get(deviceId);
        if (existingSocketForDevice && existingSocketForDevice !== ws) {
          existingSocketForDevice.close(4000, 'Reconnected from same device');
          activeSessions.delete(deviceId);
        }

        // Enforce 1 Admin + up to 4 Staff = max 5 concurrent users
        if (authResult.role === 'ADMIN') {
          for (const [otherDeviceId, otherWs] of activeSessions.entries()) {
            if (otherWs.role === 'ADMIN' && otherDeviceId !== deviceId) {
              sendJson(otherWs, {
                type: 'SESSION_REPLACED',
                reason: 'Super Admin signed in on another device.'
              });
              otherWs.close(4001, 'Admin session active on another device');
              activeSessions.delete(otherDeviceId);
            }
          }
        } else {
          let staffCount = 0;
          for (const otherWs of activeSessions.values()) {
            if (otherWs.role === 'STAFF') {
              staffCount += 1;
            }
          }
          if (staffCount >= MAX_CONCURRENT_STAFF) {
            sendJson(ws, {
              type: 'AUTH_ERR',
              error: 'Staff limit reached: Maximum 4 Staff users can be connected concurrently.'
            });
            return;
          }
        }

        if (activeSessions.size >= MAX_CONCURRENT_DEVICES) {
          sendJson(ws, {
            type: 'AUTH_ERR',
            error: 'Maximum 5 concurrent devices connected. Disconnect another device first.'
          });
          return;
        }

        ws.isAuthenticated = true;
        ws.deviceId = deviceId;
        ws.role = authResult.role;
        ws.connectedAt = new Date().toISOString();
        activeSessions.set(deviceId, ws);

        sendJson(ws, {
          type: 'AUTH_OK',
          role: ws.role,
          device_id: ws.deviceId,
          latest_seq: getLatestSeq(),
          server_time: new Date().toISOString()
        });

        broadcastPresence();
        return;
      }

      if (!ws.isAuthenticated) {
        sendJson(ws, { type: 'AUTH_REQUIRED', error: 'Authenticate with PIN first.' });
        return;
      }

      if (msg.type === 'SYNC_PULL') {
        const sinceSeq = Number(msg.last_synced_seq || 0);
        const ops = getOplogSince(sinceSeq);
        sendJson(ws, {
          type: 'SYNC_PULL_RESPONSE',
          since_seq: sinceSeq,
          latest_seq: getLatestSeq(),
          ops
        });
        return;
      }

      if (msg.type === 'SYNC_PUSH') {
        const ops = Array.isArray(msg.ops) ? msg.ops : [];
        const results = [];
        const serverConfig = getServerConfig();

        for (const rawOp of ops) {
          const check = validateOperation(ws.role, rawOp, serverConfig);
          if (!check.allowed) {
            results.push({
              client_op_id: rawOp?.client_op_id,
              status: 'REJECTED',
              error: check.reason
            });
            continue;
          }

          const opToSave = {
            client_op_id: rawOp.client_op_id,
            device_id: ws.deviceId,
            role: ws.role,
            op_type: rawOp.op_type,
            table_name: rawOp.table_name || null,
            record_id: rawOp.record_id || null,
            action: rawOp.action || null,
            payload_json:
              typeof rawOp.payload_json === 'string'
                ? rawOp.payload_json
                : JSON.stringify(rawOp.payload_json),
            schema_version: Number(rawOp.schema_version || 1),
            created_at: rawOp.created_at || new Date().toISOString()
          };

          const { inserted, entry } = appendOpLog(opToSave);

          if (
            inserted &&
            ws.role === 'ADMIN' &&
            entry.op_type === 'DML' &&
            entry.table_name === 'settings' &&
            check.payload?.setting_key &&
            SYNCED_CONFIG_KEYS.has(check.payload.setting_key) &&
            check.payload.deleted_at == null
          ) {
            upsertServerConfig(check.payload.setting_key, check.payload.setting_value);
          }

          results.push({
            client_op_id: entry.client_op_id,
            status: 'SYNCED',
            seq: entry.seq
          });

          if (inserted) {
            for (const [otherDeviceId, otherWs] of activeSessions.entries()) {
              if (otherDeviceId !== ws.deviceId && otherWs.readyState === WebSocket.OPEN) {
                sendJson(otherWs, {
                  type: 'SYNC_EVENT',
                  op: entry
                });
              }
            }
          }
        }

        sendJson(ws, {
          type: 'SYNC_ACK',
          latest_seq: getLatestSeq(),
          results
        });
      }
    });

    ws.on('close', () => {
      if (ws.deviceId && activeSessions.get(ws.deviceId) === ws) {
        activeSessions.delete(ws.deviceId);
        broadcastPresence();
      }
    });

    ws.on('error', () => {
      if (ws.deviceId && activeSessions.get(ws.deviceId) === ws) {
        activeSessions.delete(ws.deviceId);
        broadcastPresence();
      }
    });
  });

  const heartbeatInterval = setInterval(() => {
    for (const [deviceId, ws] of activeSessions.entries()) {
      if (ws.isAlive === false) {
        ws.terminate();
        activeSessions.delete(deviceId);
        broadcastPresence();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 30000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  return {
    getActiveCount: () => activeSessions.size
  };
}