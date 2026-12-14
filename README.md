# Cyber Lab LKS Jatim

Arena latihan web exploitation dengan **12 soal**: empat kategori, masing-masing punya Level 1 sampai 3. Tingkat kesulitan dan poin naik tiap level. Progress yang tampil di browser disimpan lokal di perangkat peserta.

## Kategori dan level

- SQL Injection: pencarian kantin, rapor, audit log
- Command Injection: cek server, arsip backup, snapshot monitor
- LFI / Path Traversal: mading, backup, portal arsip
- IDOR: e-rapor, invoice, catatan wali kelas

Setiap soal memiliki flag berbeda. Empat nama lama tetap dipakai untuk Level 1; Level 2 dan 3 memakai akhiran `_L2` dan `_L3`.

## Alur latihan dengan Burp Suite

Setiap kartu membuka URL dengan parameter contoh, misalnya `/idor-1?id=1` atau `/lfi-1?file=jadwal.txt`. Buka soal melalui browser yang memakai Burp Proxy, lalu pilih request di **Proxy → HTTP history → Send to Repeater**. Ubah nilai query seperti `id` atau `file`, kirim, dan bandingkan responsnya. Form di halaman juga memakai method GET agar request peserta tetap terlihat di URL.

## Environment variables

Isi setiap variabel dengan flag unik di Vercel. Jangan masukkan nilai flag ke GitHub.

`FLAG_SQLI`, `FLAG_SQLI_L2`, `FLAG_SQLI_L3`  
`FLAG_CMDI`, `FLAG_CMDI_L2`, `FLAG_CMDI_L3`  
`FLAG_LFI`, `FLAG_LFI_L2`, `FLAG_LFI_L3`  
`FLAG_IDOR`, `FLAG_IDOR_L2`, `FLAG_IDOR_L3`

`.env.example` mencantumkan nama variabel untuk pengaturan lokal. Vercel harus di-deploy ulang setelah mengubah nilai env.

## Deployment

Project menggunakan Node.js 24 dan handler Vercel di `api/index.js`. Tantangan berjalan di simulator; input peserta tidak dieksekusi sebagai perintah OS. Dokumen Markdown dikecualikan dari deployment. File writeup panitia tidak ada di repo dan route `/WRITEUP_PANITIA.md` diblokir.

Pernyataan soal dan hint untuk CTFd ada di `SOAL_CTFd.md`.
