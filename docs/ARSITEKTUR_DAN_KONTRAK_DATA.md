# Arsitektur Sistem & Kontrak Data

Dokumen ini menjelaskan arsitektur end-to-end **Smart Dam & Floodgate Monitor**, pemisahan antara komponen yang disimulasikan di Wokwi dengan jalur integrasi nyata, kontrak payload JSON, serta mekanisme keamanan dan ketahanan sistem.

---

## 1. Arsitektur End-to-End

```mermaid
flowchart LR
    subgraph Wokwi["Lapisan Edge (Simulasi Hardware di Wokwi)"]
        HCSR["HC-SR04<br/>Sensor Jarak Air"] --> ESP["ESP32 DevKitC v4<br/>(sketch.ino)"]
        BTN["2x Push Button<br/>(Offline / Bad Payload)"] --> ESP
        ESP --> SERVO["Servo Motor<br/>Pintu Air 0°-90°"]
        ESP --> BUZ["Buzzer & 3x LED<br/>(Aman/Waspada/Bahaya)"]
    end

    subgraph Broker["Transport Pub/Sub"]
        MQTT["MQTT Broker<br/>(broker.emqx.io / TLS Cloud)"]
    end

    subgraph Backend["Lapisan Backend (Node.js + Express + TS)"]
        BRIDGE["MqttBridge<br/>(Subscribe/Publish)"]
        VAL["Validator Skema (Zod)<br/>& Deduplikasi msg_id"]
        SVC["DamMonitoringService<br/>(Heartbeat & State Machine)"]
        DB[("SQLite<br/>readings, commands,<br/>rejected_payloads, config")]
        API["REST API + X-API-Key<br/>& WebSocket Server (/ws)"]
    end

    subgraph UI["Lapisan Presentasi (React + Vite)"]
        DASH["Dashboard UI/UX<br/>DamVisualizer, Chart,<br/>ControlPanel, Audit Log"]
    end

    ESP -- "MQTT: telemetry, ack, status(LWT)" --> MQTT
    MQTT -- "MQTT: cmd, config" --> ESP
    MQTT <--> BRIDGE
    BRIDGE --> VAL --> SVC --> DB
    SVC --> API
    API -- "WebSocket Push (Real-Time)" --> DASH
    DASH -- "REST API (X-API-Key)" --> API
```

---

## 2. Komponen yang Disimulasikan vs Jalur Nyata

Sesuai ketentuan tugas terkait penggunaan simulator sensor:

| Lapisan / Komponen | Status | Penjelasan Teknis |
|---|---|---|
| **Sensor Ultrasonik (`HC-SR04`)** | **Disimulasikan di Wokwi** | Pembacaan jarak pantulan gelombang ultrasonik (`TRIG`/`ECHO`) dihasilkan oleh model simulator hardware Wokwi melalui slider jarak interaktif. |
| **Aktuator (`Servo`, `Buzzer`, `LED`) & `ESP32`** | **Disimulasikan di Wokwi** | Firmware C++/Arduino (`sketch.ino`) benar-benar dikompilasi dan dieksekusi pada emulator CPU ESP32 Wokwi, menggerakkan servo dan LED secara visual. |
| **Koneksi WiFi & Protokol MQTT** | **Nyata (Real Network)** | ESP32 Wokwi benar-benar terhubung ke internet (`Wokwi-GUEST`) dan bertukar paket MQTT nyata dengan broker (`broker.emqx.io` / broker TLS). |
| **Backend, Validator Zod, & SQLite** | **Nyata (Lokal)** | Backend Node.js menerima paket MQTT asli, memvalidasi skema JSON, melakukan deduplikasi, dan menyimpan riwayat secara persisten di SQLite. |
| **WebSocket, REST API, & React UI** | **Nyata (Real-Time)** | Pembaruan grafik, visualisasi bendungan, indikator kesegaran data, dan perintah kontrol dua arah ke servo Wokwi berjalan secara nyata. |

---

## 3. Pemetaan Topik MQTT

Basis topik menggunakan namespace unik: `smartdam/<MQTT_NAMESPACE>` (default: `smartdam/smartdam-bendungan-01`).

| Topik | Arah | QoS / Retain | Fungsi |
|---|---|---|---|
| `.../telemetry` | ESP32 → Backend | QoS 0/1 | Pengiriman data sensor & status aktuator berkala (setiap 3 detik) |
| `.../status` | ESP32 → Backend | QoS 1, Retain | Status `online` dan *Last Will and Testament (LWT)* `offline` |
| `.../cmd` | Backend → ESP32 | QoS 1 | Perintah kontrol operator (`SET_MODE`, `SET_GATE`, `MUTE_BUZZER`) |
| `.../config` | Backend → ESP32 | QoS 1 | Pembaruan ambang batas (`sensor_height_cm`, `warning_cm`, `danger_cm`) |
| `.../ack` | ESP32 → Backend | QoS 0/1 | Konfirmasi eksekusi perintah/konfigurasi oleh edge ESP32 |

