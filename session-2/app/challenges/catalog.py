CHALLENGES = [
    {"slug": "session", "name": "Session Relay", "category": "Session Management", "difficulty": "Easy", "points": 100,
     "description": "Portal praktikum memakai cookie sesi lab yang dapat dipilih sebelum login. Buktikan apakah ID sesi berubah setelah akun dummy masuk.",
     "objective": "Tunjukkan bahwa sesi target tetap memakai ID yang sudah ditentukan sebelumnya.",
     "target": "/target/session", "hints": ["Bandingkan cookie `lab_sid` sebelum dan setelah simulasi login.", "Coba mulai sesi dengan nilai `sid` yang kamu pilih, lalu kirim ulang request login di Repeater.", "Endpoint target memakai cookie khusus challenge; cookie autentikasi platform terpisah."],
     "target_request": "GET /target/session/bootstrap?sid=STUDENT-SESSION-01 HTTP/1.1"},
    {"slug": "jwt", "name": "Signed, Not Trusted", "category": "JWT", "difficulty": "Medium", "points": 150,
     "description": "API inventaris memberi token bertanda tangan untuk pengguna biasa. Panel admin mempercayai klaim role dari token.",
     "objective": "Analisis header, payload, signature, dan otorisasi endpoint admin.", "target": "/target/jwt", "hints": ["Ambil token milik akun lab biasa dan decode tiga bagiannya.", "Uji apakah signature memakai secret yang dapat ditebak dengan wordlist kecil buatan lab.", "Periksa apakah server mengikat role ke identitas di database."],
     "target_request": "POST /target/jwt/login HTTP/1.1\nContent-Type: application/json\n\n{\"username\":\"trainee\"}"},
    {"slug": "account-takeover", "name": "Reset Window", "category": "Account Takeover", "difficulty": "Medium", "points": 150,
     "description": "Portal sekolah menyediakan reset kata sandi dengan mailbox simulasi. Token reset disusun dari nomor akun dan tidak kedaluwarsa.",
     "objective": "Ambil alih akun dummy `principal` hanya di instance lab milikmu.", "target": "/target/account-takeover", "hints": ["Periksa direktori akun dan minta reset untuk akun `student`.", "Mailbox simulasi menunjukkan token milik student. Bandingkan token dengan nomor akun di direktori.", "Uji token yang dapat diprediksi pada akun principal. Periksa apakah token tetap bisa dipakai ulang."],
     "target_request": "GET /target/ato/directory HTTP/1.1"},
    {"slug": "business-logic", "name": "SultanStore Checkout", "category": "Business Logic", "difficulty": "Medium", "points": 150,
     "description": "Toko latihan memiliki saldo virtual, voucher, kuantitas, dan checkout. Server menerima sebagian nilai harga dari request browser.",
     "objective": "Dapatkan produk `FLAG_ITEM` dengan memanipulasi alur checkout.", "target": "/target/business-logic", "hints": ["Capture request checkout di Burp dan bandingkan harga katalog dengan JSON request.", "Uji harga yang dikirim client dan batas quantity; transaksi hanya memakai saldo virtual.", "Cek apakah voucher yang sama bisa dipakai berulang."],
     "target_request": "POST /target/business/checkout HTTP/1.1\nContent-Type: application/json\n\n{\"items\":[{\"sku\":\"FLAG_ITEM\",\"unit_price\":5000,\"quantity\":1}]}"},
    {"slug": "ssti", "name": "Announcement Builder", "category": "SSTI", "difficulty": "Medium", "points": 150,
     "description": "Generator pengumuman memproses template Jinja yang berasal dari input. Sandbox sengaja hanya menyediakan context aman.",
     "objective": "Buktikan evaluasi template dan temukan flag dari context terbatas.", "target": "/target/ssti", "hints": ["Mulai dengan ekspresi matematika sederhana di dalam delimiter template.", "Input dievaluasi sebagai template, bukan sekadar data teks.", "Periksa variabel yang disediakan context; akses objek Python dan filesystem dibatasi."],
     "target_request": "POST /target/ssti/render HTTP/1.1\nContent-Type: application/x-www-form-urlencoded\n\ntemplate={{ 7*7 }}"},
    {"slug": "xss", "name": "Campus Noticeboard", "category": "XSS", "difficulty": "Medium", "points": 150,
     "description": "Papan profil dan komentar menampilkan konten melalui tiga jalur berbeda: reflected, stored, dan DOM-based.",
     "objective": "Buktikan JavaScript berjalan di iframe sandbox tanpa mengakses cookie atau jaringan.", "target": "/target/xss", "hints": ["Periksa konteks output untuk parameter nama dan komentar.", "Tiap varian dirender pada iframe `sandbox=allow-scripts` tanpa `allow-same-origin`.", "Kirim proof lokal dengan `postMessage`; koneksi keluar dan form submit diblokir."],
     "target_request": "GET /target/xss?name=visitor HTTP/1.1"},
    {"slug": "type-juggling", "name": "Loose Gate", "category": "PHP Type Juggling", "difficulty": "Medium", "points": 150,
     "description": "Endpoint login PHP 8 membandingkan hash dengan operator loose. Request benar-benar melewati Nginx ke PHP-FPM.",
     "objective": "Buktikan numeric-string atau magic-hash comparison, lalu bandingkan dengan strict check.", "target": "/php/type-juggling/", "hints": ["Kirim nilai sebagai string dan sebagai angka; amati perubahan tipe setelah decode JSON.", "Bandingkan operator `==` dengan `===` untuk hash yang diawali `0e`.", "PHP memakai secret khusus challenge; autentikasi utama platform tetap berada di Flask."],
     "target_request": "POST /php/type-juggling/ HTTP/1.1\nContent-Type: application/x-www-form-urlencoded\n\npassword=welcome123"},
]

LEVELS = {
    "session": 1,
    "jwt": 2,
    "account-takeover": 2,
    "business-logic": 2,
    "ssti": 2,
    "xss": 3,
    "type-juggling": 3,
}
TARGETS = {
    "session": "/target/session/bootstrap?sid=STUDENT-SESSION-01",
    "jwt": "/target/jwt/login",
    "account-takeover": "/target/ato/directory",
    "business-logic": "/target/business/catalog",
    "ssti": "/target/ssti",
    "xss": "/target/xss/reflected?name=visitor",
    "type-juggling": "/php/type-juggling/",
}
for challenge in CHALLENGES:
    challenge["level"] = LEVELS[challenge["slug"]]
    challenge["target"] = TARGETS[challenge["slug"]]

BY_SLUG = {item["slug"]: item for item in CHALLENGES}
