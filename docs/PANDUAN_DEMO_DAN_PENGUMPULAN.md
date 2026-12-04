# Panduan Demonstrasi & Checklist Pengumpulan

Gunakan panduan ini saat merekam video singkat (2–4 menit) atau mengambil tangkapan layar untuk bukti pengumpulan tugas agar seluruh komponen rubrik penilaian (100%) terlihat jelas.

---

## Persiapan Demo (Split Screen)

Susun layar komputer menjadi 2 jendela berdampingan:
- **Kiri**: Tab browser **Wokwi.com** (menampilkan rangkaian ESP32 + HC-SR04 + Servo + LED + Serial Monitor).
- **Kanan**: Tab browser **Smart Dam Dashboard** (`http://localhost:5173`).

Pastikan backend (`npm run dev:backend`) dan frontend (`npm run dev:frontend`) sudah berjalan.

---

## Alur Rekaman Demo (Disarankan 6 Adegan)

1. **Adegan 1 — Kondisi Normal (`AMAN`) & Indikator Kesegaran Data**
   - Mulai simulasi Wokwi; tunggu 3–5 detik hingga badge di Dashboard berubah menjadi **`ONLINE`** dan timer menunjukkan *"Diperbarui 1–3 detik lalu"*.
   - Atur jarak `HC-SR04` ke `140 cm` (tinggi air `60 cm`). Tunjukkan LED Hijau menyala, Servo `0°`, dan grafik riwayat mulai terisi mulus tanpa duplikasi.
2. **Adegan 2 — Transisi Status Otomatis (`WASPADA` → `BAHAYA`)**
   - Geser jarak `HC-SR04` ke `75 cm` (`125 cm` air → **WASPADA**, LED Kuning, Servo berputar ke `45°`, air di visualisasi web naik).
   - Geser jarak `HC-SR04` ke `30 cm` (`170 cm` air → **BAHAYA**, LED Merah, Buzzer menyala, Servo berputar ke `90°`, animasi aliran keluar aktif di web).
3. **Adegan 3 — Kontrol Dua Arah dari Web ke Wokwi**
   - Klik tombol **Bisukan Sirine Buzzer (Mute)** → buzzer di Wokwi berhenti berbunyi & tab **Perintah & ACK** menampilkan status `APPLIED`.
   - Klik **MANUAL** lalu klik preset **Tutup (0°)** atau geser slider sudut → tunjukkan **Servo di Wokwi langsung berputar** mengikuti perintah dari web! Kembalikan ke mode **AUTO**.
4. **Adegan 4 — Konfigurasi Ambang Batas & Keamanan Dasar (`401` & Validasi)**
   - Ubah **Batas Waspada** menjadi `90 cm` dan **Batas Bahaya** menjadi `140 cm`, klik **Simpan & Sinkron ke ESP32** → tunjukkan garis putus-putus pada grafik & visualisasi langsung bergeser, dan ESP32 mengirim `ACK`.
   - Hapus sementara isi kolom `X-API-Key` lalu coba klik tombol kontrol → tunjukkan pesan error `401 Unauthorized` (membuktikan proteksi keamanan dasar). Kembalikan API Key.
5. **Adegan 5 — Uji Gangguan Payload Invalid & Deduplikasi**
   - Tekan **Tombol Biru (`BAD PAYLOAD`)** di Wokwi (atau klik **Uji Payload Invalid** di web) → buka tab **Payload Ditolak** untuk membuktikan validator Zod menolak payload rusak tanpa mengganggu tampilan UI.
   - Klik **Uji Pesan Duplikat** → tunjukkan angka *Duplikat diabaikan* bertambah tanpa menambah baris ganda di grafik/tabel.
6. **Adegan 6 — Uji Gangguan Koneksi Putus & Pemulihan (`Online → Delayed → Offline → Online`)**
   - Tekan **Tombol Merah (`SIM OFFLINE`)** di Wokwi.
   - Amati dashboard: setelah 10 detik status berubah ke **`DELAYED / DEGRADED`**, dan setelah 25 detik berubah ke **`OFFLINE`**.
   - Sementara offline, geser slider `HC-SR04` di Wokwi → tunjukkan Servo tetap bergerak secara lokal (**fail-safe**).
   - Tekan lagi **Tombol Merah** di Wokwi → ESP32 otomatis reconnect dan dashboard kembali **`ONLINE`**.

---

## Checklist Bukti Pengumpulan

- [ ] Tautan repositori kode sumber (termasuk folder `wokwi/`, `backend/`, `frontend/`, `docs/`).
- [ ] Dokumen arsitektur & kontrak data: [`docs/ARSITEKTUR_DAN_KONTRAK_DATA.md`](./ARSITEKTUR_DAN_KONTRAK_DATA.md).
- [ ] Dokumen hasil pengujian & evaluasi UX: [`docs/PENGUJIAN_DAN_EVALUASI_UX.md`](./PENGUJIAN_DAN_EVALUASI_UX.md).
- [ ] Tangkapan layar / rekaman singkat demonstrasi purwarupa berjalan (split screen Wokwi + Web Dashboard).
- [ ] Pastikan file `.env` **tidak ikut ter-commit** ke repositori publik (sudah terlindungi oleh `.gitignore`).
