export type AlertLevel = 'SAFE' | 'WARNING' | 'DANGER';
export type ControlMode = 'AUTO' | 'MANUAL';
export type ConnectionStatus = 'online' | 'delayed' | 'offline';
export type CommandStatus = 'PENDING' | 'APPLIED' | 'FAILED';

export interface TelemetryPayload {
  schema_version: string;
  device_id: string;
  msg_id: string;
  seq: number;
  timestamp?: string;
  uptime_ms?: number;
  metrics: {
    distance_cm: number;
    water_level_cm: number;
    water_level_pct: number;
    sensor_height_cm: number;
  };
  actuator: {
    mode: ControlMode;
    gate_angle: number;
    buzzer_active: boolean;
    buzzer_muted: boolean;
  };
  thresholds?: {
    warning_cm: number;
    danger_cm: number;
  };
  alert_level: AlertLevel;
  rssi_dbm?: number;
}

export interface ReadingRecord {
  id: number;
  device_id: string;
  msg_id: string;
  seq: number;
  device_timestamp: string | null;
  received_at: string;
  distance_cm: number;
  water_level_cm: number;
  water_level_pct: number;
  sensor_height_cm: number;
  mode: ControlMode;
  gate_angle: number;
  buzzer_active: boolean;
  buzzer_muted: boolean;
  alert_level: AlertLevel;
  rssi_dbm: number | null;
}

export interface ThresholdConfig {
  device_id: string;
  sensor_height_cm: number;
  warning_cm: number;
  danger_cm: number;
  updated_at: string;
}

export interface CommandRecord {
  id: number;
  command_id: string;
  device_id: string;
  action: string;
  payload_json: string;
  status: CommandStatus;
  ack_detail: string | null;
  created_at: string;
  acked_at: string | null;
}

export interface RejectedPayloadRecord {
  id: number;
  topic: string;
  raw_payload: string;
  reason: string;
  received_at: string;
}

export interface DeviceSnapshot {
  device_id: string;
  connection_status: ConnectionStatus;
  mqtt_broker_connected: boolean;
  last_seen_at: string | null;
  freshness_sec: number | null;
  latest_reading: ReadingRecord | null;
  config: ThresholdConfig;
  stats: {
    total_readings: number;
    duplicate_ignored: number;
    rejected_count: number;
    commands_count: number;
  };
}

export type WsMessage =
  | { type: 'snapshot'; data: DeviceSnapshot }
  | { type: 'telemetry'; data: { reading: ReadingRecord; snapshot: DeviceSnapshot } }
  | { type: 'connection'; data: DeviceSnapshot }
  | { type: 'command_update'; data: { command: CommandRecord; snapshot: DeviceSnapshot } }
  | { type: 'config_update'; data: { config: ThresholdConfig; snapshot: DeviceSnapshot } }
  | { type: 'rejected_payload'; data: { rejected: RejectedPayloadRecord; snapshot: DeviceSnapshot } };
