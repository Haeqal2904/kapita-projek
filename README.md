# Smart Dam & Floodgate Monitor (Purwarupa IoT End-to-End)

Purwarupa sistem terintegrasi pemantauan ketinggian air bendungan dan kendali pintu air yang menghubungkan **node edge ESP32 di Wokwi** (`HC-SR04`, `Servo`, `Buzzer`, `3x LED`, dan `2x Push Button` simulasi gangguan) dengan **Backend Node.js (Express + TypeScript + MQTT + SQLite + WebSocket)** dan **Dashboard Web React (Vite + Recharts)**.

---

## Fitur Utama (Sesuai Rubrik Penilaian)

1. **Antarmuka Pengguna / UI/UX (25%)**
   - Visualisasi SVG bendungan real-time: animasi permukaan air, garis ambang batas *Waspada* & *Bahaya*, jarak sinar sensor `HC-SR04`, dan sudut rotasi pintu air (`0°–90°`).
   - Indikator **status koneksi** (`ONLINE`, `DELAYED / DEGRADED`, `OFFLINE`) dan **kesegaran data live** (*"Diperbarui X detik lalu"*).
   - Alur interaksi lengkap: pemantauan terkini, grafik riwayat dengan filter waktu, tabel riwayat & audit ACK, konfigurasi ambang batas, serta kontrol pintu air (`AUTO / MANUAL`, preset `0°/45°/90°`, slider sudut, dan mute sirine).
2. **Integrasi Sensor, Edge & Backend (30%)**
   - Jalur nyata end-to-end: **Wokwi ESP32 ↔ Broker MQTT ↔ Backend Node.js ↔ SQLite + WebSocket/REST ↔ React UI**.
   - Kontrak payload JSON konsisten (`telemetry`, `cmd`, `config`, `ack`, `status/LWT`).
   - Penyimpanan riwayat pembacaan, audit perintah, ambang batas, dan log payload ditolak pada **SQLite**.
3. **Keamanan Dasar & Ketahanan (15%)**
   - Validasi skema ketat menggunakan **Zod** untuk semua payload MQTT & HTTP.
   - Deduplikasi data berbasis `UNIQUE(device_id, msg_id)` di SQLite dan `msg_id` pada state React.
   - Pemisahan konfigurasi/kredensial di `.env`, otorisasi kontrol berbasis header `X-API-Key`, HTTP security headers (`helmet`), CORS whitelist, rate limiting, dukungan `mqtts://` (TLS), dan **fail-safe lokal** di ESP32 saat koneksi putus.
4. **Pengujian, Iterasi & Dokumentasi (30%)**
   - Automated test suite (`npm test`) untuk skenario normal, deduplikasi, validasi payload rusak, transisi `online → delayed → offline`, dan otorisasi `401`.
   - Tombol simulasi gangguan langsung di Wokwi (`SIM OFFLINE` & `BAD PAYLOAD`), tombol uji cepat di UI, serta simulator CLI (`npm run simulate`).

---

## Struktur Direktori

```
├── wokwi/                            # Berkas siap copy-paste ke Wokwi.com
│   ├── diagram.json                  # Rangkaian ESP32 + HC-SR04 + Servo + Buzzer + LED + Button
│   ├── sketch.ino                    # Firmware ESP32 (WiFi, MQTT, Auto/Manual, Fail-safe)
│   ├── libraries.txt                 # PubSubClient, ArduinoJson, ESP32Servo
│   └── README.md                     # Panduan menjalankan simulasi di Wokwi
├── backend/                          # Server Node.js + TypeScript + MQTT + SQLite + WS
│   ├── .env.example                  # Template variabel lingkungan
│   ├── src/
│   │   ├── index.ts                  # Entrypoint HTTP + WebSocket + MQTT + Heartbeat
│   │   ├── app.ts                    # REST API, X-API-Key auth, rate limit
│   │   ├── service.ts                # Validasi, deduplikasi, state machine koneksi
│   │   ├── db.ts                     # SQLite (node:sqlite)
│   │   ├── schemas.ts                # Skema validasi Zod
│   │   ├── mqttBridge.ts             # Klien MQTT dua arah
│   │   ├── simulator.ts              # Simulator edge CLI opsional
│   │   └── __tests__/service.test.ts # Suite pengujian otomatis
├── frontend/                         # Dashboard Web React + TypeScript + Vite
│   └── src/
│       ├── App.tsx                   # State real-time WebSocket + deduplikasi UI
│       └── components/               # DamVisualizer, StatusBanner, ControlPanel, dll.
└── docs/
    ├── ARSITEKTUR_DAN_KONTRAK_DATA.md
    ├── PENGUJIAN_DAN_EVALUASI_UX.md
    └── PANDUAN_DEMO_DAN_PENGUMPULAN.md
```

---

## Cara Menjalankan Proyek

### 1. Prasyarat
- **Node.js v22.5+ / v24+** (menggunakan modul `node:sqlite` bawaan tanpa perlu build C++).
- Browser untuk membuka [Wokwi.com](https://wokwi.com/projects/new/esp32) dan Dashboard lokal.

### 2. Instalasi Dependensi
```powershell
npm run install:all
```

### 3. Jalankan Backend & Frontend (2 Terminal)
Terminal 1 (Backend di `http://localhost:4000`):
```powershell
npm run dev:backend
```

Terminal 2 (Frontend di `http://localhost:5173`):
```powershell
npm run dev:frontend
```

### 4. Hubungkan Node ESP32 di Wokwi
1. Ikuti panduan di [`wokwi/README.md`](./wokwi/README.md) untuk menempelkan `sketch.ino`, `diagram.json`, dan `libraries.txt` ke Wokwi.com.
2. Pastikan `MQTT_NAMESPACE` di `wokwi/sketch.ino` sama dengan `MQTT_NAMESPACE` di `backend/.env` (default: `smartdam-bendungan-01`).
3. Klik **Start Simulation** di Wokwi, lalu buka `http://localhost:5173`.
4. *(Opsional)* Jika ingin menguji jalur MQTT tanpa membuka browser Wokwi terlebih dahulu:
   ```powershell
   npm run simulate
   ```

### 5. Jalankan Pengujian Otomatis
```powershell
npm test
```
