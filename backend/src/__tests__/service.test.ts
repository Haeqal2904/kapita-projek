import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { createApp } from '../app.js';
import type { AppConfig } from '../config.js';
import { DamDatabase } from '../db.js';
import { DamMonitoringService, type OutboundPublisher } from '../service.js';

function createMockPublisher(connected = true): OutboundPublisher & {
  publishedCommands: Record<string, unknown>[];
  publishedConfigs: Record<string, unknown>[];
} {
  const publishedCommands: Record<string, unknown>[] = [];
  const publishedConfigs: Record<string, unknown>[] = [];
  return {
    publishedCommands,
    publishedConfigs,
    isConnected: () => connected,
    publishCommand(payload) {
      if (!connected) return false;
      publishedCommands.push(payload);
      return true;
    },
    publishConfig(payload) {
      if (!connected) return false;
      publishedConfigs.push(payload);
      return true;
    },
  };
}

function makeTelemetry(overrides: Partial<Record<string, unknown>> = {}) {
  return JSON.stringify({
    schema_version: '1.0',
    device_id: 'dam-node-01',
    msg_id: 'dam-node-01-1',
    seq: 1,
    timestamp: '2026-12-02T10:00:00Z',
    metrics: {
      distance_cm: 75,
      water_level_cm: 125,
      water_level_pct: 62.5,
      sensor_height_cm: 200,
    },
    actuator: {
      mode: 'AUTO',
      gate_angle: 45,
      buzzer_active: false,
      buzzer_muted: false,
    },
    thresholds: {
      warning_cm: 100,
      danger_cm: 150,
    },
    alert_level: 'WARNING',
    rssi_dbm: -50,
    ...overrides,
  });
}

