import http from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { DamDatabase } from './db.js';
import { MqttBridge } from './mqttBridge.js';
import { DamMonitoringService } from './service.js';
import type { WsMessage } from './types.js';

const config = loadConfig();
const db = new DamDatabase(config.dbPath, config.deviceId);
const service = new DamMonitoringService(db, {
  deviceId: config.deviceId,
  delayedAfterSec: config.delayedAfterSec,
  offlineAfterSec: config.offlineAfterSec,
});

const mqttBridge = new MqttBridge(config, service);
service.setPublisher(mqttBridge);

const app = createApp(config, service);
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function broadcast(msg: WsMessage): void {
  const serialized = JSON.stringify(msg);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(serialized);
    }
  }
}

service.on('ws', (msg: WsMessage) => {
  broadcast(msg);
});

wss.on('connection', (socket) => {
  const initial: WsMessage = { type: 'snapshot', data: service.getSnapshot() };
  socket.send(JSON.stringify(initial));
});

// Cek transisi status kesegaran data (online -> delayed -> offline) tiap 2 detik
const heartbeatTimer = setInterval(() => {
  service.evaluateConnectionHeartbeat();
}, 2000);

mqttBridge.start();

server.listen(config.port, () => {
  console.log('====================================================');
  console.log(`  Smart Dam Backend aktif di http://localhost:${config.port}`);
  console.log(`  WebSocket endpoint     : ws://localhost:${config.port}/ws`);
  console.log(`  MQTT Namespace         : smartdam/${config.mqttNamespace}/*`);
  console.log(`  API Key (dev)          : ${config.apiKey}`);
  console.log('====================================================');
});

async function shutdown() {
  console.log('\n[SERVER] Mematikan layanan...');
  clearInterval(heartbeatTimer);
  wss.close();
  await mqttBridge.stop();
  db.close();
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
