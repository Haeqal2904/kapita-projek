# Laporan Tugas Purwarupa — Smart Dam & Floodgate Monitor

**Kelompok / Anggota (NIM):** *(Isi nama kelompok & anggota nanti)*  
**Mata Kuliah:** *(Isi nama mata kuliah)*  
**Tautan Repositori:** *(Isi link GitHub/GitLab)*  
**Tautan Simulasi Wokwi:** *(Isi link proyek Wokwi)*  
**Tautan Video Demo:** *(Isi link rekaman demo singkat)*

---

## 1. Gambaran Umum Sistem

**Smart Dam & Floodgate Monitor** adalah purwarupa sistem pemantauan ketinggian air bendungan dan kendali pintu air secara *real-time*. Sistem ini menghubungkan node **ESP32** (beserta sensor ultrasonik `HC-SR04`, `Servo` pintu air, `Buzzer`, `LED`, dan tombol uji gangguan di **Wokwi**) ke **Backend Node.js (Express, TypeScript, MQTT, SQLite, WebSocket)** dan **Dashboard Web React**.

Fungsi utama sistem:
- Memantau ketinggian air (cm & %), jarak sensor, dan level siaga (**AMAN**, **WASPADA**, **BAHAYA**).
- Menggerakkan pintu air (`Servo 0°–90°`) dan alarm (`Buzzer`) secara otomatis maupun lewat perintah *override* manual dari web.
- Menyimpan riwayat pembacaan, audit perintah kontrol/ACK, dan log payload tidak valid ke database **SQLite**.
- Menampilkan status koneksi perangkat (`ONLINE`, `DELAYED`, `OFFLINE`) dan kesegaran data secara langsung.

---

## 2. Komponen yang Disimulasikan vs Jalur Nyata

Karena keterbatasan perangkat keras fisik, lapisan hardware dijalankan di simulator **Wokwi**, sedangkan seluruh jalur komunikasi dan pemrosesan data diuji secara **nyata (*end-to-end*)**:

- **Disimulasikan di Wokwi**: `ESP32 DevKitC v4`, sensor jarak `HC-SR04` (diubah lewat slider jarak), aktuator `Servo` (`0°–90°`), `Buzzer`, `3x LED` status, serta `2x Push Button` untuk simulasi gangguan (`SIM OFFLINE` dan `BAD PAYLOAD`).
- **Berjalan Nyata**:
  - Koneksi WiFi & pertukaran pesan **MQTT** dari ESP32 Wokwi ke broker (`broker.emqx.io:1883`, mendukung `mqtts://` TLS).
  - Validasi skema **Zod**, deduplikasi `msg_id`, dan penyimpanan riwayat di **SQLite** pada backend lokal.
  - Pembaruan dashboard **React** secara *real-time* via **WebSocket (`/ws`)** dan kontrol balik ke servo Wokwi via **REST API + MQTT**.

---

## 3. Arsitektur Sistem & Kontrak Data

### Alur Komunikasi
```mermaid
flowchart LR
    W["Wokwi ESP32 + HC-SR04 + Servo + Buzzer/LED"] -- "MQTT: telemetry, ack, status(LWT)" --> B["MQTT Broker"]
    B -- "MQTT: cmd, config" --> W
    B <--> BE["Backend Node.js (Zod + SQLite + WS/REST)"]
    BE -- "WebSocket Push" --> UI["React Dashboard UI/UX"]
    UI -- "REST API (X-API-Key)" --> BE
```

