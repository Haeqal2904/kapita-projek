import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ReadingRecord, ThresholdConfig } from '../types';

interface Props {
  readings: ReadingRecord[];
  config: ThresholdConfig;
  rangeMinutes: number | undefined;
  onRangeChange: (minutes: number | undefined) => void;
}

function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function HistoryChart({ readings, config, rangeMinutes, onRangeChange }: Props) {
  const chartData = readings.map((r) => ({
    ...r,
    timeLabel: formatTimeShort(r.received_at),
  }));

  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h2>Grafik Riwayat Ketinggian Air</h2>
          <p className="card-desc">
            Tren perubahan permukaan air secara real-time beserta garis ambang Waspada &amp; Bahaya
          </p>
        </div>
        <div className="segmented">
          <button
            type="button"
            className={rangeMinutes === 15 ? 'active' : ''}
            onClick={() => onRangeChange(15)}
          >
            15 Menit
          </button>
          <button
            type="button"
            className={rangeMinutes === 60 ? 'active' : ''}
            onClick={() => onRangeChange(60)}
          >
            1 Jam
          </button>
          <button
            type="button"
            className={rangeMinutes === undefined ? 'active' : ''}
            onClick={() => onRangeChange(undefined)}
          >
            Semua
          </button>
        </div>
      </div>

      {chartData.length === 0 ? (
        <div className="empty-state">
          Belum ada data riwayat pembacaan. Jalankan simulasi Wokwi (atau simulator CLI) untuk mulai merekam telemetri.
        </div>
      ) : (
        <div className="chart-box">
          <ResponsiveContainer width="100%" height={270}>
            <AreaChart data={chartData} margin={{ top: 14, right: 20, left: 0, bottom: 4 }}>
              <defs>
                <linearGradient id="chartWaterFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#0284c7" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#0284c7" stopOpacity={0.04} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="timeLabel" tick={{ fontSize: 11, fill: '#64748b' }} minTickGap={24} />
              <YAxis
                domain={[0, Math.max(config.sensor_height_cm, 200)]}
                tick={{ fontSize: 11, fill: '#64748b' }}
                unit=" cm"
              />
              <Tooltip
                contentStyle={{
                  background: '#ffffff',
                  border: '1px solid #cbd5e1',
                  borderRadius: '10px',
                  fontSize: '12px',
                }}
                formatter={(value: number, name: string) => {
                  if (name === 'water_level_cm') return [`${value.toFixed(1)} cm`, 'Tinggi Air'];
                  return [value, name];
                }}
                labelFormatter={(label) => `Waktu: ${label}`}
              />
              <ReferenceLine
                y={config.warning_cm}
                stroke="#d97706"
                strokeDasharray="5 4"
                label={{ value: `Waspada (${config.warning_cm}cm)`, position: 'insideTopRight', fill: '#b45309', fontSize: 11 }}
              />
              <ReferenceLine
                y={config.danger_cm}
                stroke="#dc2626"
                strokeDasharray="5 4"
                label={{ value: `Bahaya (${config.danger_cm}cm)`, position: 'insideTopRight', fill: '#b91c1c', fontSize: 11 }}
              />
              <Area
                type="monotone"
                dataKey="water_level_cm"
                stroke="#0284c7"
                strokeWidth={2.5}
                fillOpacity={1}
                fill="url(#chartWaterFill)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
