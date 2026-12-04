import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { DamDatabase } from './db.js';
import {
  ackPayloadSchema,
  commandRequestSchema,
  statusPayloadSchema,
  telemetryPayloadSchema,
  thresholdConfigSchema,
} from './schemas.js';
import type {
  CommandRecord,
  ConnectionStatus,
  DeviceSnapshot,
  ReadingRecord,
  RejectedPayloadRecord,
  ThresholdConfig,
  WsMessage,
} from './types.js';

export interface OutboundPublisher {
  publishCommand(payload: Record<string, unknown>): boolean;
  publishConfig(payload: Record<string, unknown>): boolean;
  isConnected(): boolean;
}

export interface ServiceOptions {
  deviceId: string;
  delayedAfterSec: number;
  offlineAfterSec: number;
  nowProvider?: () => Date;
}

export class DamMonitoringService extends EventEmitter {
  private readonly db: DamDatabase;
  private readonly options: ServiceOptions;
  private publisher: OutboundPublisher | null = null;
  private lastSeenMs: number | null = null;
  private lwtOffline = false;
  private duplicateIgnored = 0;
  private lastBroadcastStatus: ConnectionStatus = 'offline';

  constructor(db: DamDatabase, options: ServiceOptions) {
    super();
    this.db = db;
    this.options = options;

    const latest = this.db.getLatestReading(options.deviceId);
    if (latest) {
      const parsed = Date.parse(latest.received_at);
      if (!Number.isNaN(parsed)) {
        this.lastSeenMs = parsed;
      }
    }
    this.lastBroadcastStatus = this.computeConnectionStatus();
  }

  public setPublisher(publisher: OutboundPublisher): void {
    this.publisher = publisher;
  }

  private now(): Date {
    return this.options.nowProvider ? this.options.nowProvider() : new Date();
  }

  public computeConnectionStatus(): ConnectionStatus {
    if (this.lwtOffline) return 'offline';
    if (this.lastSeenMs === null) return 'offline';

    const elapsedSec = (this.now().getTime() - this.lastSeenMs) / 1000;
    if (elapsedSec >= this.options.offlineAfterSec) {
      return 'offline';
    }
    if (elapsedSec >= this.options.delayedAfterSec) {
      return 'delayed';
    }
    return 'online';
  }

  public getSnapshot(): DeviceSnapshot {
    const latest = this.db.getLatestReading(this.options.deviceId);
    const config = this.db.getConfig(this.options.deviceId);
    const counts = this.db.getCounts(this.options.deviceId);
    const freshnessSec =
      this.lastSeenMs !== null
        ? Math.max(0, Math.round((this.now().getTime() - this.lastSeenMs) / 1000))
        : null;

    return {
      device_id: this.options.deviceId,
      connection_status: this.computeConnectionStatus(),
      mqtt_broker_connected: this.publisher?.isConnected() ?? false,
      last_seen_at: this.lastSeenMs !== null ? new Date(this.lastSeenMs).toISOString() : null,
      freshness_sec: freshnessSec,
      latest_reading: latest,
      config,
      stats: {
        ...counts,
        duplicate_ignored: this.duplicateIgnored,
      },
    };
  }

  public evaluateConnectionHeartbeat(): boolean {
    const currentStatus = this.computeConnectionStatus();
    if (currentStatus !== this.lastBroadcastStatus) {
      this.lastBroadcastStatus = currentStatus;
      this.emitWs({ type: 'connection', data: this.getSnapshot() });
      return true;
    }
    return false;
  }

