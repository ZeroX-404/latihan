# Cyber Lab LKS Jatim

Arena latihan web exploitation dengan **12 soal**: empat kategori, masing-masing punya Level 1 sampai 3. Tingkat kesulitan dan poin naik tiap level. Progress yang tampil di browser disimpan lokal di perangkat peserta.

## Kategori dan level

- SQL Injection: pencarian kantin, rapor, audit log
- Command Injection: cek server, arsip backup, snapshot monitor
- LFI / Path Traversal: mading, backup, portal arsip
- IDOR: e-rapor, invoice, catatan wali kelas

Setiap soal memiliki flag berbeda. Empat nama lama tetap dipakai untuk Level 1; Level 2 dan 3 memakai akhiran `_L2` dan `_L3`.

## Alur latihan dengan Burp Suite

Klik kartu challenge untuk membuka halaman deskripsi seperti platform CTF. Tombol **Access Challenge** membuka target terpisah, misalnya `/idor-1?id=1` atau `/lfi-1?file=jadwal.txt`. Target ini memakai query parameter sungguhan di URL. Buka melalui browser yang memakai Burp Proxy, pilih request `GET /<slug>?<parameter>` di **Proxy → HTTP history → Send to Repeater**, lalu ubah nilainya dan bandingkan respons server. Setelah menemukan flag dari target, kembali ke halaman deskripsi dan kirim lewat **Submit Flag**.

Contoh request target:

```http
GET /sqli-3?q=Login+berhasil HTTP/2
Host: lks-web1-epens-projects.vercel.app
```

Browser biasanya menambahkan header lain secara otomatis. Saat latihan, fokuskan perubahan pada path dan query parameter. SQLi, CMDi, dan LFI menampilkan halaman target dengan hasil pemrosesan server. IDOR menampilkan portal akademik berbentuk HTML dengan data record, tetapi request tetap GET seperti `/idor-1?id=1`; ubah nilai `id` langsung di Repeater untuk membandingkan record. HTTP/2 juga normal; kirim request dari HTTP history ke Repeater untuk diedit serta dikirim ulang.

## Cara kerja backend

Soal SQLi menjalankan query rentan pada engine SQLite sungguhan dengan tabel dan baris yang disiapkan untuk challenge. Database berada di memori pada instance fungsi Vercel dan dibuat ulang saat instance baru berjalan; layanan ini tidak menyimpan database permanen lintas instance. CMDi, LFI, dan IDOR memakai simulator terkontrol agar latihan tidak menjalankan perintah OS atau membaca file server. Input ping normal menghasilkan respons ping; keluaran command injection menampilkan hasil command di bawahnya. LFI membaca isi file virtual dan membuat directory listing saat path mengarah ke folder. Respons IDOR berupa halaman portal akademik yang menampilkan ID dokumen, pemilik, dan isi record agar peserta dapat membandingkan objek seperti pengguna portal. Form pencarian memakai method GET dan parameter `id`; karena itu request halaman langsung terlihat dan dapat diubah di Burp Repeater.

Halaman detail challenge terpisah dari target. Request target langsung menuju `/<slug>?<parameter>` dan mengembalikan respons aplikasi yang sesuai kategorinya. Tidak ada endpoint JSON latihan terpisah; peserta menguji request target langsung dengan Burp. Submit flag memakai POST terpisah dan hanya memberi status benar atau salah.

## Acuan materi LKS Jatim

Materi ini latihan konsep dan alur request, bukan salinan soal lomba. Kisi-kisi Cyber Security Jatim 2025 mencantumkan IDOR, SQLi, Blind SQLi, dan LFI pada Web Exploitation serta menyatakan soal kompetisi bersifat rahasia. Arsip publik Jeopardy LKS Jatim 2024 dan writeup peserta untuk dua challenge Web memberi contoh pola lain: inspeksi source/session dan pemrosesan upload yang mengarah ke SSRF. Contoh tersebut berguna untuk memperluas latihan, tetapi tidak membuktikan bahwa soal 2025 sama.

