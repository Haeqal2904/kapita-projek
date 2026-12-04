import { Bell, BellOff, Gauge, Radar, ShieldAlert, ShieldCheck, Waves } from 'lucide-react';
import type { AlertLevel, DeviceSnapshot } from '../types';

interface Props {
  snapshot: DeviceSnapshot | null;
}

const ALERT_META: Record<
  AlertLevel,
  { label: string; color: string; waterTop: string; waterBottom: string; badgeClass: string }
> = {
  SAFE: {
    label: 'AMAN',
    color: '#059669',
    waterTop: '#38bdf8',
    waterBottom: '#0284c7',
    badgeClass: 'alert-safe',
  },
  WARNING: {
    label: 'WASPADA',
    color: '#d97706',
    waterTop: '#fbbf24',
    waterBottom: '#d97706',
    badgeClass: 'alert-warning',
  },
  DANGER: {
    label: 'BAHAYA',
    color: '#dc2626',
    waterTop: '#f87171',
    waterBottom: '#dc2626',
    badgeClass: 'alert-danger',
  },
};

export function DamVisualizer({ snapshot }: Props) {
  const reading = snapshot?.latest_reading ?? null;
  const config = snapshot?.config ?? {
    device_id: 'dam-node-01',
    sensor_height_cm: 200,
    warning_cm: 100,
    danger_cm: 150,
    updated_at: '',
  };

  const sensorHeight = reading?.sensor_height_cm ?? config.sensor_height_cm;
  const waterLevel = reading?.water_level_cm ?? 0;
  const waterPct = Math.max(0, Math.min(100, (waterLevel / sensorHeight) * 100));
  const gateAngle = reading?.gate_angle ?? 0;
  const alertLevel: AlertLevel = reading?.alert_level ?? 'SAFE';
  const meta = ALERT_META[alertLevel];

  // Koordinat basin SVG: y=44 (atas / posisi sensor) hingga y=204 (dasar bendungan), tinggi 160px
  const basinTop = 44;
  const basinBottom = 204;
  const basinHeight = basinBottom - basinTop;

  const waterHeightPx = (waterPct / 100) * basinHeight;
  const waterY = basinBottom - waterHeightPx;

  const warnY = basinBottom - Math.min(1, config.warning_cm / sensorHeight) * basinHeight;
  const dangerY = basinBottom - Math.min(1, config.danger_cm / sensorHeight) * basinHeight;

  // Sudut visual pintu air: 0° vertikal tertutup, 90° terangkat terbuka horizontal
  const gateRotation = -gateAngle;

  return (
    <section className="card visualizer-card">
      <div className="card-header">
        <div>
          <h2>Visualisasi Bendungan &amp; Pintu Air</h2>
          <p className="card-desc">
            Penampang real-time ketinggian air, garis ambang batas, dan bukaan servo pintu air
          </p>
        </div>
        <span className={`alert-pill ${meta.badgeClass}`}>
          {alertLevel === 'SAFE' ? <ShieldCheck size={15} /> : <ShieldAlert size={15} />}
          STATUS: {reading ? meta.label : 'MENUNGGU DATA'}
        </span>
      </div>

      <div className="dam-svg-wrap">
        <svg viewBox="0 0 540 240" className="dam-svg" role="img" aria-label="Visualisasi Tinggi Air Bendungan">
          <defs>
            <linearGradient id="waterGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={meta.waterTop} stopOpacity="0.88" />
              <stop offset="100%" stopColor={meta.waterBottom} stopOpacity="0.96" />
            </linearGradient>
            <clipPath id="reservoirClip">
              <rect x="44" y={basinTop} width="268" height={basinHeight} rx="4" />
            </clipPath>
          </defs>

          {/* Latar langit / ruang */}
          <rect x="0" y="0" width="540" height="240" fill="#f8fafc" rx="12" />

          {/* Ruang reservoir kiri */}
          <rect x="44" y={basinTop} width="268" height={basinHeight} fill="#e2e8f0" rx="4" />

          {/* Air di dalam reservoir */}
          <g clipPath="url(#reservoirClip)">
            <rect
              x="44"
              y={waterY}
              width="268"
              height={waterHeightPx + 10}
              fill="url(#waterGrad)"
              className="water-rect"
            />
            {waterHeightPx > 4 && (
              <path
                d={`M 44 ${waterY} Q 110 ${waterY - 6} 178 ${waterY} T 312 ${waterY}`}
                fill="none"
                stroke="#ffffff"
                strokeOpacity="0.65"
                strokeWidth="2.5"
                className="water-wave"
              />
            )}
          </g>

          {/* Sensor Ultrasonik HC-SR04 di bagian atas */}
          <rect x="136" y="12" width="84" height="22" rx="5" fill="#1e293b" />
          <circle cx="158" cy="23" r="6" fill="#94a3b8" stroke="#cbd5e1" strokeWidth="1.5" />
          <circle cx="198" cy="23" r="6" fill="#94a3b8" stroke="#cbd5e1" strokeWidth="1.5" />
          <text x="178" y="9" textAnchor="middle" fontSize="9.5" fill="#475569" fontWeight="600">
            HC-SR04 ({sensorHeight} cm)
          </text>

          {/* Garis sinar jarak dari sensor ke permukaan air */}
          {reading && (
            <>
              <line
                x1="178"
                y1="34"
                x2="178"
                y2={Math.max(46, waterY)}
                stroke="#0f172a"
                strokeDasharray="3 3"
                strokeWidth="1.4"
              />
              <rect x="184" y={Math.max(44, (34 + waterY) / 2 - 9)} width="72" height="18" rx="4" fill="#ffffff" stroke="#cbd5e1" />
              <text
                x="220"
                y={Math.max(56, (34 + waterY) / 2 + 3)}
                textAnchor="middle"
                fontSize="10"
                fill="#0f172a"
                fontWeight="600"
              >
                {reading.distance_cm.toFixed(1)} cm
              </text>
            </>
          )}

          {/* Garis ambang batas BAHAYA */}
          <line x1="44" y1={dangerY} x2="312" y2={dangerY} stroke="#dc2626" strokeDasharray="5 4" strokeWidth="1.6" />
          <text x="50" y={dangerY - 4} fontSize="10" fill="#b91c1c" fontWeight="700">
            BAHAYA ({config.danger_cm} cm)
          </text>

          {/* Garis ambang batas WASPADA */}
          <line x1="44" y1={warnY} x2="312" y2={warnY} stroke="#d97706" strokeDasharray="5 4" strokeWidth="1.6" />
          <text x="50" y={warnY - 4} fontSize="10" fill="#b45309" fontWeight="700">
            WASPADA ({config.warning_cm} cm)
          </text>

          {/* Struktur Dinding Beton Bendungan */}
          <path d="M 28 38 L 44 38 L 44 204 L 312 204 L 312 135 L 336 135 L 336 220 L 28 220 Z" fill="#475569" />
          <rect x="336" y="196" width="184" height="24" fill="#64748b" />

          {/* Engsel Servo + Pintu Air (Berputar sesuai gate_angle 0°-90°) */}
          <g transform={`translate(324, 136) rotate(${gateRotation})`}>
            <rect x="-7" y="0" width="14" height="66" rx="4" fill="#2563eb" stroke="#1e3a8a" strokeWidth="2" />
            <line x1="0" y1="8" x2="0" y2="58" stroke="#93c5fd" strokeWidth="2" strokeDasharray="4 4" />
          </g>
          <circle cx="324" cy="136" r="9" fill="#0f172a" stroke="#60a5fa" strokeWidth="2.5" />

          {/* Animasi Aliran Air Keluar saat Pintu Air Terbuka */}
          {gateAngle > 0 && waterLevel > 10 && (
            <g className="outflow-anim">
              <path
                d={`M 336 184 Q 390 ${186 - gateAngle * 0.12} 495 190`}
                fill="none"
                stroke={meta.waterTop}
                strokeWidth={Math.max(4, Math.round((gateAngle / 90) * 14))}
                strokeLinecap="round"
                strokeOpacity="0.82"
              />
              <text x="425" y="168" textAnchor="middle" fontSize="10.5" fill="#0369a1" fontWeight="700">
                Debit Keluar Aktif ({gateAngle}°)
              </text>
            </g>
          )}

          {/* Label Servo & Status di Sisi Kanan */}
          <rect x="356" y="46" width="162" height="82" rx="10" fill="#ffffff" stroke="#cbd5e1" />
          <text x="370" y="68" fontSize="10.5" fill="#64748b" fontWeight="600">
            BUKAAN PINTU AIR
          </text>
          <text x="370" y="96" fontSize="24" fill="#0f172a" fontWeight="800">
            {gateAngle}°
          </text>
          <text x="424" y="94" fontSize="11" fill="#475569" fontWeight="600">
            ({Math.round((gateAngle / 90) * 100)}%)
          </text>
          <text x="370" y="116" fontSize="10.5" fill="#2563eb" fontWeight="700">
            Mode: {reading?.mode ?? 'AUTO'}
          </text>

          {/* Skala vertikal kiri */}
          <text x="20" y="52" textAnchor="middle" fontSize="9.5" fill="#64748b">{sensorHeight}</text>
          <text x="20" y="128" textAnchor="middle" fontSize="9.5" fill="#64748b">{Math.round(sensorHeight / 2)}</text>
          <text x="20" y="206" textAnchor="middle" fontSize="9.5" fill="#64748b">0</text>
        </svg>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">
            <Waves size={15} /> Ketinggian Air
          </div>
          <div className="kpi-value">
            {reading ? `${reading.water_level_cm.toFixed(1)} cm` : '--'}
          </div>
          <div className="kpi-sub">
            {reading ? `${reading.water_level_pct.toFixed(1)}% dari kapasitas ${sensorHeight} cm` : 'Menunggu telemetri'}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <Gauge size={15} /> Sudut Servo Pintu
          </div>
          <div className="kpi-value">{reading ? `${reading.gate_angle}°` : '--'}</div>
          <div className="kpi-sub">
            Mode kendali: <strong>{reading?.mode ?? 'AUTO'}</strong>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            {reading?.buzzer_active ? <Bell size={15} /> : <BellOff size={15} />} Alarm Sirine
          </div>
          <div className="kpi-value">
            {reading?.buzzer_active ? 'MENYALA' : reading?.buzzer_muted ? 'DIBISUKAN' : 'NONAKTIF'}
          </div>
          <div className="kpi-sub">
            Aktif otomatis saat level &ge; {config.danger_cm} cm
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <Radar size={15} /> Jarak &amp; Telemetri
          </div>
          <div className="kpi-value">
            {reading ? `${reading.distance_cm.toFixed(1)} cm` : '--'}
          </div>
          <div className="kpi-sub">
            Seq #{reading?.seq ?? 0} &bull; RSSI {reading?.rssi_dbm ?? '--'} dBm
          </div>
        </div>
      </div>
    </section>
  );
}
