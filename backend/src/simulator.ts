/**
 * Simulator Node Edge Mandiri (Opsional untuk Uji Cepat / Tanpa Membuka Browser Wokwi)
 * Mengirim telemetri realistis melalui broker MQTT yang sama dengan Wokwi,
 * serta menerima perintah kontrol & konfigurasi ambang batas secara nyata.
 *
 * Jalankan:
 *   npm --prefix backend run simulate
 *   npm --prefix backend run simulate -- --fault
 */

import mqtt from 'mqtt';
import { loadConfig } from './config.js';

const config = loadConfig();
const faultMode = process.argv.includes('--fault');

const base = `smartdam/${config.mqttNamespace}`;
const topics = {
  telemetry: `${base}/telemetry`,
  command: `${base}/cmd`,
  config: `${base}/config`,
  ack: `${base}/ack`,
  status: `${base}/status`,
};

let sensorHeightCm = 200;
let warningCm = 100;
let dangerCm = 150;
let mode: 'AUTO' | 'MANUAL' = 'AUTO';
let manualAngle = 0;
let buzzerMuted = false;
let seq = 0;
let waterLevel = 65;
let trend = 12;

const client = mqtt.connect(config.mqttBrokerUrl, {
  clientId: `sim-${config.deviceId}-${Math.random().toString(16).slice(2, 6)}`,
  username: config.mqttUsername,
  password: config.mqttPassword,
  will: {
    topic: topics.status,
    payload: JSON.stringify({ device_id: config.deviceId, status: 'offline' }),
    qos: 1,
    retain: true,
  },
});

client.on('connect', () => {
  console.log(`[SIMULATOR] Terhubung ke ${config.mqttBrokerUrl} (namespace: ${config.mqttNamespace})`);
  client.subscribe([topics.command, topics.config], { qos: 1 });
  client.publish(
    topics.status,
    JSON.stringify({ device_id: config.deviceId, status: 'online' }),
    { qos: 1, retain: true }
  );

  const sendTick = () => {
    seq++;
    waterLevel += trend;
    if (waterLevel >= 175) trend = -14;
    if (waterLevel <= 45) trend = 14;

    const clampedLevel = Math.max(0, Math.min(sensorHeightCm, waterLevel));
    const distanceCm = Math.round((sensorHeightCm - clampedLevel) * 10) / 10;
    const pct = Math.round((clampedLevel / sensorHeightCm) * 1000) / 10;

    const alertLevel =
      clampedLevel >= dangerCm ? 'DANGER' : clampedLevel >= warningCm ? 'WARNING' : 'SAFE';

    const gateAngle =
      mode === 'MANUAL'
        ? manualAngle
        : alertLevel === 'DANGER'
          ? 90
          : alertLevel === 'WARNING'
            ? 45
            : 0;

    const payload = {
      schema_version: '1.0',
      device_id: config.deviceId,
      msg_id: `${config.deviceId}-sim-${Date.now()}-${seq}`,
      seq,
      timestamp: new Date().toISOString(),
      uptime_ms: seq * 3000,
      metrics: {
        distance_cm: distanceCm,
        water_level_cm: Math.round(clampedLevel * 10) / 10,
        water_level_pct: pct,
        sensor_height_cm: sensorHeightCm,
      },
      actuator: {
        mode,
        gate_angle: gateAngle,
        buzzer_active: alertLevel === 'DANGER' && !buzzerMuted,
        buzzer_muted: buzzerMuted,
      },
      thresholds: { warning_cm: warningCm, danger_cm: dangerCm },
      alert_level: alertLevel,
      rssi_dbm: -52,
    };

    const raw = JSON.stringify(payload);
    client.publish(topics.telemetry, raw, { qos: 1 });
    console.log(`[SIM -> TELEMETRY #${seq}] Air=${payload.metrics.water_level_cm}cm (${alertLevel}), Pintu=${gateAngle}°`);

    if (faultMode && seq % 4 === 0) {
      // Uji deduplikasi: kirim ulang msg_id yang persis sama
      client.publish(topics.telemetry, raw, { qos: 1 });
      console.log(`[SIM -> DUPLICATE TEST] Mengirim ulang ${payload.msg_id}`);
    }
    if (faultMode && seq % 5 === 0) {
      // Uji validasi skema: kirim payload rusak
      client.publish(topics.telemetry, '{"device_id":"dam-node-01","metrics":{"water_level_cm":-50}}', { qos: 1 });
      console.log('[SIM -> INVALID TEST] Mengirim payload invalid');
    }
  };

  sendTick();
  setInterval(sendTick, 3000);
});

client.on('message', (topic, buf) => {
  try {
    const data = JSON.parse(buf.toString('utf8'));
    if (topic === topics.command) {
      if (data.action === 'SET_MODE') {
        mode = data.mode;
        if (typeof data.gate_angle === 'number') manualAngle = data.gate_angle;
      } else if (data.action === 'SET_GATE') {
        mode = 'MANUAL';
        manualAngle = data.gate_angle;
      } else if (data.action === 'MUTE_BUZZER') {
        buzzerMuted = Boolean(data.muted);
      }
      client.publish(
        topics.ack,
        JSON.stringify({
          schema_version: '1.0',
          device_id: config.deviceId,
          command_id: data.command_id,
          applied: true,
          detail: 'Diterapkan oleh simulator edge',
          mode,
          gate_angle: manualAngle,
          timestamp: new Date().toISOString(),
        })
      );
      console.log(`[SIM <- CMD] ${data.action} diterapkan.`);
    } else if (topic === topics.config) {
      sensorHeightCm = data.sensor_height_cm ?? sensorHeightCm;
      warningCm = data.warning_cm ?? warningCm;
      dangerCm = data.danger_cm ?? dangerCm;
      client.publish(
        topics.ack,
        JSON.stringify({
          schema_version: '1.0',
          device_id: config.deviceId,
          command_id: data.command_id,
          applied: true,
          detail: 'Ambang batas diperbarui di simulator',
          timestamp: new Date().toISOString(),
        })
      );
      console.log(`[SIM <- CONFIG] Warning=${warningCm}cm, Danger=${dangerCm}cm`);
    }
  } catch (err) {
    console.error('[SIM ERROR]', err);
  }
});