describe('Smart Dam Monitoring Service', () => {
  it('menerima telemetri valid, menyimpan ke SQLite, dan mencegah duplikasi msg_id', () => {
    const db = new DamDatabase(':memory:', 'dam-node-01');
    let now = new Date('2026-12-02T10:00:00Z');
    const service = new DamMonitoringService(db, {
      deviceId: 'dam-node-01',
      delayedAfterSec: 10,
      offlineAfterSec: 25,
      nowProvider: () => now,
    });
    service.setPublisher(createMockPublisher(true));

    const first = service.handleIncomingTelemetry('smartdam/test/telemetry', makeTelemetry());
    assert.equal(first.accepted, true);
    assert.equal(first.duplicate, false);
    assert.equal(first.reading?.water_level_cm, 125);
    assert.equal(first.reading?.alert_level, 'WARNING');

    // Kirim ulang msg_id yang sama -> harus dideduplikasi
    const dup = service.handleIncomingTelemetry('smartdam/test/telemetry', makeTelemetry());
    assert.equal(dup.accepted, true);
    assert.equal(dup.duplicate, true);

    const snapshot = service.getSnapshot();
    assert.equal(snapshot.connection_status, 'online');
    assert.equal(snapshot.stats.total_readings, 1);
    assert.equal(snapshot.stats.duplicate_ignored, 1);

    db.close();
  });

  it('menolak payload rusak atau di luar skema dan mencatat ke rejected_payloads', () => {
    const db = new DamDatabase(':memory:', 'dam-node-01');
    const service = new DamMonitoringService(db, {
      deviceId: 'dam-node-01',
      delayedAfterSec: 10,
      offlineAfterSec: 25,
    });

    const malformed = service.handleIncomingTelemetry('smartdam/test/telemetry', '{bukan json');
    assert.equal(malformed.accepted, false);

    const badSchema = service.handleIncomingTelemetry(
      'smartdam/test/telemetry',
      JSON.stringify({
        device_id: 'dam-node-01',
        msg_id: 'bad-1',
        seq: 2,
        metrics: { distance_cm: -10, water_level_cm: 999, water_level_pct: 500, sensor_height_cm: 200 },
        actuator: { mode: 'AUTO', gate_angle: 180, buzzer_active: false, buzzer_muted: false },
        alert_level: 'CRITICAL',
      })
    );
    assert.equal(badSchema.accepted, false);

    const inconsistent = service.handleIncomingTelemetry(
      'smartdam/test/telemetry',
      makeTelemetry({
        msg_id: 'bad-inconsistent',
        metrics: { distance_cm: 0, water_level_cm: 250, water_level_pct: 100, sensor_height_cm: 200 },
      })
    );
    assert.equal(inconsistent.accepted, false);

    const rejectedList = service.getRejectedPayloads(10);
    assert.equal(rejectedList.length, 3);
    assert.equal(service.getSnapshot().stats.total_readings, 0);

    db.close();
  });

  it('mengelola transisi status koneksi online -> delayed -> offline dan pemulihan LWT', () => {
    const db = new DamDatabase(':memory:', 'dam-node-01');
    let currentMs = Date.parse('2026-12-02T10:00:00Z');
    const service = new DamMonitoringService(db, {
      deviceId: 'dam-node-01',
      delayedAfterSec: 10,
      offlineAfterSec: 25,
      nowProvider: () => new Date(currentMs),
    });

    assert.equal(service.computeConnectionStatus(), 'offline');

    service.handleIncomingTelemetry('smartdam/test/telemetry', makeTelemetry());
    assert.equal(service.computeConnectionStatus(), 'online');

    // 12 detik berlalu -> delayed
    currentMs += 12_000;
    assert.equal(service.computeConnectionStatus(), 'delayed');
    assert.equal(service.evaluateConnectionHeartbeat(), true);

    // 26 detik total berlalu -> offline
    currentMs += 14_000;
    assert.equal(service.computeConnectionStatus(), 'offline');
    assert.equal(service.evaluateConnectionHeartbeat(), true);

    // Data baru masuk -> kembali online
    service.handleIncomingTelemetry(
      'smartdam/test/telemetry',
      makeTelemetry({ msg_id: 'dam-node-01-2', seq: 2 })
    );
    assert.equal(service.computeConnectionStatus(), 'online');

    // LWT offline masuk -> segera offline
    service.handleIncomingStatus(JSON.stringify({ device_id: 'dam-node-01', status: 'offline' }));
    assert.equal(service.computeConnectionStatus(), 'offline');

    db.close();
  });

  it('mengirim perintah kontrol, memproses ACK, dan memvalidasi ambang batas', () => {
    const db = new DamDatabase(':memory:', 'dam-node-01');
    const pub = createMockPublisher(true);
    const service = new DamMonitoringService(db, {
      deviceId: 'dam-node-01',
      delayedAfterSec: 10,
      offlineAfterSec: 25,
    });
    service.setPublisher(pub);

    const cmdRes = service.sendCommand({ action: 'SET_GATE', gate_angle: 90 });
    assert.equal(cmdRes.ok, true);
    assert.equal(pub.publishedCommands.length, 1);

    if (cmdRes.ok) {
      const acked = service.handleIncomingAck(
        'smartdam/test/ack',
        JSON.stringify({
          device_id: 'dam-node-01',
          command_id: cmdRes.command.command_id,
          applied: true,
          detail: 'Pintu dibuka 90 derajat',
        })
      );
      assert.equal(acked?.status, 'APPLIED');
    }

    // Ambang batas invalid (warning >= danger) ditolak
    const badThreshold = service.updateThresholds({
      sensor_height_cm: 200,
      warning_cm: 160,
      danger_cm: 150,
    });
    assert.equal(badThreshold.ok, false);

    // Ambang batas valid disimpan & dikirim via MQTT
    const okThreshold = service.updateThresholds({
      sensor_height_cm: 220,
      warning_cm: 110,
      danger_cm: 170,
    });
    assert.equal(okThreshold.ok, true);
    assert.equal(pub.publishedConfigs.length, 1);
    assert.equal(service.getSnapshot().config.danger_cm, 170);

    db.close();
  });

  it('menegakkan otorisasi X-API-Key pada HTTP API kontrol & konfigurasi', async () => {
    const db = new DamDatabase(':memory:', 'dam-node-01');
    const service = new DamMonitoringService(db, {
      deviceId: 'dam-node-01',
      delayedAfterSec: 10,
      offlineAfterSec: 25,
    });
    service.setPublisher(createMockPublisher(true));

    const testConfig: AppConfig = {
      port: 0,
      corsOrigin: '*',
      apiKey: 'test-secret-key',
      mqttBrokerUrl: 'mqtt://localhost:1883',
      mqttNamespace: 'test-ns',
      deviceId: 'dam-node-01',
      delayedAfterSec: 10,
      offlineAfterSec: 25,
      dbPath: ':memory:',
    };

    const app = createApp(testConfig, service);
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    try {
      // Tanpa API Key -> 401
      const unauthRes = await fetch(`http://127.0.0.1:${port}/api/commands`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'SET_GATE', gate_angle: 45 }),
      });
      assert.equal(unauthRes.status, 401);

      // Dengan API Key valid -> 202
      const okRes = await fetch(`http://127.0.0.1:${port}/api/commands`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': 'test-secret-key',
        },
        body: JSON.stringify({ action: 'SET_GATE', gate_angle: 45 }),
      });
      assert.equal(okRes.status, 202);

      // Threshold invalid dengan API Key -> 400
      const badCfgRes = await fetch(`http://127.0.0.1:${port}/api/config/thresholds`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': 'test-secret-key',
        },
        body: JSON.stringify({ sensor_height_cm: 200, warning_cm: 180, danger_cm: 120 }),
      });
      assert.equal(badCfgRes.status, 400);
    } finally {
      server.close();
      db.close();
    }
  });
});
