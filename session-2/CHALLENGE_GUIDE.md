# Panduan misi peserta

Gunakan browser yang memakai proxy Burp. Buka misi, lalu lihat Proxy → HTTP history. Pilih request target, Send to Repeater, ubah satu hal, dan bandingkan respons. Simpan request awal, request yang diubah, response, dan kesimpulan.

## Jalur latihan tiga level

### Level 1 · identitas dan sesi

**Session Relay — Session Management.** Buat sesi dengan sid yang kamu pilih, amati cookie lab_sid, jalankan simulasi login wali kelas, lalu cek apakah server mengganti ID sesi. Endpoint profil menampilkan flag bila sesi yang sama sekarang berperan sebagai wali kelas.

### Level 2 · token dan alur aplikasi

**Signed, Not Trusted — JWT.** Ambil token trainee dari POST login, decode header/payload, identifikasi HS256, lalu uji apakah claim role dipercaya oleh endpoint admin. Token lab ditandatangani dengan secret lemah yang khusus untuk skenario ini.

**Reset Window — Account Takeover.** Baca direktori akun sintetis, minta reset akun student dan baca mailbox simulasi. Bandingkan token dengan ID account, uji apakah token dapat ditebak untuk principal dan apakah token tetap berlaku setelah digunakan.

**SultanStore Checkout — Business Logic.** Awali dari saldo 250 kredit dan harga katalog FLAG_ITEM 5000. Kirim checkout normal, lalu ubah hanya nilai unit_price dari request browser. Catat saldo sebelum dan sesudah.

**Announcement Builder — SSTI.** Kirim ekspresi matematika sederhana. Bila server memberi hasil hitung, input sedang dievaluasi sebagai template. Periksa variabel context yang tersedia. Sandbox sengaja menolak akses ke objek Python dan sistem operasi.

### Level 3 · konteks browser dan tipe data

**Campus Noticeboard — XSS.** Uji reflected output, komentar stored, dan DOM hash. Frame menggunakan sandbox tanpa allow-same-origin. Proof lokal lewat postMessage hanya menunjukkan eksekusi kode; cookie tidak tersedia dan koneksi keluar diblokir.

**Loose Gate — PHP Type Juggling.** Endpoint dijalankan PHP 8.3. Amati respons hash untuk beberapa input, lalu bandingkan perilaku dua hash string yang formatnya tampak seperti notasi angka. Uji mengapa operator perbandingan longgar dan ketat memberi hasil berbeda.

## Template writeup peserta

1. **Tujuan:** apa aset/data yang hendak diakses?
2. **Baseline:** salin method, path/query/body, header penting, dan response awal.
3. **Hipotesis:** input mana yang mungkin dipercaya atau diproses keliru?
4. **Percobaan:** catat satu perubahan setiap request.
5. **Bukti:** status code dan potongan body/header yang menunjukkan dampak.
6. **Akar masalah:** jelaskan keputusan server yang menyebabkan celah.
7. **Perbaikan:** tulis validasi/otorisasi yang harus dipindah atau diperketat.
