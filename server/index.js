import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { getLatestSeq, getServerConfig } from './db.js';
import { verifyPinRole } from './rbac.js';
import { attachSyncWebSocketServer } from './syncHandler.js';

const PORT = Number(process.env.PORT || 3001);
const app = express();

app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    latest_seq: getLatestSeq(),
    timestamp: new Date().toISOString()
  });
});

app.post('/api/auth/verify', (req, res) => {
  const { pin } = req.body || {};
  const result = verifyPinRole(pin, getServerConfig());
  if (!result.valid) {
    return res.status(401).json({ ok: false, error: result.error });
  }
  return res.json({ ok: true, role: result.role });
});

const clientDistPath = path.resolve(process.cwd(), 'client', 'dist');
if (fs.existsSync(clientDistPath)) {
  app.use(
    express.static(clientDistPath, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('sw.js') || filePath.endsWith('manifest.webmanifest')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      }
    })
  );

  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
      return next();
    }
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

const server = http.createServer(app);
const wsStats = attachSyncWebSocketServer(server);

app.get('/api/status', (_req, res) => {
  res.json({
    ok: true,
    active_devices: wsStats.getActiveCount(),
    max_devices: 5,
    latest_seq: getLatestSeq()
  });
});

server.listen(PORT, () => {
  console.log(`[PG Manager Server] Listening on http://localhost:${PORT}`);
});