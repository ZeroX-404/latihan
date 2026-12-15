# LKS Web Exploitation Lab — Session 2

Lab web untuk latihan terkontrol dengan alur browser → Burp HTTP history → Repeater. Tujuh topik: session fixation, JWT dan otorisasi, password reset/account takeover, business logic, Jinja SSTI, tiga konteks XSS, serta PHP 8.3 type juggling.

## Yang tersedia

- Akun peserta dengan kode undangan; progres, state challenge, dan flag terpisah per peserta.
- Halaman misi memberi request awal dan langkah Burp, tetapi tidak membocorkan flag atau writeup.
- Hint dapat dibuka bertingkat. Flag diterima melalui form submit pada challenge page.
- Mode instruktur di /instructor/login dilindungi password hash dari environment.
- Seluruh akun, saldo, mailbox, dan data profil di target merupakan data sintetis untuk lab.
- XSS berjalan dalam iframe sandbox tanpa same-origin, koneksi keluar, atau akses cookie.
- PHP 8.3 berjalan sebagai PHP-FPM di belakang Nginx; ia bukan tiruan PHP di Python.
- PostgreSQL menyimpan akun, sesi platform, state/flag instance, progres, submissions, hints, dan rate-limit hits.

## Jalankan lokal

Butuh Docker Engine dengan Compose. Salin .env.example menjadi .env. Buat hash password instruktur dengan perintah:

    python -c "from werkzeug.security import generate_password_hash; print(generate_password_hash('ganti-password-ini'))"

Masukkan hasilnya pada INSTRUCTOR_PASSWORD_HASH. Untuk compose, environment LAB_INVITE_CODE awal adalah LOCAL-LKS-2026. Ganti nilai default rahasia lokal sebelum membuka jaringan.

Bangun dan jalankan PostgreSQL serta aplikasi:

    docker compose up --build -d db
    docker compose run --rm --entrypoint /opt/venv/bin/flask web --app wsgi:app db upgrade
    docker compose up --build

Buka http://localhost:8080 dan daftarkan akun menggunakan kode undangan. PHP target berada di /php/type-juggling/. Mode instruktur berada di /instructor/login.

Jalankan tes Python:

    python -m venv .venv
    .\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
    .\.venv\Scripts\python.exe -m pytest -q

Tes PHP akan dilewati di host tanpa PHP CLI; verifikasi penuh PHP-FPM membutuhkan Docker.

## Deployment Vercel

Set framework Vercel ke Container agar root Dockerfile yang dipakai. PostgreSQL perlu disediakan lewat provider Marketplace, misalnya Neon, lalu DATABASE_URL dipasang di project environment. Isi juga SECRET_KEY, FLAG_MASTER_KEY, LAB_INVITE_CODE, INSTRUCTOR_PASSWORD_HASH, PHP_INTERNAL_SECRET dan APP_ENV=production. Gunakan connection string pooled untuk serverless-style scaling bila provider memberikannya.

Jalankan migration terhadap database production sekali sebelum menerima peserta, melalui environment yang sama:

    flask --app wsgi:app db upgrade

Jangan menaruh .env, writeup, flag hasil produksi, atau hash password instruktur di repository publik. Repo ini memuat source challenge dan kunci latihan statis untuk JWT; akses source sebaiknya private. Sebelum kelas, uji /healthz, registrasi kode undangan, seluruh target dan mode instruktur pada deployment.

Container Runtime Vercel masih Beta pada dokumentasi yang diperiksa 15 Desember 2026. Container harus merespons pada PORT, dan deployment perlu diverifikasi di project Vercel yang sebenarnya; dokumentasi di sini bukan bukti deployment sudah dilakukan.

## Referensi latihan

- picoCTF 2019 JaWT Scratchpad memperkenalkan audit JWT, secret signing lemah dan klaim identitas: https://picoctf2019.haydenhousen.com/web-exploitation/jawt-scratchpad
- picoCTF 2021 Most Cookies mengajak peserta memeriksa cookie sesi Flask dan dampak secret signing lemah: https://ctftime.org/writeup/27376
- PicoCTF SSTI1 menjadi rujukan konsep input yang dievaluasi sebagai template: https://p4wnda.github.io/blog/posts/picoctf-SSTI1/
- Topik reset token, manipulasi checkout, XSS sandbox, dan PHP loose comparison di lab ini adalah skenario edukasi orisinal yang terinspirasi pola umum web CTF; bukan salinan soal picoCTF atau klaim soal LKS Jatim tahun tertentu.

Semua aktivitas dibatasi ke instance lab yang dibuat untuk akun peserta. Jangan gunakan payload dan endpoint ini terhadap sistem pihak lain.
