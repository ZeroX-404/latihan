# Deployment checklist

## Prasyarat

- Repository source disimpan private karena source menyimpan weak JWT lab key dan jawaban instruktur.
- Vercel project menggunakan Container Runtime dan project framework disetel ke Container supaya root Dockerfile dipakai.
- PostgreSQL dibuat dari provider Marketplace dan DATABASE_URL tersedia pada Production, Preview, serta Development sesuai kebutuhan.
- Environment production: APP_ENV=production, DATABASE_URL, SECRET_KEY, FLAG_MASTER_KEY, LAB_INVITE_CODE, INSTRUCTOR_PASSWORD_HASH, PHP_INTERNAL_SECRET.

Buat tiga secret random yang berbeda. Jangan pakai default .env.example. Password instruktur diubah menjadi hash Werkzeug, bukan plaintext.

## Urutan rilis

1. Build image OCI dari Dockerfile.
2. Jalankan migration ke Neon sekali dengan DATABASE_URL production.
3. Deploy ke project Vercel.
4. Pastikan health endpoint membalas JSON status ok.
5. Daftarkan test user, buka setiap challenge, coba flow target di Burp Repeater dan submit flag.
6. Verifikasi /instructor/ mengarahkan peserta ke login, writeup tidak tampil di mode peserta, dan password hash benar membuka halaman instruktur.
7. Verifikasi request PHP mengandung runtime PHP 8.3 dan flag hanya keluar untuk lab_instance milik user itu.
8. Hapus test account dan reset instance sebelum kelas.

## Perilaku runtime

Nginx listen pada PORT yang diteruskan oleh platform. Nginx mengirim aplikasi web ke Gunicorn/Flask dan endpoint type-juggling ke PHP-FPM. Proses dikelola Supervisor. App filesystem tidak menyimpan state peserta; PostgreSQL menyimpan state dan flag per instance. Container dapat dihentikan dan dibuat ulang tanpa menghapus progres.

Container Runtime Vercel saat riset ini masih Beta. Uji cold start, batas durasi, koneksi Neon, dan SIGTERM pada akun project sebelum kelas. Tidak ada URL produksi yang diklaim di repo ini sampai deployment terverifikasi.
