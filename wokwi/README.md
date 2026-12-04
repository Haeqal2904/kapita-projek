# Panduan Menjalankan Simulasi di Wokwi.com

Folder ini berisi seluruh berkas siap pakai untuk menjalankan node edge **Smart Dam & Floodgate Monitor (ESP32)** di [Wokwi](https://wokwi.com).

## Langkah Cepat di Wokwi.com

1. Buka [https://wokwi.com/projects/new/esp32](https://wokwi.com/projects/new/esp32).
2. Buka tab **`sketch.ino`**, hapus isinya, lalu copy-paste seluruh isi [`sketch.ino`](./sketch.ino).
3. Buka tab **`diagram.json`**, hapus isinya, lalu copy-paste seluruh isi [`diagram.json`](./diagram.json).
4. Buka tab **Library Manager** (atau file **`libraries.txt`**) dan pastikan 3 pustaka berikut terpasang (sesuai [`libraries.txt`](./libraries.txt)):
   - `PubSubClient`
   - `ArduinoJson`
   - `ESP32Servo`
5. Pastikan nilai `MQTT_NAMESPACE` di [`sketch.ino`](./sketch.ino) (`"smartdam-bendungan-01"`) **sama persis** dengan `MQTT_NAMESPACE` di `backend/.env`.
   > Disarankan mengganti `smartdam-bendungan-01` dengan kode unik kelompok/NIM kamu (misalnya `smartdam-nim12345`) agar topik di broker publik tidak bercampur dengan pengguna lain.
6. Klik tombol **Start Simulation (▶)** di Wokwi.

## Cara Interaksi Saat Demo

- **Mengubah Ketinggian Air**: Klik sensor **HC-SR04** saat simulasi berjalan, lalu geser slider jarak:
  - Jarak `140 cm` → Tinggi air `60 cm` (**AMAN**, LED Hijau, Servo `0°`)
  - Jarak `75 cm` → Tinggi air `125 cm` (**WASPADA**, LED Kuning, Servo `45°`)
  - Jarak `30 cm` → Tinggi air `170 cm` (**BAHAYA**, LED Merah, Servo `90°`, Buzzer menyala)
- **Tombol Merah (`SIM OFFLINE`)**: Tekan sekali untuk memutus koneksi MQTT secara sengaja guna menguji transisi UI `Online → Delayed → Offline` sekaligus membuktikan **fail-safe lokal** (Servo tetap bergerak mengikuti air meski offline). Tekan sekali lagi untuk menyambung kembali.
- **Tombol Biru (`BAD PAYLOAD`)**: Tekan sekali untuk mengirim payload JSON rusak/tidak valid guna membuktikan validasi skema backend menolak payload tersebut dan mencatatnya di log anomali UI.
