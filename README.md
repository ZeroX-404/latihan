# Cyber Lab LKS Jatim

Arena latihan web exploitation dengan **12 soal**: empat kategori, masing-masing punya Level 1 sampai 3. Tingkat kesulitan dan poin naik tiap level. Progress yang tampil di browser disimpan lokal di perangkat peserta.

## Kategori dan level

- SQL Injection: pencarian kantin, rapor, audit log
- Command Injection: cek server, arsip backup, snapshot monitor
- LFI / Path Traversal: mading, backup, portal arsip
- IDOR: e-rapor, invoice, catatan wali kelas

Setiap soal memiliki flag berbeda. Empat nama lama tetap dipakai untuk Level 1; Level 2 dan 3 memakai akhiran `_L2` dan `_L3`.

## Alur latihan dengan Burp Suite

Klik kartu tantangan untuk membuka halaman deskripsi. Tombol **Akses Tantangan** membuka situs target di tab baru; panduan di tab deskripsi mengingatkan peserta untuk kembali ke sana setelah menemukan flag. Situs target punya tampilan berbeda sesuai skenario: Kantin Digital, SIBEASISWA, LogTrack, NetCheck, BackupVault, MonitorX, Mading Digital, Portal Informasi, E-Arsip, dan portal SMK fiktif.

Buka target melalui browser yang memakai Burp Proxy. Di **Proxy → HTTP history**, kirim request yang relevan ke **Repeater**, ubah parameter atau bagian request yang sedang diuji, lalu bandingkan respons. Untuk SQLi, CMDi, LFI, serta IDOR Level 1, request utama berupa GET dengan query. IDOR Level 2 memuat record lewat `GET /idor-2/record` dan header `X-Invoice-Id`; Level 3 memakai `POST /idor-3/record` dengan JSON body `document_id`. Pada dua level IDOR tersebut, perhatikan juga request pendamping yang dimuat portal dan respons JSON-nya. Setelah memperoleh flag, kembali ke tab deskripsi lalu kirim lewat **Kirim Flag**.

Contoh request target:

```http
GET /sqli-3?q=Login+berhasil HTTP/2
Host: lks-web1-epens-projects.vercel.app
```

Request IDOR memakai bentuk berbeda pada tiap level: query `id`, header `X-Invoice-Id`, lalu JSON body `document_id`. Semua dapat diperiksa dan diubah melalui Burp Repeater. Level 1 melatih penggantian ID sederhana. Level 2 memakai referensi invoice yang ditemukan di respons aktivitas. Level 3 menambahkan kode lampiran Base64 pada respons notifikasi yang perlu diurai sebelum nilainya dipakai di JSON body. Ini melatih penelusuran request, pembacaan respons, dan pemahaman encoding sebelum mengubah objek.

## Cara kerja backend

Soal SQLi menjalankan query pada engine SQLite dengan tabel dan baris yang disiapkan untuk latihan. Hasil query menampilkan header kolom dan baris data agar peserta bisa mencocokkan definisi schema dengan nilai record. Database berada di memori instance fungsi Vercel dan tidak disimpan permanen lintas instance. CMDi, LFI, dan IDOR menggunakan simulator dengan data serta operasi yang dibatasi; input tidak menjalankan perintah OS sungguhan atau membaca file server. CMDi menampilkan keluaran dari shell simulator, sedangkan LFI menggunakan sistem file virtual dan menampilkan directory listing untuk direktori. Data IDOR berupa record contoh pada simulator, bukan database sekolah. Portal tetap mengirim request HTTP normal sehingga peserta dapat mempelajari request query, header, JSON body, HTTP history, dan Repeater di Burp.

Halaman deskripsi tantangan terpisah dari situs target. Sebagian target melakukan request AJAX ke endpoint record, sedangkan halaman detail menangani submit flag melalui POST. Endpoint API lama `/lab-api/*` tetap tidak digunakan.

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
