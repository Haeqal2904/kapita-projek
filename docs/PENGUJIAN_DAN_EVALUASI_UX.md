# Laporan Pengujian Fungsional, Evaluasi UX & Rencana Iterasi

Dokumen ini mencatat hasil pengujian purwarupa **Smart Dam & Floodgate Monitor** pada kondisi normal maupun gangguan, temuan evaluasi kegunaan (UX), serta rencana iterasi perbaikan.

---

## 1. Ringkasan Pengujian Otomatis (`npm test`)

Pengujian otomatis dijalankan menggunakan `tsx --test` pada `backend/src/__tests__/service.test.ts` dengan database SQLite in-memory dan mock MQTT publisher.

**Hasil Eksekusi Terverifikasi:**
- Total suite: `1` | Total test: `5` | **Lulus: `5`** | Gagal: `0`

| ID Uji | Skenario Pengujian | Kategori | Hasil yang Diharapkan | Status |
|---|---|---|---|---|
| **TC-01** | Penerimaan telemetri valid & penyimpanan SQLite | Normal | Data tersimpan, `alert_level` dan `water_level_cm` akurat, status perangkat menjadi `online` | **LULUS** |
| **TC-02** | Pengiriman ulang pesan dengan `msg_id` yang sama | Gangguan / Duplikasi | Tidak menambah baris ganda di SQLite, `duplicate_ignored` bertambah `+1` | **LULUS** |
| **TC-03** | Payload non-JSON, tipe data salah, nilai negatif/out-of-range, serta `water_level_cm > sensor_height_cm` | Gangguan / Validasi | Seluruh payload invalid ditolak Zod/guard, tidak merusak state utama, dan tercatat pada `rejected_payloads` | **LULUS** |
| **TC-04** | Transisi kesegaran data `online` (<10s) → `delayed` (10–24s) → `offline` (≥25s) + pesan LWT `offline` & pemulihan | Gangguan Koneksi | Transisi status koneksi tepat waktu sesuai ambang heartbeat dan segera pulih saat telemetri baru masuk | **LULUS** |
| **TC-05** | Kirim perintah kontrol, proses ACK edge, validasi ambang batas invalid (`warning >= danger`), serta otorisasi HTTP `X-API-Key` | Kontrol & Keamanan | Request tanpa API Key ditolak `401`, API Key valid diterima `202`, ambang batas invalid ditolak `400`, ACK memperbarui status menjadi `APPLIED` | **LULUS** |

---

## 2. Skenario Pengujian End-to-End (Wokwi ↔ Backend ↔ React UI)

| Kode | Skenario | Langkah Pengujian | Bukti Perilaku Sistem |
|---|---|---|---|
| **E2E-01** | Pemantauan Normal (`AMAN`) | Jalankan Wokwi, atur jarak `HC-SR04 = 140 cm` (tinggi air `60 cm`) | LED Hijau menyala, Servo `0°`, UI menampilkan badge `ONLINE`, tinggi air `60 cm`, grafik terisi mulus |
| **E2E-02** | Eskalasi `WASPADA` → `BAHAYA` | Geser jarak ke `75 cm` (`125 cm` air) lalu `30 cm` (`170 cm` air) | Servo otomatis bergerak `0° → 45° → 90°`, LED berpindah Hijau → Kuning → Merah, Buzzer menyala saat Bahaya, warna air & animasi debit keluar di UI ikut berubah |
| **E2E-03** | Kontrol Manual & ACK Dua Arah | Dari UI klik `MANUAL`, pilih sudut `0°`/`45°`/`90°` atau geser slider, dan klik `Mute Buzzer` | Servo di Wokwi langsung berputar sesuai sudut; ESP32 mengirim pesan `ACK` sehingga tabel **Perintah & ACK** berubah dari `PENDING` ke `APPLIED` |
| **E2E-04** | Konfigurasi Ambang Batas | Ubah `Waspada = 90 cm`, `Bahaya = 140 cm` lalu simpan | Garis ambang batas pada SVG dan grafik Recharts bergeser secara real-time dan ESP32 langsung memakai ambang batas baru |
| **E2E-05** | Gangguan Koneksi Putus + Fail-Safe | Tekan tombol merah (`SIM OFFLINE`) di Wokwi | UI beralih `ONLINE` → `DELAYED / DEGRADED` (detik ke-10) → `OFFLINE` (detik ke-25); sementara offline, jika slider air dinaikkan, Servo di Wokwi tetap membuka pintu air secara lokal (*fail-safe*). Tekan tombol merah lagi → auto-reconnect ke `ONLINE` |
| **E2E-06** | Gangguan Payload Invalid | Tekan tombol biru (`BAD PAYLOAD`) di Wokwi atau klik `Uji Payload Invalid` di UI | Backend menolak payload dengan pesan error spesifik, toast notifikasi muncul di UI, dan catatan tampil pada tab **Payload Ditolak** tanpa mengganggu grafik |
| **E2E-07** | Uji Keamanan Otorisasi | Kosongkan/ubah kolom `X-API-Key` di UI lalu kirim perintah kontrol | Server mengembalikan HTTP `401 Unauthorized` dan perintah tidak diteruskan ke MQTT/ESP32 |

