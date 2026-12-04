import { useEffect, useState, type FormEvent } from 'react';
import { Save, Settings2 } from 'lucide-react';
import type { ThresholdConfig } from '../types';

interface Props {
  config: ThresholdConfig;
  onSave: (payload: {
    sensor_height_cm: number;
    warning_cm: number;
    danger_cm: number;
  }) => Promise<void>;
  busy: boolean;
}

export function ThresholdPanel({ config, onSave, busy }: Props) {
  const [sensorHeight, setSensorHeight] = useState(String(config.sensor_height_cm));
  const [warningCm, setWarningCm] = useState(String(config.warning_cm));
  const [dangerCm, setDangerCm] = useState(String(config.danger_cm));
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    setSensorHeight(String(config.sensor_height_cm));
    setWarningCm(String(config.warning_cm));
    setDangerCm(String(config.danger_cm));
  }, [config.sensor_height_cm, config.warning_cm, config.danger_cm]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    const h = Number(sensorHeight);
    const w = Number(warningCm);
    const d = Number(dangerCm);

    if (!Number.isFinite(h) || !Number.isFinite(w) || !Number.isFinite(d)) {
      setLocalError('Semua nilai harus berupa angka valid.');
      return;
    }
    if (h < 50 || h > 400) {
      setLocalError('Tinggi sensor harus di antara 50–400 cm.');
      return;
    }
    if (w <= 0 || w >= d) {
      setLocalError('Ambang batas WASPADA harus lebih kecil dari BAHAYA.');
      return;
    }
    if (d > h) {
      setLocalError('Ambang batas BAHAYA tidak boleh melebihi tinggi sensor.');
      return;
    }

    await onSave({ sensor_height_cm: h, warning_cm: w, danger_cm: d });
  };

  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h2>Konfigurasi Ambang Batas</h2>
          <p className="card-desc">
            Disimpan di database backend dan langsung disinkronkan ke ESP32 via MQTT
          </p>
        </div>
        <Settings2 size={18} className="muted-icon" />
      </div>

      <form onSubmit={handleSubmit} className="threshold-form">
        <div className="input-grid-3">
          <div className="input-field">
            <label htmlFor="sensor-height">Tinggi Sensor (cm)</label>
            <input
              id="sensor-height"
              type="number"
              min={50}
              max={400}
              step={1}
              value={sensorHeight}
              onChange={(e) => setSensorHeight(e.target.value)}
            />
          </div>
          <div className="input-field">
            <label htmlFor="warn-cm">Batas Waspada (cm)</label>
            <input
              id="warn-cm"
              type="number"
              min={5}
              max={390}
              step={1}
              value={warningCm}
              onChange={(e) => setWarningCm(e.target.value)}
            />
          </div>
          <div className="input-field">
            <label htmlFor="danger-cm">Batas Bahaya (cm)</label>
            <input
              id="danger-cm"
              type="number"
              min={10}
              max={400}
              step={1}
              value={dangerCm}
              onChange={(e) => setDangerCm(e.target.value)}
            />
          </div>
        </div>

        {localError && <div className="form-error">{localError}</div>}

        <button type="submit" disabled={busy} className="btn-primary full-width">
          <Save size={15} /> Simpan &amp; Sinkron ke ESP32
        </button>
      </form>
    </section>
  );
}
