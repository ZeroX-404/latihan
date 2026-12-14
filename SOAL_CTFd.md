# Cyber Lab LKS Jatim, Web Exploitation

Format flag: `LKSJATIM{...}`. Semua tantangan berada di simulator lab. Setiap URL sudah menyertakan query parameter awal agar peserta bisa langsung melihat request yang akan diubah.

| Level | Kategori | Judul | URL awal | Poin | Deskripsi | Hint |
|---|---|---|---|---:|---|---|
| 1 | SQLi | Brankas Bu Kantin | `/sqli-1?q=Rawon` | 100 | Pencarian menu tersambung langsung ke query database. Temukan isi brankas. | SQLite menyimpan daftar tabel di `sqlite_master`. Periksa jumlah kolom. |
| 1 | CMDi | Cek Server Lab | `/cmdi-1?host=127.0.0.1` | 100 | Panel teknisi sekolah memeriksa host di jaringan lab. | Bandingkan respons host valid dan tidak dikenal. |
| 1 | LFI | Mading Digital | `/lfi-1?file=jadwal.txt` | 100 | Mading membaca informasi kegiatan dari berkas server. | Perhatikan respons saat parameter menunjuk file atau direktori. |
| 1 | IDOR | E-Rapor | `/idor-1?id=1` | 100 | Portal e-rapor memuat dokumen berdasarkan parameter angka `id` tanpa memeriksa kepemilikan objek. | Ubah ID objek di URL atau Repeater dan bandingkan respons. |
| 2 | SQLi | Rapor Beasiswa | `/sqli-2?id=1007` | 200 | Parameter ID angka masuk ke query tiga kolom. Ada catatan internal di database yang sama. | Mulai dari nilai ID biasa, lalu uji gabungan hasil dengan tiga kolom. |
| 2 | CMDi | Arsip Backup | `/cmdi-2?host=127.0.0.1` | 200 | Teknisi memeriksa layanan jaringan dan membaca log backup dari mesin yang sama. | Amati bagaimana respons berubah saat host tidak ditemukan. |
| 2 | LFI | Arsip Backup | `/lfi-2?file=pengumuman.txt` | 200 | Portal informasi lama membaca pengumuman dan kontak dari file server. | Periksa respons file dan parent directory. |
| 2 | IDOR | Invoice Kegiatan | `/idor-2?id=2101` | 200 | Portal invoice menampilkan dokumen dari nomor ID berurutan tanpa pemeriksaan pemilik dokumen. | Bandingkan ID invoice yang tampil dengan nomor terdekat. |
| 3 | SQLi | Audit Log Panitia | `/sqli-3?q=Login%20berhasil` | 300 | Pencarian audit menampilkan empat kolom. Arsip rahasia tersimpan di database yang sama. | Enumerasi schema lalu sesuaikan jumlah kolom UNION. |
| 3 | CMDi | Snapshot Monitor | `/cmdi-3?host=127.0.0.1` | 300 | Monitor layanan menyimpan snapshot diagnostik dalam format yang tidak langsung terbaca. | Amati perubahan output ketika parameter host diproses. |
| 3 | LFI | Portal Arsip | `/lfi-3?file=beranda.txt` | 300 | Portal dokumen masih menyimpan arsip lama di server. | Bandingkan tampilan parameter di Repeater dan hasil server. |
| 3 | IDOR | Catatan Wali Kelas | `/idor-3?id=9001` | 300 | Portal catatan wali kelas memuat dokumen berdasarkan ID tanpa membandingkan pemilik dengan peminta. | Periksa metadata pemilik dan ubah ID objek. |

## Alur latihan dengan Burp Suite

1. Buka salah satu URL awal di browser yang memakai Burp Proxy.
2. Klik **Access Challenge**. Target terbuka di tab baru dengan parameter contoh pada URL, seperti `GET /idor-1?id=1`.
3. Di **Proxy → HTTP history**, pilih request target `GET /<slug>?<parameter>`, klik **Send to Repeater**, lalu ubah nilai query seperti `id`, `file`, `q`, atau `host`.
4. Kirim ulang request dan bandingkan respons server. Setelah menemukan flag, kembali ke tab challenge dan kirim lewat **Submit Flag**. Catat request awal, perubahan, respons, dan alasan hasilnya di writeup peserta.
