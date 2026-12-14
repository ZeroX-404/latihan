# Cyber Lab LKS Jatim, Web Exploitation

Format flag: `LKSJATIM{...}`. Semua tantangan berada di simulator lab. Setiap URL sudah menyertakan query parameter awal agar peserta bisa langsung melihat request yang akan diubah.

| Level | Kategori | Judul | URL awal | Poin | Deskripsi | Hint |
|---|---|---|---|---:|---|---|
| 1 | SQLi | Brankas Bu Kantin | `/sqli-1?q=Rawon` | 100 | Pencarian menu tersambung langsung ke query database. Temukan isi brankas. | SQLite menyimpan daftar tabel di `sqlite_master`. Periksa jumlah kolom. |
| 1 | CMDi | Cek Server Lab | `/cmdi-1?host=127.0.0.1` | 100 | Tool ping menolak spasi literal, tetapi input host masih diproses simulator shell. | Pikirkan cara shell memisahkan kata tanpa spasi literal. |
| 1 | LFI | Mading Digital | `/lfi-1?file=jadwal.txt` | 100 | Mading membaca berkas dari parameter `file`. Filter traversal hanya berjalan sekali. | Bandingkan input dengan hasil setelah filter. |
| 1 | IDOR | E-Rapor | `/idor-1?id=1` | 100 | Permintaan rapor memakai parameter angka `id`, tanpa pemeriksaan kepemilikan objek. | Ubah ID objek di URL atau Repeater dan bandingkan respons. |
| 2 | SQLi | Rapor Beasiswa | `/sqli-2?id=1007` | 200 | Parameter ID angka masuk ke query tiga kolom. Ada catatan internal di database yang sama. | Mulai dari nilai ID biasa, lalu uji gabungan hasil dengan tiga kolom. |
| 2 | CMDi | Arsip Backup | `/cmdi-2?host=127.0.0.1` | 200 | Filter memblokir separator tertentu dan satu nama perintah. File backup tetap bisa dibaca. | Coba utilitas lain untuk membaca awal file. |
| 2 | LFI | Arsip Backup | `/lfi-2?file=pengumuman.txt` | 200 | Pemeriksaan path dilakukan sebelum backslash diubah menjadi slash. | Perhatikan urutan pemeriksaan dan normalisasi separator. |
| 2 | IDOR | Invoice Kegiatan | `/idor-2?id=2101` | 200 | Nomor invoice berurutan dan endpoint tidak memeriksa pemilik dokumen. | Bandingkan ID invoice yang tampil dengan nomor terdekat. |
| 3 | SQLi | Audit Log Panitia | `/sqli-3?q=Login%20berhasil` | 300 | Pencarian audit menampilkan empat kolom. Arsip rahasia tersimpan di database yang sama. | Enumerasi schema lalu sesuaikan jumlah kolom UNION. |
| 3 | CMDi | Snapshot Monitor | `/cmdi-3?host=127.0.0.1` | 300 | Filter memblokir beberapa kata, tetapi command substitution masih diproses. | Rangkai substitusi dengan utilitas encoding. |
| 3 | LFI | Portal Arsip | `/lfi-3?file=beranda.txt` | 300 | Path diperiksa sebelum decode kedua oleh aplikasi. | URL parser dan handler melakukan decode pada tahap berbeda. |
| 3 | IDOR | Catatan Wali Kelas | `/idor-3?id=9001` | 300 | API menerima parameter ID dokumen dan tidak membandingkan pemilik dengan peminta. | Periksa metadata pemilik dan ubah ID objek. |

## Alur latihan dengan Burp Suite

1. Buka salah satu URL awal di browser yang memakai Burp Proxy.
2. Kirim parameter contoh dari form soal satu kali. Di **Proxy → HTTP history**, cari request `GET /lab-api/<nama-soal>`; request ini terpisah dari pemuatan halaman.
3. Klik kanan request API tersebut, pilih **Send to Repeater**, lalu ubah query parameter seperti `id`, `file`, `q`, atau `host`.
4. Kirim ulang request dan bandingkan respons JSON. Catat request awal, perubahan yang diuji, respons, dan alasan flag ditemukan di writeup peserta.

