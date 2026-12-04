import mqtt, { type MqttClient } from 'mqtt';
import type { AppConfig } from './config.js';
import type { DamMonitoringService, OutboundPublisher } from './service.js';

export class MqttBridge implements OutboundPublisher {
  private readonly config: AppConfig;
  private readonly service: DamMonitoringService;
  private client: MqttClient | null = null;
  private connected = false;

  public readonly topics: {
    telemetry: string;
    command: string;
    config: string;
    ack: string;
    status: string;
  };

  constructor(config: AppConfig, service: DamMonitoringService) {
    this.config = config;
    this.service = service;
    const base = `smartdam/${config.mqttNamespace}`;
    this.topics = {
      telemetry: `${base}/telemetry`,
      command: `${base}/cmd`,
      config: `${base}/config`,
      ack: `${base}/ack`,
      status: `${base}/status`,
    };
  }

  public start(): void {
    const clientId = `smartdam-backend-${Math.random().toString(16).slice(2, 10)}`;
    console.log(`[MQTT] Menghubungkan ke ${this.config.mqttBrokerUrl} (namespace: ${this.config.mqttNamespace})`);

    this.client = mqtt.connect(this.config.mqttBrokerUrl, {
      clientId,
      username: this.config.mqttUsername,
      password: this.config.mqttPassword,
      reconnectPeriod: 3000,
      connectTimeout: 10000,
      clean: true,
    });

    this.client.on('connect', () => {
      this.connected = true;
      console.log('[MQTT] Terhubung ke broker!');
      this.client?.subscribe([this.topics.telemetry, this.topics.ack, this.topics.status], { qos: 1 }, (err) => {
        if (err) {
          console.error('[MQTT] Gagal subscribe topik:', err.message);
        } else {
          console.log(
            `[MQTT] Subscribed:\n  - ${this.topics.telemetry}\n  - ${this.topics.ack}\n  - ${this.topics.status}`
          );
        }
      });
      this.service.emit('ws', { type: 'connection', data: this.service.getSnapshot() });
    });

    this.client.on('reconnect', () => {
      console.log('[MQTT] Mencoba menyambungkan ulang ke broker...');
    });

    this.client.on('close', () => {
      if (this.connected) {
        this.connected = false;
        console.warn('[MQTT] Koneksi broker terputus.');
        this.service.emit('ws', { type: 'connection', data: this.service.getSnapshot() });
      }
    });

    this.client.on('error', (err) => {
      console.error('[MQTT] Error:', err.message);
    });

    this.client.on('message', (topic, messageBuffer) => {
      const raw = messageBuffer.toString('utf8');
      if (topic === this.topics.telemetry) {
        const res = this.service.handleIncomingTelemetry(topic, raw);
        if (!res.accepted) {
          console.warn(`[VALIDATOR] Payload ditolak: ${res.rejected?.reason}`);
        } else if (res.duplicate) {
          console.info('[DEDUP] Payload duplikat diabaikan.');
        }
      } else if (topic === this.topics.ack) {
        this.service.handleIncomingAck(topic, raw);
      } else if (topic === this.topics.status) {
        this.service.handleIncomingStatus(raw);
      }
    });
  }

  public isConnected(): boolean {
    return this.connected && Boolean(this.client?.connected);
  }

  public publishCommand(payload: Record<string, unknown>): boolean {
    if (!this.isConnected() || !this.client) return false;
    this.client.publish(this.topics.command, JSON.stringify(payload), { qos: 1 });
    return true;
  }

  public publishConfig(payload: Record<string, unknown>): boolean {
    if (!this.isConnected() || !this.client) return false;
    this.client.publish(this.topics.config, JSON.stringify(payload), { qos: 1 });
    return true;
  }

  public stop(): Promise<void> {
    return new Promise((resolve) => {
      if (!this.client) return resolve();
      this.client.end(true, {}, () => resolve());
    });
  }
}