### Pemetaan Pin ESP32 (`wokwi/diagram.json`)
| Komponen | Pin ESP32 | Keterangan |
|---|---|---|
| `HC-SR04` (Ultrasonik) | `GPIO 5` (TRIG), `GPIO 18` (ECHO) | Mengukur jarak ke permukaan air (`Tinggi Air = 200 - Jarak`) |
| `Servo` (Pintu Air) | `GPIO 19` | `0°` (Tutup), `45°` (Setengah), `90°` (Buka Penuh) |
| `Buzzer` | `GPIO 23` | Sirine aktif saat status `DANGER` (bisa di-mute dari web) |
| `LED Hijau / Kuning / Merah` | `GPIO 25`, `26`, `27` | Indikator lokal `AMAN`, `WASPADA`, `BAHAYA` |
| `Push Button Merah / Biru` | `GPIO 32`, `33` | Simulasi putus koneksi (`Offline`) & kirim payload rusak |

### Topik MQTT (`smartdam/<MQTT_NAMESPACE>/...`)
- `telemetry` (ESP32 → Backend): data sensor & status aktuator tiap 3 detik.
- `status` (ESP32 → Backend): status `online` dan *Last Will & Testament (LWT)* `offline`.
- `cmd` (Backend → ESP32): perintah `SET_MODE`, `SET_GATE`, dan `MUTE_BUZZER`.
- `config` (Backend → ESP32): pembaruan ambang batas `sensor_height_cm`, `warning_cm`, `danger_cm`.
- `ack` (ESP32 → Backend): konfirmasi eksekusi perintah dari edge.

### Contoh Kontrak Payload JSON
**Telemetry (`.../telemetry`):**
```json
{
  "schema_version": "1.0",
  "device_id": "dam-node-01",
  "msg_id": "dam-node-01-42",
  "seq": 42,
  "timestamp": "2026-12-02T16:10:00Z",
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
  "thresholds": { "warning_cm": 100.0, "danger_cm": 150.0 },
  "alert_level": "WARNING",
  "rssi_dbm": -48
}
```

**Perintah Kontrol (`.../cmd`) & Konfirmasi (`.../ack`):**
```json
{ "schema_version": "1.0", "command_id": "cmd-a1b2c3d4", "device_id": "dam-node-01", "action": "SET_GATE", "gate_angle": 90 }
```
```json
{ "schema_version": "1.0", "device_id": "dam-node-01", "command_id": "cmd-a1b2c3d4", "applied": true, "detail": "Sudut pintu air diperbarui (mode MANUAL)", "gate_angle": 90 }
```

### Penyimpanan Data (SQLite)
Database SQLite (`backend/src/db.ts`) menyimpan 4 tabel:
1. `readings` — riwayat pembacaan sensor dengan constraint `UNIQUE(device_id, msg_id)`.
2. `commands` — audit perintah kontrol/konfigurasi beserta status `PENDING / APPLIED / FAILED`.
3. `rejected_payloads` — log payload tidak valid yang ditolak validator beserta alasannya.
4. `device_config` — ambang batas aktif per perangkat.

---

## 4. Antarmuka Pengguna (UI/UX) & Alur Interaksi

Dashboard web (`frontend/`) dirancang dengan tiga alur interaksi utama:

1. **Pemantauan Kondisi Terkini**:
   - **Header Status (`StatusBanner`)**: Menampilkan badge **`ONLINE`** (<10 detik), **`DELAYED / DEGRADED`** (10–24 detik), atau **`OFFLINE`** (≥25 detik / LWT), penghitung kesegaran data live (*"Diperbarui X detik lalu"*), serta status `WS` dan `MQTT`.
   - **Visualisasi Bendungan (`DamVisualizer`)**: Penampang SVG animatif yang menampilkan permukaan air naik-turun, garis batas *Waspada* & *Bahaya*, jarak sinar sensor `HC-SR04`, sudut rotasi pintu air, animasi debit keluar, dan 4 kartu KPI.
2. **Inspeksi Detail & Riwayat Data**:
   - **Grafik Riwayat (`HistoryChart`)**: Grafik area Recharts dengan garis ambang batas dan filter rentang waktu (`15 Menit`, `1 Jam`, `Semua`).
   - **Tab Log (`EventLogsPanel`)**: Tab *Pembacaan*, *Perintah & ACK*, serta *Payload Ditolak* lengkap dengan ringkasan total data & duplikat yang diabaikan.
