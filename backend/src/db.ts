import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AlertLevel,
  CommandRecord,
  CommandStatus,
  ControlMode,
  ReadingRecord,
  RejectedPayloadRecord,
  TelemetryPayload,
  ThresholdConfig,
} from './types.js';

export class DamDatabase {
  private readonly db: DatabaseSync;

  constructor(dbPath: string, defaultDeviceId: string) {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(path.resolve(dbPath));
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema(defaultDeviceId);
  }

  private initSchema(defaultDeviceId: string): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS readings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        device_id TEXT NOT NULL,
        msg_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        device_timestamp TEXT,
        received_at TEXT NOT NULL,
        distance_cm REAL NOT NULL,
        water_level_cm REAL NOT NULL,
        water_level_pct REAL NOT NULL,
        sensor_height_cm REAL NOT NULL,
        mode TEXT NOT NULL,
        gate_angle INTEGER NOT NULL,
        buzzer_active INTEGER NOT NULL,
        buzzer_muted INTEGER NOT NULL,
        alert_level TEXT NOT NULL,
        rssi_dbm INTEGER,
        UNIQUE(device_id, msg_id)
      );

      CREATE INDEX IF NOT EXISTS idx_readings_received_at ON readings(received_at DESC);

      CREATE TABLE IF NOT EXISTS commands (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        command_id TEXT NOT NULL UNIQUE,
        device_id TEXT NOT NULL,
        action TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL,
        ack_detail TEXT,
        created_at TEXT NOT NULL,
        acked_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_commands_created_at ON commands(created_at DESC);

      CREATE TABLE IF NOT EXISTS rejected_payloads (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        topic TEXT NOT NULL,
        raw_payload TEXT NOT NULL,
        reason TEXT NOT NULL,
        received_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_rejected_received_at ON rejected_payloads(received_at DESC);

      CREATE TABLE IF NOT EXISTS device_config (
        device_id TEXT PRIMARY KEY,
        sensor_height_cm REAL NOT NULL,
        warning_cm REAL NOT NULL,
        danger_cm REAL NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    const existing = this.db
      .prepare('SELECT device_id FROM device_config WHERE device_id = ?')
      .get(defaultDeviceId);

    if (!existing) {
      this.db
        .prepare(
          `INSERT INTO device_config (device_id, sensor_height_cm, warning_cm, danger_cm, updated_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(defaultDeviceId, 200, 100, 150, new Date().toISOString());
    }
  }

  public insertReading(
    payload: TelemetryPayload,
    receivedAt: string
  ): { inserted: boolean; record?: ReadingRecord } {
    const stmt = this.db.prepare(`
      INSERT OR IGNORE INTO readings (
        device_id, msg_id, seq, device_timestamp, received_at,
        distance_cm, water_level_cm, water_level_pct, sensor_height_cm,
        mode, gate_angle, buzzer_active, buzzer_muted, alert_level, rssi_dbm
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const res = stmt.run(
      payload.device_id,
      payload.msg_id,
      payload.seq,
      payload.timestamp ?? null,
      receivedAt,
      payload.metrics.distance_cm,
      payload.metrics.water_level_cm,
      payload.metrics.water_level_pct,
      payload.metrics.sensor_height_cm,
      payload.actuator.mode,
      payload.actuator.gate_angle,
      payload.actuator.buzzer_active ? 1 : 0,
      payload.actuator.buzzer_muted ? 1 : 0,
      payload.alert_level,
      payload.rssi_dbm ?? null
    );

    if (Number(res.changes) === 0) {
      return { inserted: false };
    }

    const row = this.db
      .prepare('SELECT * FROM readings WHERE id = ?')
      .get(Number(res.lastInsertRowid));

    return {
      inserted: true,
      record: row ? this.mapReading(row) : undefined,
    };
  }

  public getLatestReading(deviceId: string): ReadingRecord | null {
    const row = this.db
      .prepare('SELECT * FROM readings WHERE device_id = ? ORDER BY id DESC LIMIT 1')
      .get(deviceId);
    return row ? this.mapReading(row) : null;
  }

  public getReadings(deviceId: string, limit = 100, sinceIso?: string): ReadingRecord[] {
    const safeLimit = Math.min(Math.max(limit, 1), 500);
    const rows = sinceIso
      ? this.db
          .prepare(
            `SELECT * FROM readings
             WHERE device_id = ? AND received_at >= ?
             ORDER BY id DESC LIMIT ?`
          )
          .all(deviceId, sinceIso, safeLimit)
      : this.db
          .prepare(
            `SELECT * FROM readings
             WHERE device_id = ?
             ORDER BY id DESC LIMIT ?`
          )
          .all(deviceId, safeLimit);

    return rows.map((r) => this.mapReading(r)).reverse();
  }

  public insertCommand(
    commandId: string,
    deviceId: string,
    action: string,
    payloadJson: string,
    createdAt: string
  ): CommandRecord {
    const res = this.db
      .prepare(
        `INSERT INTO commands (command_id, device_id, action, payload_json, status, created_at)
         VALUES (?, ?, ?, ?, 'PENDING', ?)`
      )
      .run(commandId, deviceId, action, payloadJson, createdAt);

    const row = this.db
      .prepare('SELECT * FROM commands WHERE id = ?')
      .get(Number(res.lastInsertRowid));

    return this.mapCommand(row!);
  }

  public updateCommandAck(
    commandId: string,
    status: CommandStatus,
    ackDetail: string | null,
    ackedAt: string
  ): CommandRecord | null {
    this.db
      .prepare(
        `UPDATE commands
         SET status = ?, ack_detail = ?, acked_at = ?
         WHERE command_id = ?`
      )
      .run(status, ackDetail, ackedAt, commandId);

    const row = this.db
      .prepare('SELECT * FROM commands WHERE command_id = ?')
      .get(commandId);

    return row ? this.mapCommand(row) : null;
  }

  public getCommands(deviceId: string, limit = 50): CommandRecord[] {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const rows = this.db
      .prepare('SELECT * FROM commands WHERE device_id = ? ORDER BY id DESC LIMIT ?')
      .all(deviceId, safeLimit);
    return rows.map((r) => this.mapCommand(r));
  }

  public insertRejectedPayload(
    topic: string,
    rawPayload: string,
    reason: string,
    receivedAt: string
  ): RejectedPayloadRecord {
    const truncated = rawPayload.length > 500 ? `${rawPayload.slice(0, 500)}...` : rawPayload;
    const res = this.db
      .prepare(
        `INSERT INTO rejected_payloads (topic, raw_payload, reason, received_at)
         VALUES (?, ?, ?, ?)`
      )
      .run(topic, truncated, reason, receivedAt);

    const row = this.db
      .prepare('SELECT * FROM rejected_payloads WHERE id = ?')
      .get(Number(res.lastInsertRowid));

    return this.mapRejected(row!);
  }

  public getRejectedPayloads(limit = 50): RejectedPayloadRecord[] {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const rows = this.db
      .prepare('SELECT * FROM rejected_payloads ORDER BY id DESC LIMIT ?')
      .all(safeLimit);
    return rows.map((r) => this.mapRejected(r));
  }

  public getConfig(deviceId: string): ThresholdConfig {
    const row = this.db
      .prepare('SELECT * FROM device_config WHERE device_id = ?')
      .get(deviceId);

    if (!row) {
      const now = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO device_config (device_id, sensor_height_cm, warning_cm, danger_cm, updated_at)
           VALUES (?, 200, 100, 150, ?)`
        )
        .run(deviceId, now);
      return {
        device_id: deviceId,
        sensor_height_cm: 200,
        warning_cm: 100,
        danger_cm: 150,
        updated_at: now,
      };
    }

    return {
      device_id: String(row.device_id),
      sensor_height_cm: Number(row.sensor_height_cm),
      warning_cm: Number(row.warning_cm),
      danger_cm: Number(row.danger_cm),
      updated_at: String(row.updated_at),
    };
  }

  public saveConfig(
    deviceId: string,
    sensorHeightCm: number,
    warningCm: number,
    dangerCm: number,
    updatedAt: string
  ): ThresholdConfig {
    this.db
      .prepare(
        `INSERT INTO device_config (device_id, sensor_height_cm, warning_cm, danger_cm, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(device_id) DO UPDATE SET
           sensor_height_cm = excluded.sensor_height_cm,
           warning_cm = excluded.warning_cm,
           danger_cm = excluded.danger_cm,
           updated_at = excluded.updated_at`
      )
      .run(deviceId, sensorHeightCm, warningCm, dangerCm, updatedAt);

    return this.getConfig(deviceId);
  }

  public getCounts(deviceId: string): {
    total_readings: number;
    rejected_count: number;
    commands_count: number;
  } {
    const readings = this.db
      .prepare('SELECT COUNT(*) as cnt FROM readings WHERE device_id = ?')
      .get(deviceId);
    const rejected = this.db
      .prepare('SELECT COUNT(*) as cnt FROM rejected_payloads')
      .get();
    const commands = this.db
      .prepare('SELECT COUNT(*) as cnt FROM commands WHERE device_id = ?')
      .get(deviceId);

    return {
      total_readings: Number(readings?.cnt ?? 0),
      rejected_count: Number(rejected?.cnt ?? 0),
      commands_count: Number(commands?.cnt ?? 0),
    };
  }

  public close(): void {
    this.db.close();
  }

  private mapReading(row: Record<string, unknown>): ReadingRecord {
    return {
      id: Number(row.id),
      device_id: String(row.device_id),
      msg_id: String(row.msg_id),
      seq: Number(row.seq),
      device_timestamp: row.device_timestamp ? String(row.device_timestamp) : null,
      received_at: String(row.received_at),
      distance_cm: Number(row.distance_cm),
      water_level_cm: Number(row.water_level_cm),
      water_level_pct: Number(row.water_level_pct),
      sensor_height_cm: Number(row.sensor_height_cm),
      mode: String(row.mode) as ControlMode,
      gate_angle: Number(row.gate_angle),
      buzzer_active: Number(row.buzzer_active) === 1,
      buzzer_muted: Number(row.buzzer_muted) === 1,
      alert_level: String(row.alert_level) as AlertLevel,
      rssi_dbm: row.rssi_dbm !== null && row.rssi_dbm !== undefined ? Number(row.rssi_dbm) : null,
    };
  }

  private mapCommand(row: Record<string, unknown>): CommandRecord {
    return {
      id: Number(row.id),
      command_id: String(row.command_id),
      device_id: String(row.device_id),
      action: String(row.action),
      payload_json: String(row.payload_json),
      status: String(row.status) as CommandStatus,
      ack_detail: row.ack_detail ? String(row.ack_detail) : null,
      created_at: String(row.created_at),
      acked_at: row.acked_at ? String(row.acked_at) : null,
    };
  }

  private mapRejected(row: Record<string, unknown>): RejectedPayloadRecord {
    return {
      id: Number(row.id),
      topic: String(row.topic),
      raw_payload: String(row.raw_payload),
      reason: String(row.reason),
      received_at: String(row.received_at),
    };
  }
}
