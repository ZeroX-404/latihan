# Cyber Lab LKS Jatim

Arena latihan web exploitation dengan **12 soal**: empat kategori, masing-masing punya Level 1 sampai 3. Tingkat kesulitan dan poin naik tiap level. Progress yang tampil di browser disimpan lokal di perangkat peserta.

## Kategori dan level

- SQL Injection: pencarian kantin, rapor, audit log
- Command Injection: cek server, arsip backup, snapshot monitor
- LFI / Path Traversal: mading, backup, portal arsip
- IDOR: e-rapor, invoice, catatan wali kelas

Setiap soal memiliki flag berbeda. Empat nama lama tetap dipakai untuk Level 1; Level 2 dan 3 memakai akhiran `_L2` dan `_L3`.

## Alur latihan dengan Burp Suite

Setiap kartu membuka URL dengan parameter contoh, misalnya `/idor-1?id=1` atau `/lfi-1?file=jadwal.txt`. Buka soal melalui browser yang memakai Burp Proxy, kirim parameter contoh dari form, lalu pilih request `/lab-api/<nama-soal>` di **Proxy → HTTP history → Send to Repeater**. Ubah nilai query seperti `id`, `file`, atau `q`, kirim ulang, lalu bandingkan respons JSON. Halaman soal dan request API muncul sebagai dua entri berbeda.

Contoh request API:

```http
GET /lab-api/sqli-3?q=Login+berhasil HTTP/2
Host: lks-web1-epens-projects.vercel.app
Accept: application/json
```

Browser biasanya menambahkan header lain secara otomatis. Saat latihan, fokuskan perubahan pada path dan query parameter. HTTP/2 juga normal; editor Burp dapat menampilkan representasi pesan yang mudah dibaca dan request dapat dikirim ke Repeater untuk diedit serta dikirim ulang.

## Cara kerja backend

Soal SQLi menjalankan query rentan pada engine SQLite sungguhan dengan tabel dan baris yang disiapkan untuk challenge. Database berada di memori pada instance fungsi Vercel dan dibuat ulang saat instance baru berjalan; layanan ini tidak menyimpan database permanen lintas instance. CMDi, LFI, dan IDOR memakai simulator terkontrol agar latihan tidak menjalankan perintah OS atau membaca file server.

Semua challenge dikirim melalui endpoint GET `/lab-api/<slug>` dan mengembalikan JSON berisi kategori, level, output, status flag, dan catatan respons. Endpoint ini dibuat agar request latihan mudah ditemukan di Burp dan dipindahkan ke Repeater.

## Acuan materi LKS Jatim

Materi ini latihan konsep dan alur request, bukan salinan soal lomba. Kisi-kisi Cyber Security Jatim 2025 mencantumkan IDOR, SQLi, Blind SQLi, dan LFI pada Web Exploitation serta menyatakan soal kompetisi bersifat rahasia. Arsip publik Jeopardy LKS Jatim 2024 dan writeup peserta untuk dua challenge Web memberi contoh pola lain: inspeksi source/session dan pemrosesan upload yang mengarah ke SSRF. Contoh tersebut berguna untuk memperluas latihan, tetapi tidak membuktikan bahwa soal 2025 sama.

- [Kisi-kisi Cyber Security LKS Jatim 2025 (salinan publik)](https://www.scribd.com/document/1002757994/18-Cyber-Security-Kisi2-Deskripsi-Teknis-LKS-Dikmen-Tk-Jatim-2025)
- [Repo Jeopardy LKS Jatim 2024](https://github.com/LKS-ID/2024-LKSP-Jawa-Timur-jeopardy/)
- [Writeup peserta LKS Jatim 2024 — bagian Web Exploitation](https://nakamura.hashnode.dev/writeup-lksp-cybersecurity-jawa-timur-2024)
- [Burp Proxy HTTP history](https://portswigger.net/burp/documentation/desktop/tools/proxy/http-history)
- [Burp Repeater](https://portswigger.net/burp/documentation/desktop/tools/repeater/http-messages)
- [Burp dan HTTP/2](https://portswigger.net/burp/documentation/desktop/http2)

## Environment variables

Isi setiap variabel dengan flag unik di Vercel. Jangan masukkan nilai flag ke GitHub.

`FLAG_SQLI`, `FLAG_SQLI_L2`, `FLAG_SQLI_L3`  
`FLAG_CMDI`, `FLAG_CMDI_L2`, `FLAG_CMDI_L3`  
`FLAG_LFI`, `FLAG_LFI_L2`, `FLAG_LFI_L3`  
`FLAG_IDOR`, `FLAG_IDOR_L2`, `FLAG_IDOR_L3`

`.env.example` mencantumkan nama variabel untuk pengaturan lokal. Vercel harus di-deploy ulang setelah mengubah nilai env.

## Deployment

Project menggunakan Node.js 24 dan handler Vercel di `api/index.js`. Input peserta tidak dieksekusi sebagai perintah OS. Dokumen Markdown dikecualikan dari deployment. File writeup panitia tidak ada di repo dan route `/WRITEUP_PANITIA.md` diblokir.

Pernyataan soal dan hint untuk CTFd ada di `SOAL_CTFd.md`.

