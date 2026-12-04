import { z } from 'zod';

export const telemetryPayloadSchema = z.object({
  schema_version: z.string().min(1).max(16).default('1.0'),
  device_id: z.string().min(2).max(64).regex(/^[a-zA-Z0-9_-]+$/),
  msg_id: z.string().min(2).max(96),
  seq: z.number().int().nonnegative(),
  timestamp: z.string().datetime({ offset: true }).optional(),
  uptime_ms: z.number().int().nonnegative().optional(),
  metrics: z.object({
    distance_cm: z.number().min(0).max(500),
    water_level_cm: z.number().min(0).max(500),
    water_level_pct: z.number().min(0).max(100),
    sensor_height_cm: z.number().min(50).max(500),
  }),
  actuator: z.object({
    mode: z.enum(['AUTO', 'MANUAL']),
    gate_angle: z.number().int().min(0).max(90),
    buzzer_active: z.boolean(),
    buzzer_muted: z.boolean(),
  }),
  thresholds: z
    .object({
      warning_cm: z.number().positive(),
      danger_cm: z.number().positive(),
    })
    .optional(),
  alert_level: z.enum(['SAFE', 'WARNING', 'DANGER']),
  rssi_dbm: z.number().int().min(-120).max(0).optional(),
});

export const ackPayloadSchema = z.object({
  schema_version: z.string().optional(),
  device_id: z.string().min(2).max(64),
  command_id: z.string().min(2).max(96),
  applied: z.boolean(),
  detail: z.string().max(256).optional(),
  mode: z.enum(['AUTO', 'MANUAL']).optional(),
  gate_angle: z.number().int().min(0).max(90).optional(),
  timestamp: z.string().optional(),
});

export const statusPayloadSchema = z.object({
  device_id: z.string().min(2).max(64),
  status: z.enum(['online', 'offline']),
});

export const commandRequestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('SET_MODE'),
    mode: z.enum(['AUTO', 'MANUAL']),
    gate_angle: z.number().int().min(0).max(90).optional(),
  }),
  z.object({
    action: z.literal('SET_GATE'),
    gate_angle: z.number().int().min(0).max(90),
  }),
  z.object({
    action: z.literal('MUTE_BUZZER'),
    muted: z.boolean(),
  }),
]);

export const thresholdConfigSchema = z
  .object({
    sensor_height_cm: z.number().min(50).max(400),
    warning_cm: z.number().min(5).max(390),
    danger_cm: z.number().min(10).max(400),
  })
  .refine((data) => data.warning_cm < data.danger_cm, {
    message: 'Ambang batas WASPADA harus lebih kecil daripada BAHAYA',
    path: ['warning_cm'],
  })
  .refine((data) => data.danger_cm <= data.sensor_height_cm, {
    message: 'Ambang batas BAHAYA tidak boleh melebihi tinggi sensor',
    path: ['danger_cm'],
  });
