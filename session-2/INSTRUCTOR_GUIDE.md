# Catatan instruktur

Materi ini memakai pola challenge edukasi yang terinspirasi picoCTF. JaWT Scratchpad cocok sebagai perbandingan audit weak JWT secret dan perubahan klaim; Most Cookies cocok untuk diskusi session cookie Flask; SSTI1 untuk membedakan teks dengan template yang dievaluasi. Challenge ATO, business logic, XSS, dan PHP loose comparison adalah soal latihan buatan lab.

## Rundown yang disarankan (2–3 jam)

1. 10 menit: aturan scope, izin, tujuan dan writeup yang dapat direproduksi.
2. 15 menit: Burp proxy, HTTP history, Repeater, status code dan response body.
3. 20 menit: Session Relay. Tanyakan perubahan cookie sebelum/sesudah login.
4. 25 menit: JWT + reset token. Bedakan token authenticity dari authorization.
5. 20 menit: Checkout. Minta siswa hitung saldo dan bandingkan request dengan katalog.
6. 20 menit: SSTI. Mulai dari ekspresi matematika, lalu bahas batas sandbox.
7. 25 menit: XSS. Bandingkan tiga konteks di frame sandbox dan jelaskan same-origin.
8. 20 menit: PHP. Bandingkan input/hash string dan operator longgar/ketat.
9. 15 menit: siswa presentasikan satu writeup lengkap dan satu perbaikan.

Jangan bagikan writeup ini sebelum peserta mencoba hint. Demo menggunakan akun dummy masing-masing, bukan cookie guru atau akun nyata.

## PoC dan penjelasan

Writeup per challenge berada pada halaman private /instructor setelah login. Bagian sumber masalah, bukti request, dampak, dan remediation tersimpan di app/instructor/content.py. Source tidak disajikan oleh route peserta.

## Rangkuman payload dan hasil

- **Session Relay:** buka GET /target/session/bootstrap?sid=kelas-01, lalu POST /target/session/victim-login. Bandingkan nilai Cookie lab_sid. GET /target/session/profile menghasilkan role wali kelas dan flag karena ID sesi tidak dirotasi.
- **JWT:** POST /target/jwt/login dengan body JSON berisi username trainee untuk mendapat token awal. Decode header/payload, ubah role dari student ke admin, lalu tandatangani ulang HS256 dengan secret lemah lab. GET /target/jwt/admin menerima Bearer token dan mengembalikan flag.
- **Reset Window:** GET /target/ato/directory menampilkan ID dummy. POST /target/ato/request-reset untuk student lalu GET mailbox milik student. Token yang terbentuk mengikuti ID akun; gunakan token principal pada POST /target/ato/reset, lalu login di /target/ato/login. Reset tidak kedaluwarsa dan token tetap bisa digunakan.
- **SultanStore:** GET /target/business/catalog menunjukkan saldo dan harga FLAG_ITEM. Request awal POST /target/business/checkout berisi unit_price 5000. Ubah unit_price pada JSON menjadi 1; server menghitung total dari nilai client dan response menunjukkan success serta flag.
- **Announcement Builder:** POST /target/ssti/render dengan field template berisi {{ 7*7 }} menghasilkan output 49. Template {{ flag }} menampilkan flag. __class__ dan global bawaan seperti cycler tidak tersedia melalui sandbox.
- **Campus Noticeboard:** input pada reflected, stored atau hash DOM masuk ke HTML/innerHTML tanpa encoding. Gunakan JavaScript lokal yang mengirim pesan xss-proof ke parent; listener pada halaman utama mengembalikan flag. Frame sandbox tidak memiliki allow-same-origin; CSP menolak koneksi keluar dan submit form.
- **Loose Gate:** POST /php/type-juggling/ dengan password QNKCDZO membuat MD5 string numeric 0e..., sama secara loose dengan hash magic value 240610708. Response JSON menampilkan loose_match true dan strict_match false; bridge internal mengembalikan flag instance.

Flag dibuat untuk tiap akun dan instance, jadi nilai flag antar peserta tidak sama. Minta peserta salin flag yang benar-benar muncul pada response mereka, bukan menyalin satu flag dari dokumen.
