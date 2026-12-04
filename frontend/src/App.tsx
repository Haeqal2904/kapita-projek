import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchCommands,
  fetchReadings,
  fetchRejected,
  fetchState,
  getWsUrl,
  injectDuplicatePayloadTest,
  injectInvalidPayloadTest,
  sendControlCommand,
  updateThresholdConfig,
} from './api';
import { ControlPanel } from './components/ControlPanel';
import { DamVisualizer } from './components/DamVisualizer';
import { EventLogsPanel } from './components/EventLogsPanel';
import { HistoryChart } from './components/HistoryChart';
import { StatusBanner } from './components/StatusBanner';
import { ThresholdPanel } from './components/ThresholdPanel';
import type {
  CommandRecord,
  ControlMode,
  DeviceSnapshot,
  ReadingRecord,
  RejectedPayloadRecord,
  WsMessage,
} from './types';

interface Toast {
  id: number;
  kind: 'success' | 'error' | 'info';
  message: string;
}

const DEFAULT_API_KEY = import.meta.env.VITE_DEFAULT_API_KEY || 'dam-secret-key-2026';

export function App() {
  const [snapshot, setSnapshot] = useState<DeviceSnapshot | null>(null);
  const [readings, setReadings] = useState<ReadingRecord[]>([]);
  const [commands, setCommands] = useState<CommandRecord[]>([]);
  const [rejected, setRejected] = useState<RejectedPayloadRecord[]>([]);
  const [rangeMinutes, setRangeMinutes] = useState<number | undefined>(60);
  const [wsConnected, setWsConnected] = useState(false);
  const [apiKey, setApiKey] = useState<string>(DEFAULT_API_KEY);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((kind: Toast['kind'], message: string) => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), kind, message });
    toastTimer.current = window.setTimeout(() => setToast(null), 4500);
  }, []);

  // Muat data awal & saat filter rentang waktu grafik diubah
  const hydrateAll = useCallback(
    async (minutes: number | undefined) => {
      try {
        const [st, rds, cmds, rejs] = await Promise.all([
          fetchState(),
          fetchReadings(150, minutes),
          fetchCommands(50),
          fetchRejected(50),
        ]);
        setSnapshot(st);
        setReadings(rds);
        setCommands(cmds);
        setRejected(rejs);
      } catch (err) {
        showToast(
          'error',
          err instanceof Error ? err.message : 'Gagal terhubung ke server backend'
        );
      }
    },
    [showToast]
  );

  useEffect(() => {
    hydrateAll(rangeMinutes);
  }, [hydrateAll, rangeMinutes]);

  // Timer 1 detik untuk indikator kesegaran data secara live
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Koneksi WebSocket dengan auto-reconnect & deduplikasi state
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let closedByUnmount = false;

    const connect = () => {
      if (closedByUnmount) return;
      ws = new WebSocket(getWsUrl());

      ws.onopen = () => {
        setWsConnected(true);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as WsMessage;
          if (msg.type === 'snapshot' || msg.type === 'connection') {
            setSnapshot(msg.data);
          } else if (msg.type === 'telemetry') {
            setSnapshot(msg.data.snapshot);
            setReadings((prev) => {
              // Deduplikasi state UI berdasarkan msg_id
              if (prev.some((item) => item.msg_id === msg.data.reading.msg_id)) {
                return prev;
              }
              return [...prev, msg.data.reading].slice(-200);
            });
          } else if (msg.type === 'command_update') {
            setSnapshot(msg.data.snapshot);
            setCommands((prev) => {
              const exists = prev.some((c) => c.command_id === msg.data.command.command_id);
              if (exists) {
                return prev.map((c) =>
                  c.command_id === msg.data.command.command_id ? msg.data.command : c
                );
              }
              return [msg.data.command, ...prev].slice(0, 60);
            });
            if (msg.data.command.status === 'APPLIED') {
              showToast('success', `ACK ESP32: ${msg.data.command.ack_detail || msg.data.command.action}`);
            }
          } else if (msg.type === 'config_update') {
            setSnapshot(msg.data.snapshot);
          } else if (msg.type === 'rejected_payload') {
            setSnapshot(msg.data.snapshot);
            setRejected((prev) => [msg.data.rejected, ...prev].slice(0, 60));
            showToast('info', `Payload tidak valid ditolak: ${msg.data.rejected.reason}`);
          }
        } catch {
          // Abaikan frame WS tidak valid
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByUnmount) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();

    return () => {
      closedByUnmount = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [showToast]);

  const liveFreshnessSec = snapshot?.last_seen_at
    ? Math.max(0, Math.floor((nowMs - Date.parse(snapshot.last_seen_at)) / 1000))
    : null;

  const handleSendCommand = async (
    payload:
      | { action: 'SET_MODE'; mode: ControlMode; gate_angle?: number }
      | { action: 'SET_GATE'; gate_angle: number }
      | { action: 'MUTE_BUZZER'; muted: boolean }
  ) => {
    setBusy(true);
    try {
      const res = await sendControlCommand(apiKey, payload);
      showToast('success', `${res.message} (${res.command.command_id})`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal mengirim perintah');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveThresholds = async (payload: {
    sensor_height_cm: number;
    warning_cm: number;
    danger_cm: number;
  }) => {
    setBusy(true);
    try {
      const res = await updateThresholdConfig(apiKey, payload);
      showToast('success', res.message);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal memperbarui ambang batas');
    } finally {
      setBusy(false);
    }
  };

  const handleInjectInvalid = async () => {
    setBusy(true);
    try {
      const res = await injectInvalidPayloadTest(apiKey);
      showToast('info', res.message);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal simulasi payload invalid');
    } finally {
      setBusy(false);
    }
  };

  const handleInjectDuplicate = async () => {
    setBusy(true);
    try {
      const res = await injectDuplicatePayloadTest(apiKey);
      setSnapshot(res.snapshot);
      showToast('info', res.message);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal simulasi duplikat');
    } finally {
      setBusy(false);
    }
  };

  const activeConfig = snapshot?.config ?? {
    device_id: 'dam-node-01',
    sensor_height_cm: 200,
    warning_cm: 100,
    danger_cm: 150,
    updated_at: '',
  };

  return (
    <div className="app-shell">
      <StatusBanner
        snapshot={snapshot}
        wsConnected={wsConnected}
        liveFreshnessSec={liveFreshnessSec}
      />

      {toast && (
        <div className={`toast toast-${toast.kind}`} role="status">
          {toast.message}
        </div>
      )}

      <main className="main-content">
        <div className="hero-grid">
          <DamVisualizer snapshot={snapshot} />

          <div className="side-stack">
            <ControlPanel
              snapshot={snapshot}
              apiKey={apiKey}
              onApiKeyChange={setApiKey}
              onSendCommand={handleSendCommand}
              onInjectInvalid={handleInjectInvalid}
              onInjectDuplicate={handleInjectDuplicate}
              busy={busy}
            />
            <ThresholdPanel
              config={activeConfig}
              onSave={handleSaveThresholds}
              busy={busy}
            />
          </div>
        </div>

        <HistoryChart
          readings={readings}
          config={activeConfig}
          rangeMinutes={rangeMinutes}
          onRangeChange={setRangeMinutes}
        />

        <EventLogsPanel
          readings={readings}
          commands={commands}
          rejected={rejected}
          snapshot={snapshot}
        />
      </main>
    </div>
  );
}

export default App;