3. **Konfigurasi Ambang Batas & Kontrol Aktuator**:
   - **Panel Kontrol (`ControlPanel`)**: Input `X-API-Key`, pilihan mode `AUTO / MANUAL`, preset bukaan pintu (`0°`, `45°`, `90°`), slider sudut presisi, tombol *Mute/Unmute* sirine, serta tombol simulasi cepat uji gangguan.
   - **Konfigurasi Ambang Batas (`ThresholdPanel`)**: Form ubah tinggi sensor, batas *Waspada*, dan batas *Bahaya* dengan validasi sisi klien & server sebelum disinkronkan ke ESP32.

---

## 5. Keamanan Dasar & Ketahanan Sistem

- **Pemisahan Konfigurasi**: Kredensial (`API_KEY`, broker MQTT, namespace, CORS) disimpan di `backend/.env` (dikecualikan di `.gitignore`), sementara template tersedia di `.env.example`.
- **Otorisasi Kontrol**: Endpoint mutasi (`POST /api/commands`, `PUT /api/config/thresholds`) memerlukan header `X-API-Key`; permintaan tanpa/salah kunci ditolak dengan `401 Unauthorized`.
- **Validasi Input & Skema**: Semua payload MQTT dan body HTTP divalidasi ketat dengan **Zod** (`warning_cm < danger_cm <= sensor_height_cm`, rentang angka, dan format JSON). Dilengkapi `helmet`, pembatasan CORS, serta rate limiting (40 req/menit/IP).
- **Anti-Duplikasi State**: Dicegah di SQLite (`UNIQUE(device_id, msg_id)`) dan di state React (`msg_id` check) agar grafik/tabel tidak pernah mengganda.
- **Ketahanan Gangguan**: Mendukung auto-reconnect (ESP32 & WebSocket), deteksi offline via heartbeat & LWT, serta **fail-safe lokal** di ESP32 sehingga pintu air tetap terbuka otomatis saat air meluap meskipun koneksi internet terputus.

---

## 6. Hasil Pengujian (Normal & Gangguan)

### Pengujian Otomatis (`npm test`)
Dijalankan pada `backend/src/__tests__/service.test.ts` (**5/5 lulus**), disertai verifikasi kompilasi backend (`tsc`) dan frontend (`tsc && vite build`) tanpa error.

| Kode | Skenario Uji | Kondisi | Hasil |
|---|---|---|---|
| **TC-01** | Terima telemetri valid & simpan ke SQLite | Normal | **Lulus** — data tersimpan, status `online` |
| **TC-02** | Kirim ulang `msg_id` yang sama | Gangguan (Duplikasi) | **Lulus** — tidak ada baris ganda, `duplicate_ignored` +1 |
| **TC-03** | Kirim JSON rusak, tipe salah, nilai out-of-range, & level > tinggi sensor | Gangguan (Payload Invalid) | **Lulus** — ditolak Zod & dicatat di `rejected_payloads` |
| **TC-04** | Transisi `online` (<10s) → `delayed` (10–24s) → `offline` (≥25s) + LWT & pulih | Gangguan (Koneksi) | **Lulus** — status berubah tepat waktu & pulih saat data baru masuk |
| **TC-05** | Kontrol & ACK, tolak threshold invalid (`400`), tolak tanpa `X-API-Key` (`401`) | Kontrol & Keamanan | **Lulus** — `401`/`202`/`400` akurat, ACK mengubah status ke `APPLIED` |