---

## 3. Evaluasi Kegunaan (UX) & Temuan Iterasi

Berdasarkan evaluasi heuristik antarmuka (visibilitas status sistem, pencegahan kesalahan, dan kesesuaian model mental operator bendungan):

### Hal yang Sudah Baik
1. **Visibilitas Status & Kesegaran Data Sangat Jelas**: Operator langsung melihat status `ONLINE / DELAYED / OFFLINE` sekaligus penghitung *"Diperbarui X detik lalu"* dan status lapisan `WS` serta `MQTT` di bagian atas layar.
2. **Model Mental Visual Langsung Dipahami**: Visualisasi penampang bendungan SVG (air naik-turun + garis batas Waspada/Bahaya + animasi rotasi pintu air + aliran keluar) mempermudah operator menangkap kondisi krisis dalam <2 detik dibandingkan hanya melihat angka tabel.
3. **Pencegahan Kesalahan (*Error Prevention*)**: Form ambang batas memiliki validasi sisi klien dan server agar `warning_cm < danger_cm <= sensor_height_cm`, serta konfirmasi `ACK` dari perangkat edge sehingga operator tahu perintah benar-benar dieksekusi di lapangan.

### Temuan & Rencana Iterasi Perbaikan

| Prioritas | Temuan Evaluasi UX | Dampak pada Pengguna | Rencana Iterasi Perbaikan |
|---|---|---|---|
| **Tinggi (P1)** | Pada mode `MANUAL`, operator berisiko lupa mengembalikan ke mode `AUTO` setelah kondisi banjir mereda | Pintu air bisa tetap terbuka/tertutup terlalu lama | Tambahkan *auto-revert timer* opsional (mis. otomatis kembali ke `AUTO` setelah 15 menit) dan banner peringatan persisten saat mode `MANUAL` aktif |
| **Tinggi (P1)** | Saat `OFFLINE`, ESP32 belum mengirimkan ulang riwayat pembacaan yang terjadi selama koneksi terputus (*store-and-forward*) | Ada celah (*gap*) di grafik historis selama periode gangguan jaringan | Tambahkan *ring buffer* di RAM/microSD ESP32 (mis. 50 sampel terakhir) yang otomatis di-*replay* dengan `msg_id` unik saat reconnect |
| **Sedang (P2)** | Pengaturan `X-API-Key` masih berupa input teks langsung pada panel kontrol (cocok untuk demo purwarupa, kurang ideal untuk multi-operator) | Tidak ada pemisahan peran (*Viewer* vs *Operator*) dan log siapa pengirim perintah | Iterasi berikutnya mengganti static API Key dengan autentikasi berbasis sesi/JWT + RBAC (*Read-Only Observer* vs *Gate Operator*) |
| **Rendah (P3)** | Grafik historis menampilkan hingga 150–200 titik terbaru; belum ada ekspor data ke CSV/PDF untuk pelaporan berkala | Operator perlu menyalin data manual untuk laporan harian bendungan | Tambahkan tombol **Ekspor CSV** dan ringkasan statistik harian (nilai puncak, durasi siaga, jumlah bukaan pintu) |
