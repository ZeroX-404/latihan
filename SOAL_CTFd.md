# Cyber Lab LKS Jatim, Web Exploitation

Format flag: `LKSJATIM{...}`. Semua tantangan berada di simulator lab.

| Level | Kategori | Judul | Path | Poin | Deskripsi | Hint |
|---|---|---|---|---:|---|---|
| 1 | SQLi | Brankas Bu Kantin | `/sqli-1` | 100 | Pencarian menu tersambung langsung ke query database. Temukan isi brankas. | SQLite menyimpan daftar tabel di `sqlite_master`. Periksa jumlah kolom. |
| 1 | CMDi | Cek Server Lab | `/cmdi-1` | 100 | Tool ping menolak spasi literal, tetapi input host masih diproses simulator shell. | Pikirkan cara shell memisahkan kata tanpa spasi literal. |
| 1 | LFI | Mading Digital | `/lfi-1` | 100 | Mading membaca berkas dari parameter `file`. Filter traversal hanya berjalan sekali. | Bandingkan input dengan hasil setelah filter. |
| 1 | IDOR | E-Rapor | `/idor-1` | 100 | ID rapor dikirim dalam Base64, tanpa pemeriksaan kepemilikan objek. | Base64 adalah encoding. Decode ID dari tautan. |
| 2 | SQLi | Rapor Beasiswa | `/sqli-2` | 200 | Parameter ID angka masuk ke query tiga kolom. Ada catatan internal di database yang sama. | Mulai dari nilai ID biasa, lalu uji gabungan hasil dengan tiga kolom. |
| 2 | CMDi | Arsip Backup | `/cmdi-2` | 200 | Filter memblokir separator tertentu dan satu nama perintah. File backup tetap bisa dibaca. | Coba utilitas lain untuk membaca awal file. |
| 2 | LFI | Arsip Backup | `/lfi-2` | 200 | Pemeriksaan path dilakukan sebelum backslash diubah menjadi slash. | Perhatikan urutan pemeriksaan dan normalisasi separator. |
| 2 | IDOR | Invoice Kegiatan | `/idor-2` | 200 | Nomor invoice berurutan dan endpoint tidak memeriksa pemilik dokumen. | Bandingkan nomor invoice yang tampil dengan nomor terdekat. |
| 3 | SQLi | Audit Log Panitia | `/sqli-3` | 300 | Pencarian audit menampilkan empat kolom. Arsip rahasia tersimpan di database yang sama. | Enumerasi schema lalu sesuaikan jumlah kolom UNION. |
| 3 | CMDi | Snapshot Monitor | `/cmdi-3` | 300 | Filter memblokir beberapa kata, tetapi command substitution masih diproses. | Rangkai substitusi dengan utilitas encoding. |
| 3 | LFI | Portal Arsip | `/lfi-3` | 300 | Path diperiksa sebelum decode kedua oleh aplikasi. | URL parser dan handler melakukan decode pada tahap berbeda. |
| 3 | IDOR | Catatan Wali Kelas | `/idor-3` | 300 | API menerima path dokumen bertingkat dan tidak membandingkan pemilik dengan peminta. | Periksa metadata pemilik dan ubah referensi objek. |
