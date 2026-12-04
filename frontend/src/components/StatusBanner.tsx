import { Activity, AlertTriangle, Clock, Radio, Wifi, WifiOff } from 'lucide-react';
import type { ConnectionStatus, DeviceSnapshot } from '../types';

interface Props {
  snapshot: DeviceSnapshot | null;
  wsConnected: boolean;
  liveFreshnessSec: number | null;
}

const STATUS_META: Record<
  ConnectionStatus,
  { label: string; desc: string; className: string }
> = {
  online: {
    label: 'ONLINE',
    desc: 'Data sensor aktif & segar',
    className: 'badge-online',
  },
  delayed: {
    label: 'DELAYED / DEGRADED',
    desc: 'Pembaruan melambat (>10 detik)',
    className: 'badge-delayed',
  },
  offline: {
    label: 'OFFLINE',
    desc: 'Tidak ada telemetri baru (>25 detik)',
    className: 'badge-offline',
  },
};

function formatFreshness(sec: number | null): string {
  if (sec === null) return 'Belum ada data masuk';
  if (sec < 2) return 'Baru saja diperbarui';
  if (sec < 60) return `Diperbarui ${sec} detik lalu`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return `Diperbarui ${min} mnt ${rem} dtk lalu`;
}

export function StatusBanner({ snapshot, wsConnected, liveFreshnessSec }: Props) {
  const status: ConnectionStatus = snapshot?.connection_status ?? 'offline';
  const meta = STATUS_META[status];

  return (
    <header className="topbar">
      <div className="brand-block">
        <div className="brand-icon">
          <Activity size={22} />
        </div>
        <div>
          <h1>Smart Dam &amp; Floodgate Monitor</h1>
          <p className="subtitle">
            Purwarupa Pemantauan Tinggi Air &amp; Kendali Pintu Air Bendungan &bull; Node{' '}
            <code>{snapshot?.device_id ?? 'dam-node-01'}</code>
          </p>
        </div>
      </div>

      <div className="status-strip">
        <div className={`conn-pill ${meta.className}`} title={meta.desc}>
          <span className="pulse-dot" />
          {status === 'online' ? (
            <Wifi size={15} />
          ) : status === 'delayed' ? (
            <AlertTriangle size={15} />
          ) : (
            <WifiOff size={15} />
          )}
          <div className="conn-pill-text">
            <strong>{meta.label}</strong>
            <span>{meta.desc}</span>
          </div>
        </div>

        <div className="meta-chip" title="Kesegaran data telemetri terakhir">
          <Clock size={15} />
          <span>{formatFreshness(liveFreshnessSec)}</span>
        </div>

        <div className="infra-chips">
          <span className={`mini-chip ${wsConnected ? 'chip-ok' : 'chip-err'}`}>
            <Radio size={12} /> WS: {wsConnected ? 'Terhubung' : 'Reconnect...'}
          </span>
          <span
            className={`mini-chip ${snapshot?.mqtt_broker_connected ? 'chip-ok' : 'chip-err'}`}
          >
            MQTT: {snapshot?.mqtt_broker_connected ? 'Aktif' : 'Terputus'}
          </span>
        </div>
      </div>
    </header>
  );
}
