import 'dotenv/config';

export interface AppConfig {
  port: number;
  corsOrigin: string;
  apiKey: string;
  mqttBrokerUrl: string;
  mqttUsername?: string;
  mqttPassword?: string;
  mqttNamespace: string;
  deviceId: string;
  delayedAfterSec: number;
  offlineAfterSec: number;
  dbPath: string;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadConfig(): AppConfig {
  return {
    port: parsePositiveInt(process.env.PORT, 4000),
    corsOrigin: process.env.CORS_ORIGIN?.trim() || 'http://localhost:5173',
    apiKey: process.env.API_KEY?.trim() || 'dam-secret-key-2026',
    mqttBrokerUrl: process.env.MQTT_BROKER_URL?.trim() || 'mqtt://broker.emqx.io:1883',
    mqttUsername: process.env.MQTT_USERNAME?.trim() || undefined,
    mqttPassword: process.env.MQTT_PASSWORD?.trim() || undefined,
    mqttNamespace: process.env.MQTT_NAMESPACE?.trim() || 'smartdam-bendungan-01',
    deviceId: process.env.DEVICE_ID?.trim() || 'dam-node-01',
    delayedAfterSec: parsePositiveInt(process.env.DELAYED_AFTER_SEC, 10),
    offlineAfterSec: parsePositiveInt(process.env.OFFLINE_AFTER_SEC, 25),
    dbPath: process.env.DB_PATH?.trim() || './data/smart-dam.sqlite',
  };
}
