import type {
  CommandRecord,
  DeviceSnapshot,
  ReadingRecord,
  RejectedPayloadRecord,
  ThresholdConfig,
} from './types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.error || `Permintaan gagal (${res.status})`);
  }
  return body as T;
}

export function getWsUrl(): string {
  if (import.meta.env.VITE_WS_URL) return import.meta.env.VITE_WS_URL;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export function fetchState(): Promise<DeviceSnapshot> {
  return requestJson<DeviceSnapshot>('/api/state');
}

export async function fetchReadings(limit = 120, minutes?: number): Promise<ReadingRecord[]> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (minutes) params.set('minutes', String(minutes));
  const data = await requestJson<{ items: ReadingRecord[] }>(`/api/readings?${params.toString()}`);
  return data.items;
}

export async function fetchCommands(limit = 50): Promise<CommandRecord[]> {
  const data = await requestJson<{ items: CommandRecord[] }>(`/api/commands?limit=${limit}`);
  return data.items;
}

export async function fetchRejected(limit = 50): Promise<RejectedPayloadRecord[]> {
  const data = await requestJson<{ items: RejectedPayloadRecord[] }>(`/api/rejected?limit=${limit}`);
  return data.items;
}

export function sendControlCommand(
  apiKey: string,
  payload:
    | { action: 'SET_MODE'; mode: 'AUTO' | 'MANUAL'; gate_angle?: number }
    | { action: 'SET_GATE'; gate_angle: number }
    | { action: 'MUTE_BUZZER'; muted: boolean }
): Promise<{ message: string; command: CommandRecord }> {
  return requestJson('/api/commands', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': apiKey,
    },
    body: JSON.stringify(payload),
  });
}

export function updateThresholdConfig(
  apiKey: string,
  payload: { sensor_height_cm: number; warning_cm: number; danger_cm: number }
): Promise<{ message: string; config: ThresholdConfig; command: CommandRecord }> {
  return requestJson('/api/config/thresholds', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': apiKey,
    },
    body: JSON.stringify(payload),
  });
}

export function injectInvalidPayloadTest(
  apiKey: string
): Promise<{ message: string; rejected: RejectedPayloadRecord }> {
  return requestJson('/api/test/inject-invalid', {
    method: 'POST',
    headers: { 'X-API-Key': apiKey },
  });
}

export function injectDuplicatePayloadTest(
  apiKey: string
): Promise<{ message: string; duplicate_ignored: boolean; snapshot: DeviceSnapshot }> {
  return requestJson('/api/test/inject-duplicate', {
    method: 'POST',
    headers: { 'X-API-Key': apiKey },
  });
}
