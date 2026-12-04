import { useEffect, useState } from 'react';
import { BellOff, BellRing, Eye, EyeOff, KeyRound, Send, Sliders, Wrench } from 'lucide-react';
import type { ControlMode, DeviceSnapshot } from '../types';

interface Props {
  snapshot: DeviceSnapshot | null;
  apiKey: string;
  onApiKeyChange: (key: string) => void;
  onSendCommand: (
    payload:
      | { action: 'SET_MODE'; mode: ControlMode; gate_angle?: number }
      | { action: 'SET_GATE'; gate_angle: number }
      | { action: 'MUTE_BUZZER'; muted: boolean }
  ) => Promise<void>;
  onInjectInvalid: () => Promise<void>;
  onInjectDuplicate: () => Promise<void>;
  busy: boolean;
}

export function ControlPanel({
  snapshot,
  apiKey,
  onApiKeyChange,
  onSendCommand,
  onInjectInvalid,
  onInjectDuplicate,
  busy,
}: Props) {
  const reading = snapshot?.latest_reading;
  const currentMode: ControlMode = reading?.mode ?? 'AUTO';
  const currentAngle = reading?.gate_angle ?? 0;
  const buzzerMuted = reading?.buzzer_muted ?? false;

  const [angleDraft, setAngleDraft] = useState<number>(currentAngle);
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    setAngleDraft(currentAngle);
  }, [currentAngle]);

  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h2>Kendali Pintu Air &amp; Keamanan</h2>
          <p className="card-desc">
            Kirim perintah real-time ke ESP32 Wokwi dengan otorisasi <code>X-API-Key</code>
          </p>
        </div>
        <Sliders size={18} className="muted-icon" />
      </div>

      {/* Keamanan Dasar: Input API Key */}
      <div className="auth-box">
        <label htmlFor="api-key-input" className="field-label">
          <KeyRound size={13} /> Kunci Otorisasi Kontrol (<code>X-API-Key</code>)
        </label>
        <div className="key-input-row">
          <input
            id="api-key-input"
            type={showKey ? 'text' : 'password'}
            value={apiKey}
            onChange={(e) => onApiKeyChange(e.target.value)}
            placeholder="Masukkan API Key backend..."
          />
          <button
            type="button"
            className="btn-icon"
            onClick={() => setShowKey((s) => !s)}
            title={showKey ? 'Sembunyikan kunci' : 'Tampilkan kunci'}
          >
            {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        </div>
        <span className="helper-text">
          Kosongkan / ubah kunci untuk menguji penolakan <code>401 Unauthorized</code>.
        </span>
      </div>

      {/* Pilihan Mode Auto / Manual */}
      <div className="control-group">
        <div className="field-label">Mode Operasi Pintu Air</div>
        <div className="mode-grid">
          <button
            type="button"
            disabled={busy}
            className={`mode-btn ${currentMode === 'AUTO' ? 'mode-active' : ''}`}
            onClick={() => onSendCommand({ action: 'SET_MODE', mode: 'AUTO' })}
          >
            <strong>AUTO</strong>
            <span>Otomatis ikut ambang batas</span>
          </button>
          <button
            type="button"
            disabled={busy}
            className={`mode-btn ${currentMode === 'MANUAL' ? 'mode-active' : ''}`}
            onClick={() =>
              onSendCommand({ action: 'SET_MODE', mode: 'MANUAL', gate_angle: angleDraft })
            }
          >
            <strong>MANUAL</strong>
            <span>Override penuh oleh operator</span>
          </button>
        </div>
      </div>

      {/* Preset & Slider Sudut Pintu Air */}
      <div className="control-group">
        <div className="label-row">
          <span className="field-label">Sudut Bukaan Pintu Air (Servo)</span>
          <span className="angle-badge">{angleDraft}°</span>
        </div>

        <div className="preset-row">
          {[
            { label: 'Tutup (0°)', angle: 0 },
            { label: 'Setengah (45°)', angle: 45 },
            { label: 'Penuh (90°)', angle: 90 },
          ].map((preset) => (
            <button
              key={preset.angle}
              type="button"
              disabled={busy}
              className={`btn-secondary ${currentMode === 'MANUAL' && currentAngle === preset.angle ? 'preset-selected' : ''}`}
              onClick={() => {
                setAngleDraft(preset.angle);
                onSendCommand({ action: 'SET_GATE', gate_angle: preset.angle });
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="slider-row">
          <input
            type="range"
            min={0}
            max={90}
            step={5}
            value={angleDraft}
            onChange={(e) => setAngleDraft(Number(e.target.value))}
          />
          <button
            type="button"
            disabled={busy}
            className="btn-primary"
            onClick={() => onSendCommand({ action: 'SET_GATE', gate_angle: angleDraft })}
          >
            <Send size={14} /> Terapkan {angleDraft}°
          </button>
        </div>
      </div>

      {/* Kontrol Sirine Buzzer */}
      <div className="control-group">
        <button
          type="button"
          disabled={busy}
          className={`btn-outline full-width ${buzzerMuted ? 'btn-muted-active' : ''}`}
          onClick={() => onSendCommand({ action: 'MUTE_BUZZER', muted: !buzzerMuted })}
        >
          {buzzerMuted ? (
            <>
              <BellRing size={15} /> Aktifkan Kembali Sirine Buzzer
            </>
          ) : (
            <>
              <BellOff size={15} /> Bisukan Sirine Buzzer (Mute)
            </>
          )}
        </button>
      </div>

      {/* Panel Uji Gangguan Cepat untuk Demo */}
      <div className="fault-test-box">
        <div className="field-label">
          <Wrench size={13} /> Simulasi Cepat Uji Ketahanan (Demo)
        </div>
        <div className="fault-btn-row">
          <button type="button" disabled={busy} className="btn-warn" onClick={onInjectInvalid}>
            Uji Payload Invalid
          </button>
          <button type="button" disabled={busy} className="btn-secondary" onClick={onInjectDuplicate}>
            Uji Pesan Duplikat
          </button>
        </div>
      </div>
    </section>
  );
}