---

## 4. Kontrak Payload JSON

### 4.1 Telemetry (`.../telemetry`)
```json
{
  "schema_version": "1.0",
  "device_id": "dam-node-01",
  "msg_id": "dam-node-01-42",
  "seq": 42,
  "timestamp": "2026-12-02T16:10:00Z",
  "uptime_ms": 126000,
  "metrics": {
    "distance_cm": 75.0,
    "water_level_cm": 125.0,
    "water_level_pct": 62.5,
    "sensor_height_cm": 200.0
  },
  "actuator": {
    "mode": "AUTO",
    "gate_angle": 45,
    "buzzer_active": false,
    "buzzer_muted": false
  },
  "thresholds": {
    "warning_cm": 100.0,
    "danger_cm": 150.0
  },
  "alert_level": "WARNING",
  "rssi_dbm": -48
}
```

### 4.2 Perintah Kontrol (`.../cmd`)
```json
{
  "schema_version": "1.0",
  "command_id": "cmd-a1b2c3d4",
  "device_id": "dam-node-01",
  "action": "SET_GATE",
  "gate_angle": 90,
  "issued_at": "2026-12-02T16:11:02.120Z"
}
```
Aksi yang didukung:
- `SET_MODE`: `{ "action": "SET_MODE", "mode": "AUTO" | "MANUAL", "gate_angle"?: 0..90 }`
- `SET_GATE`: `{ "action": "SET_GATE", "gate_angle": 0..90 }` *(otomatis beralih ke mode `MANUAL`)*
- `MUTE_BUZZER`: `{ "action": "MUTE_BUZZER", "muted": true | false }`

### 4.3 Konfigurasi Ambang Batas (`.../config`)
```json
{
  "schema_version": "1.0",
  "command_id": "cfg-9f8e7d6c",
  "device_id": "dam-node-01",
  "sensor_height_cm": 200,
  "warning_cm": 90,
  "danger_cm": 145,
  "issued_at": "2026-12-02T16:12:00.000Z"
}
```
Aturan validasi: `50 <= sensor_height_cm <= 400`, `0 < warning_cm < danger_cm <= sensor_height_cm`.

### 4.4 Acknowledgment (`.../ack`)
```json
{
  "schema_version": "1.0",
  "device_id": "dam-node-01",
  "command_id": "cmd-a1b2c3d4",
  "applied": true,
  "detail": "Sudut pintu air diperbarui (mode MANUAL)",
  "mode": "MANUAL",
  "gate_angle": 90,
  "timestamp": "2026-12-02T16:11:02Z"
}
```

---

## 5. Manajemen State, Kesegaran Data & Keamanan Dasar

1. **Anti-Duplikasi End-to-End**:
   - Di SQLite: constraint `UNIQUE(device_id, msg_id)` dengan `INSERT OR IGNORE`.
   - Di React UI: filter deduplikasi `prev.some(item => item.msg_id === incoming.msg_id)` saat frame WebSocket diterima.
2. **State Machine Status Koneksi & Kesegaran Data**:
   - `online`: telemetri terakhir `< 10 detik` (`DELAYED_AFTER_SEC`).
   - `delayed`: telemetri terakhir `10–24 detik` (menandakan data mulai basi / koneksi terdegradasi).
   - `offline`: telemetri terakhir `>= 25 detik` (`OFFLINE_AFTER_SEC`) atau broker mengirimkan pesan LWT `offline`.
3. **Keamanan Dasar**:
   - Pemisahan konfigurasi & kredensial via `.env` (`.env` diabaikan oleh Git, hanya `.env.example` yang di-commit).
   - Otorisasi endpoint mutasi (`POST /api/commands`, `PUT /api/config/thresholds`, endpoint uji) memakai header `X-API-Key`.
   - Validasi skema ketat menggunakan **Zod** untuk mencegah data corrupt/injeksi tipe data.
   - Proteksi HTTP header (`helmet`), CORS whitelist, rate limiting endpoint tulis (40 req/menit/IP), serta dukungan `mqtts://` (TLS + username/password) melalui konfigurasi lingkungan.
   - **Fail-safe di Edge**: saat jaringan/MQTT terputus, ESP32 tetap mengevaluasi ambang batas dan membuka pintu air secara lokal.