### Pengujian End-to-End (Wokwi ↔ Backend ↔ Dashboard)
| Skenario | Langkah Uji | Hasil yang Diharapkan |
|---|---|---|
| **Normal (`AMAN → WASPADA → BAHAYA`)** | Geser slider jarak `HC-SR04` dari `140 cm` → `75 cm` → `30 cm` | LED pindah Hijau → Kuning → Merah, Servo otomatis `0° → 45° → 90°`, Buzzer aktif saat `BAHAYA`, visualisasi & grafik UI ikut berubah real-time |
| **Kontrol Dua Arah** | Pilih mode `MANUAL`, geser slider/preset sudut, dan klik *Mute Buzzer* | Servo di Wokwi langsung berputar, buzzer diam, tab *Perintah & ACK* berubah ke `APPLIED` |
| **Ubah Ambang Batas** | Ubah Waspada `90 cm` & Bahaya `140 cm`, klik Simpan | Garis batas di SVG & grafik langsung bergeser dan tersinkron ke ESP32 |
| **Koneksi Putus + Fail-Safe** | Tekan tombol merah (`SIM OFFLINE`) di Wokwi, ubah slider air, lalu tekan lagi | UI berubah `ONLINE → DELAYED → OFFLINE`; saat offline servo tetap bereaksi lokal; setelah ditekan lagi otomatis reconnect ke `ONLINE` |
| **Payload Invalid & Auth Gagal** | Tekan tombol biru (`BAD PAYLOAD`) di Wokwi; lalu uji kosongkan `X-API-Key` | Payload rusak masuk tab *Payload Ditolak* tanpa error di UI; perintah tanpa API Key ditolak `401` |

---

## 7. Evaluasi UX & Rencana Iterasi

### Catatan Evaluasi Kegunaan
- **Sudah baik**: Status `ONLINE / DELAYED / OFFLINE` + timer kesegaran data mudah terlihat di bagian atas; animasi penampang bendungan & pintu air memudahkan operator membaca situasi dengan cepat; umpan balik *toast* dan status `ACK` memberi kepastian apakah perintah sudah diterima ESP32.
- **Perlu diperbaiki pada iterasi berikutnya**:
  1. **Auto-revert mode `MANUAL`** *(Prioritas Tinggi)*: Tambahkan timer pengingat/otomatis kembali ke mode `AUTO` (mis. setelah 15 menit) agar operator tidak lupa mengembalikan mode otomatis pasca banjir.
  2. **Buffer offline (*store-and-forward*) di ESP32** *(Prioritas Tinggi)*: Simpan pembacaan sementara di RAM/microSD saat offline lalu kirim ulang dengan `msg_id` unik saat reconnect supaya tidak ada celah di grafik.
  3. **Autentikasi multi-pengguna (JWT/RBAC)** *(Prioritas Sedang)*: Memisahkan peran *Viewer* dan *Operator* menggantikan static `X-API-Key`.
  4. **Ekspor Riwayat CSV** *(Prioritas Rendah)*: Memudahkan pengunduhan laporan harian ketinggian air langsung dari dashboard.

---

## 8. Lampiran Tangkapan Layar Demo

1. **Arsitektur Sistem End-to-End**  
   `![Arsitektur Sistem](./screenshots/00-arsitektur.png)`
2. **Kondisi Normal (`ONLINE`, Status `AMAN`, Servo `0°`)**  
   `![Kondisi Normal](./screenshots/01-normal-online.png)`
3. **Kondisi Kritis (`BAHAYA`, Servo `90°`, Sirine & Debit Keluar Aktif)**  
   `![Kondisi Bahaya](./screenshots/02-bahaya-servo90.png)`
4. **Grafik Riwayat & Kontrol Manual + Konfirmasi `ACK (APPLIED)`**  
   `![Kontrol Manual](./screenshots/03-kontrol-ack-grafik.png)`
5. **Uji Gangguan (Tab `Payload Ditolak` & Counter `Duplikat Diabaikan`)**  
   `![Uji Gangguan](./screenshots/04-gangguan-payload-ditolak.png)`
6. **Hasil Pengujian Otomatis (`npm test`: 5/5 Lulus)**  
   `![Hasil Test](./screenshots/05-npm-test.png)`