  public handleIncomingTelemetry(
    topic: string,
    rawPayload: string
  ): {
    accepted: boolean;
    duplicate?: boolean;
    reading?: ReadingRecord;
    rejected?: RejectedPayloadRecord;
  } {
    const nowIso = this.now().toISOString();

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawPayload);
    } catch {
      const rejected = this.db.insertRejectedPayload(
        topic,
        rawPayload,
        'Payload bukan JSON yang valid',
        nowIso
      );
      this.emitWs({
        type: 'rejected_payload',
        data: { rejected, snapshot: this.getSnapshot() },
      });
      return { accepted: false, rejected };
    }

    const result = telemetryPayloadSchema.safeParse(parsedJson);
    if (!result.success) {
      const reason = result.error.issues
        .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
        .join('; ');
      const rejected = this.db.insertRejectedPayload(topic, rawPayload, reason, nowIso);
      this.emitWs({
        type: 'rejected_payload',
        data: { rejected, snapshot: this.getSnapshot() },
      });
      return { accepted: false, rejected };
    }

    const payload = result.data;

    // Verifikasi konsistensi dasar: tinggi air tidak boleh melebihi tinggi sensor + toleransi
    if (payload.metrics.water_level_cm > payload.metrics.sensor_height_cm + 5) {
      const rejected = this.db.insertRejectedPayload(
        topic,
        rawPayload,
        'Nilai water_level_cm melampaui sensor_height_cm',
        nowIso
      );
      this.emitWs({
        type: 'rejected_payload',
        data: { rejected, snapshot: this.getSnapshot() },
      });
      return { accepted: false, rejected };
    }

    const insertRes = this.db.insertReading(payload, nowIso);
    this.lwtOffline = false;
    this.lastSeenMs = this.now().getTime();
    this.lastBroadcastStatus = 'online';

    if (!insertRes.inserted) {
      this.duplicateIgnored++;
      return { accepted: true, duplicate: true };
    }

    const reading = insertRes.record!;
    this.emitWs({
      type: 'telemetry',
      data: { reading, snapshot: this.getSnapshot() },
    });
    return { accepted: true, duplicate: false, reading };
  }

  public handleIncomingAck(topic: string, rawPayload: string): CommandRecord | null {
    const nowIso = this.now().toISOString();
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawPayload);
    } catch {
      this.db.insertRejectedPayload(topic, rawPayload, 'ACK bukan JSON valid', nowIso);
      return null;
    }

    const parsed = ackPayloadSchema.safeParse(parsedJson);
    if (!parsed.success) {
      this.db.insertRejectedPayload(topic, rawPayload, 'Skema ACK tidak valid', nowIso);
      return null;
    }

    const ack = parsed.data;
    const updated = this.db.updateCommandAck(
      ack.command_id,
      ack.applied ? 'APPLIED' : 'FAILED',
      ack.detail ?? null,
      nowIso
    );

    if (updated) {
      this.emitWs({
        type: 'command_update',
        data: { command: updated, snapshot: this.getSnapshot() },
      });
    }
    return updated;
  }

  public handleIncomingStatus(rawPayload: string): void {
    try {
      const parsed = statusPayloadSchema.safeParse(JSON.parse(rawPayload));
      if (!parsed.success) return;
      if (parsed.data.device_id !== this.options.deviceId) return;

      if (parsed.data.status === 'offline') {
        this.lwtOffline = true;
      } else {
        this.lwtOffline = false;
        this.lastSeenMs = this.now().getTime();
      }
      this.evaluateConnectionHeartbeat();
    } catch {
      // Abaikan pesan status non-JSON
    }
  }

  public sendCommand(input: unknown): { ok: true; command: CommandRecord } | { ok: false; error: string } {
    const parsed = commandRequestSchema.safeParse(input);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      return { ok: false, error: msg };
    }

    const commandId = `cmd-${crypto.randomBytes(4).toString('hex')}`;
    const nowIso = this.now().toISOString();
    const outboundPayload = {
      schema_version: '1.0',
      command_id: commandId,
      device_id: this.options.deviceId,
      ...parsed.data,
      issued_at: nowIso,
    };

    const record = this.db.insertCommand(
      commandId,
      this.options.deviceId,
      parsed.data.action,
      JSON.stringify(outboundPayload),
      nowIso
    );

    const published = this.publisher?.publishCommand(outboundPayload) ?? false;
    if (!published) {
      this.db.updateCommandAck(
        commandId,
        'FAILED',
        'Broker MQTT belum terhubung; perintah gagal dikirim',
        nowIso
      );
    }

    const finalRecord =
      this.db.getCommands(this.options.deviceId, 1).find((c) => c.command_id === commandId) ?? record;

    this.emitWs({
      type: 'command_update',
      data: { command: finalRecord, snapshot: this.getSnapshot() },
    });

    return { ok: true, command: finalRecord };
  }

  public updateThresholds(
    input: unknown
  ): { ok: true; config: ThresholdConfig; command: CommandRecord } | { ok: false; error: string } {
    const parsed = thresholdConfigSchema.safeParse(input);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => `${i.path.join('.') || 'config'}: ${i.message}`).join('; ');
      return { ok: false, error: msg };
    }

    const nowIso = this.now().toISOString();
    const { sensor_height_cm, warning_cm, danger_cm } = parsed.data;
    const savedConfig = this.db.saveConfig(
      this.options.deviceId,
      sensor_height_cm,
      warning_cm,
      danger_cm,
      nowIso
    );

    const commandId = `cfg-${crypto.randomBytes(4).toString('hex')}`;
    const outboundPayload = {
      schema_version: '1.0',
      command_id: commandId,
      device_id: this.options.deviceId,
      sensor_height_cm,
      warning_cm,
      danger_cm,
      issued_at: nowIso,
    };

    const record = this.db.insertCommand(
      commandId,
      this.options.deviceId,
      'UPDATE_THRESHOLDS',
      JSON.stringify(outboundPayload),
      nowIso
    );

    const published = this.publisher?.publishConfig(outboundPayload) ?? false;
    if (!published) {
      this.db.updateCommandAck(
        commandId,
        'FAILED',
        'Disimpan di backend, tetapi broker MQTT tidak terhubung',
        nowIso
      );
    }

    const finalCmd =
      this.db.getCommands(this.options.deviceId, 1).find((c) => c.command_id === commandId) ?? record;

    this.emitWs({
      type: 'config_update',
      data: { config: savedConfig, snapshot: this.getSnapshot() },
    });

    return { ok: true, config: savedConfig, command: finalCmd };
  }

  public getReadings(limit = 100, minutes?: number): ReadingRecord[] {
    const sinceIso =
      minutes && minutes > 0
        ? new Date(this.now().getTime() - minutes * 60 * 1000).toISOString()
        : undefined;
    return this.db.getReadings(this.options.deviceId, limit, sinceIso);
  }

  public getCommands(limit = 50): CommandRecord[] {
    return this.db.getCommands(this.options.deviceId, limit);
  }

  public getRejectedPayloads(limit = 50): RejectedPayloadRecord[] {
    return this.db.getRejectedPayloads(limit);
  }

  private emitWs(msg: WsMessage): void {
    this.emit('ws', msg);
  }
}