- [Kisi-kisi Cyber Security LKS Jatim 2025 (salinan publik)](https://www.scribd.com/document/1002757994/18-Cyber-Security-Kisi2-Deskripsi-Teknis-LKS-Dikmen-Tk-Jatim-2025)
- [Repo Jeopardy LKS Jatim 2024](https://github.com/LKS-ID/2024-LKSP-Jawa-Timur-jeopardy/)
- [Writeup peserta LKS Jatim 2024 — bagian Web Exploitation](https://nakamura.hashnode.dev/writeup-lksp-cybersecurity-jawa-timur-2024)
- [Burp Proxy HTTP history](https://portswigger.net/burp/documentation/desktop/tools/proxy/http-history)
- [Burp Repeater](https://portswigger.net/burp/documentation/desktop/tools/repeater/http-messages)
- [Burp dan HTTP/2](https://portswigger.net/burp/documentation/desktop/http2)

## Environment variables

Ada **12 flag**, bukan 4 seperti versi awal. Isi semuanya di Vercel → Settings → Environment Variables, untuk environment Production (centang juga Preview kalau dipakai untuk testing). Jangan masukkan nilai flag ke GitHub.

`FLAG_SQLI`, `FLAG_SQLI_L2`, `FLAG_SQLI_L3`  
`FLAG_CMDI`, `FLAG_CMDI_L2`, `FLAG_CMDI_L3`  
`FLAG_LFI`, `FLAG_LFI_L2`, `FLAG_LFI_L3`  
`FLAG_IDOR`, `FLAG_IDOR_L2`, `FLAG_IDOR_L3`

`.env.example` mencantumkan nama variabel untuk pengaturan lokal.

**Penting — penyebab paling umum soal kelihatan "rusak":** Vercel tidak pernah menerapkan perubahan env variable ke deployment yang sudah jalan. Setiap kali kamu menambah atau mengubah env, kamu wajib klik **Redeploy** (jangan pakai cache build lama) supaya nilai barunya kepakai. Kalau project ini kelanjutan dari versi lama yang cuma punya 4 flag, 8 flag baru (`*_L2`, `*_L3`) kemungkinan besar belum pernah ditambahkan — itu bikin semua soal Level 2 dan Level 3 kelihatan normal saat dibuka, tapi balikin error pas di-submit.

**Cara cek sebelum dibagikan ke peserta:** buka `<url-kamu>/_status`. Halaman ini menampilkan 12 flag mana saja yang sudah/belum diset dan apakah SQLite tersedia di runtime, tanpa membocorkan nilai flag-nya. Halaman ini tidak ditautkan di navigasi mana pun. Supaya tidak sembarang orang bisa buka, set env `STATUS_KEY` lalu akses `/_status?key=<STATUS_KEY>`; kalau `STATUS_KEY` belum diset, halaman tetap kebuka tanpa key (dan akan bilang begitu di bagian atas halaman).

## Deployment

Project menggunakan Node.js 24 dan handler Vercel di `api/index.js`. Input peserta tidak dieksekusi sebagai perintah OS. Dokumen Markdown dikecualikan dari deployment. File writeup panitia tidak ada di repo dan route `/WRITEUP_PANITIA.md` diblokir.

Server tidak akan mati total kalau satu bagian gagal: `node:sqlite` dimuat dengan fallback, jadi kalau suatu saat runtime Node di server berubah dan SQLite tidak tersedia, hanya tiga soal SQLi yang memberi pesan "belum siap" — soal CMDi, LFI, dan IDOR tetap jalan. Begitu juga satu flag yang belum diset: hanya soal itu yang mengembalikan error (503, pesannya umum ke peserta), bukan seluruh situs. Alasan sebenarnya selalu tercatat di Vercel → project kamu → **Logs**, bukan diekspos ke peserta.

Pernyataan soal dan hint untuk CTFd ada di `SOAL_CTFd.md`.
