const path = require('node:path').posix;

// node:sqlite is stable on Node 24 (the version pinned in package.json), but
// this require is wrapped so a misconfigured Node runtime on the host
// degrades the SQLi challenges instead of crashing every route on the site.
let DatabaseSync = null;
let sqliteLoadError = null;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch (error) {
  sqliteLoadError = error;
  console.error('[boot] node:sqlite unavailable:', error.message);
}

const REQUIRED_FLAG_KEYS = [
  'FLAG_SQLI', 'FLAG_SQLI_L2', 'FLAG_SQLI_L3',
  'FLAG_CMDI', 'FLAG_CMDI_L2', 'FLAG_CMDI_L3',
  'FLAG_LFI', 'FLAG_LFI_L2', 'FLAG_LFI_L3',
  'FLAG_IDOR', 'FLAG_IDOR_L2', 'FLAG_IDOR_L3'
];

class MissingFlagError extends Error {
  constructor(key) {
    super('Missing required environment variable: ' + key);
    this.key = key;
  }
}

const F = key => {
  const value = process.env[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new MissingFlagError(key);
  }
  return value;
};

// One real SQLite database per challenge and warm serverless instance.
// Vercel can replace or scale instances, so each new instance is seeded again.
const sqlDatabases = new Map();

const esc = value => String(value).replace(/[&<>"']/g, char => '&#' + char.charCodeAt(0) + ';');
const rowsText = rows => rows.length
  ? rows.map(row => Object.values(row).map(value => String(value)).join('   |   ')).join('\n')
  : 'Kueri berhasil dijalankan, tetapi belum ada hasil.';
const result = (output, solved, note, extra) => ({ output, solved: !!solved, note: note || '', ...(extra || {}) });
const field = (name, label, placeholder, value) =>
  '<label class="field"><span>' + esc(label) + '</span><input name="' + esc(name) +
  '" value="' + esc(value || '') + '" placeholder="' + esc(placeholder) +
  '" autocomplete="off" spellcheck="false"></label>';

function sqlQuery(envKey, setup, makeQuery, params) {
  if (!DatabaseSync) {
    throw new Error('SQLite tidak tersedia di runtime Node saat ini (' + (sqliteLoadError && sqliteLoadError.message) + ').');
  }
  const flag = F(envKey);
  let db = sqlDatabases.get(envKey);
  try {
    if (!db) {
      db = new DatabaseSync(':memory:');
      setup(db, flag);
      sqlDatabases.set(envKey, db);
    }
    const rows = db.prepare(makeQuery(params)).all();
    const output = rowsText(rows);
    return result(output, output.includes(flag), output.includes(flag) ? 'Flag ditemukan di hasil query.' : '');
  } catch (error) {
    if (db && !sqlDatabases.has(envKey)) db.close();
    return result('Database: ' + error.message, false);
  }
}

function sql1(params) {
  return sqlQuery('FLAG_SQLI', (db, flag) => {
    db.exec("CREATE TABLE menu(nama TEXT, harga INT); INSERT INTO menu VALUES('Rawon',15000),('Rujak Cingur',12000),('Es Dawet',5000); CREATE TABLE brankas_bu_kantin(isi TEXT);");
    db.prepare('INSERT INTO brankas_bu_kantin VALUES(?)').run(flag);
  }, p => "SELECT nama, harga FROM menu WHERE nama LIKE '%" + (p.get('q') || '') + "%'", params);
}

function sql2(params) {
  return sqlQuery('FLAG_SQLI_L2', (db, flag) => {
    db.exec("CREATE TABLE rapor(id INTEGER, nama TEXT, kelas TEXT); INSERT INTO rapor VALUES(1006,'Sari','XI RPL'),(1007,'Kamu','XI RPL'),(1008,'Budi','XI TKJ'); CREATE TABLE catatan_khusus(ref TEXT, pemilik TEXT, isi TEXT);");
    db.prepare('INSERT INTO catatan_khusus VALUES(?,?,?)').run('A-17', 'Panitia', flag);
  }, p => 'SELECT id, nama, kelas FROM rapor WHERE id=' + (p.get('id') || '1007'), params);
}

function sql3(params) {
  return sqlQuery('FLAG_SQLI_L3', (db, flag) => {
    db.exec("CREATE TABLE audit_log(id INTEGER, event TEXT, actor TEXT, note TEXT); INSERT INTO audit_log VALUES(1,'Login berhasil','siswa','Portal aktif'),(2,'File diunduh','admin','Arsip diperbarui'); CREATE TABLE arsip_rahasia(id INTEGER, label TEXT, detail TEXT, key TEXT);");
    db.prepare('INSERT INTO arsip_rahasia VALUES(?,?,?,?)').run(9001, 'Laporan internal', 'Cadangan evaluasi', flag);
  }, p => "SELECT id, event, actor, note FROM audit_log WHERE event LIKE '%" + (p.get('q') || '') + "%'", params);
}

function pingHost(host) {
  const target = String(host || '127.0.0.1').trim();
  if (/^(127\.0\.0\.1|localhost|::1)$/.test(target)) {
    return {
      ok: true,
      output: 'PING ' + target + ' (' + target + ') 56(84) bytes of data.\n64 bytes from ' + target + ': icmp_seq=1 ttl=64 time=0.1 ms\n--- ' + target + ' ping statistics ---\n1 packets transmitted, 1 received, 0% packet loss'
    };
  }
  return { ok: false, output: 'ping: ' + target + ': Name or service not known' };
}

function executeVirtualCommand(command, files, allowed, flagFiles) {
  const parts = String(command || '').trim().split(/ +/).filter(Boolean);
  const bin = (parts.shift() || '').toLowerCase();
  const args = parts.map(part => part.replace(/^\.\//, ''));
  if (!allowed.includes(bin)) return result('sh: ' + (bin || 'command') + ': command not found', false);
  if (bin === 'ls' || bin === 'find') {
    const visible = Object.keys(files).filter(name => !name.startsWith('.'));
    return result(visible.join('\n') || '(kosong)', false);
  }
  if (bin === 'id') return result('uid=1000(www-data) gid=1000(www-data) groups=1000(www-data)', false);
  if (bin === 'whoami') return result('www-data', false);
  const file = args.find(arg => Object.prototype.hasOwnProperty.call(files, arg));
  if (!file) return result(bin + ': cannot open file: No such file or directory', false);
  const contents = String(files[file]);
  const isFlagFile = flagFiles.includes(file);
  if (bin === 'base64') return result(Buffer.from(contents).toString('base64'), isFlagFile);
  const visible = bin === 'head' ? contents.split(/\r?\n/).slice(0, 10).join('\n') : contents;
  return result(visible, isFlagFile);
}

function virtualCommand(raw, files, allowed, substitution, flagFiles) {
  const source = String(raw || '127.0.0.1');
  if (/\s/.test(source)) return result('ping: invalid host argument (literal spaces are blocked by this endpoint)', false);
  const ifs = '$' + '{IFS}';
  const expanded = source.replaceAll(ifs, ' ').replaceAll('$IFS$9', ' ');

  if (substitution) {
    const match = expanded.match(/\$\(([^)]*)\)/);
    if (match) {
      const commandResult = executeVirtualCommand(match[1], files, allowed, flagFiles);
      const host = expanded.replace(match[0], commandResult.output.trim()) || '127.0.0.1';
      const response = pingHost(host);
      return result(response.output, commandResult.solved, commandResult.note);
    }
  }

  const operator = expanded.match(/;|\|\||&&|\|/);
  if (!operator) return result(pingHost(expanded).output, false);

  const index = operator.index;
  const host = expanded.slice(0, index) || '127.0.0.1';
  const response = pingHost(host);
  const command = expanded.slice(index + operator[0].length);
  const shouldRun = operator[0] === ';' || operator[0] === '|' ||
    (operator[0] === '&&' && response.ok) || (operator[0] === '||' && !response.ok);
  if (!shouldRun) return result(response.output, false);

  const commandResult = executeVirtualCommand(command, files, allowed, flagFiles);
  return result(response.output + '\n' + commandResult.output, commandResult.solved, commandResult.note);
}

function cmd1(params) {
  const files = {
    'index.js': 'Halaman lab.',
    'catatan.txt': 'Spasi diblokir. Coba ekspansi shell.',
    'flag_9c1e.txt': F('FLAG_CMDI')
  };
  return virtualCommand(params.get('host') || '', files, ['ls', 'cat', 'id', 'whoami'], false, ['flag_9c1e.txt']);
}

function cmd2(params) {
  const input = params.get('host') || '';
  if (input.includes(';') || /cat/i.test(input)) return result('Ditolak: operator atau nama perintah masuk daftar blokir.', false);
  const files = {
    'readme.txt': 'Backup otomatis tersimpan di arsip-17.log.',
    'arsip-17.log': F('FLAG_CMDI_L2')
  };
  return virtualCommand(input, files, ['ls', 'head', 'more', 'id', 'whoami'], false, ['arsip-17.log']);
}

function cmd3(params) {
  const input = params.get('host') || '';
  if (input.includes(';') || /cat|head/i.test(input)) return result('Ditolak: filter memblokir separator dan perintah tertentu.', false);
  const files = {
    'health.log': 'Probe lab berjalan normal.',
    'snapshot.bin': F('FLAG_CMDI_L3')
  };
  return virtualCommand(input, files, ['ls', 'base64', 'more', 'id', 'whoami'], true, ['snapshot.bin']);
}

function readVirtualFile(target, files) {
  const normalized = path.normalize(target).replace(/\/+$/, '') || '/';
  if (Object.prototype.hasOwnProperty.call(files, normalized)) return String(files[normalized]);

  const prefix = normalized === '/' ? '/' : normalized + '/';
  const entries = new Map();
  for (const filePath of Object.keys(files)) {
    if (!filePath.startsWith(prefix)) continue;
    const relative = filePath.slice(prefix.length);
    if (!relative) continue;
    const parts = relative.split('/');
    const isDirectory = parts.length > 1;
    const name = parts[0] + (isDirectory ? '/' : '');
    entries.set(name, isDirectory);
  }

  if (entries.size) {
    const rows = [...entries.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, isDirectory]) =>
      (isDirectory ? 'drwxr-xr-x' : '-rw-r--r--') + '  1 www-data www-data  ' + (isDirectory ? '4096' : '128') + '  ' + name
    );
    return 'Index of ' + prefix + '\n\nName                         Type         Size\n' + rows.join('\n');
  }

  return 'Warning: include(' + normalized + '): Failed to open stream: No such file or directory';
}

function lfi1(params) {
  const file = params.get('file') || 'jadwal.txt';
  const files = {
    '/var/www/pages/jadwal.txt': 'Senin: upacara. Jumat: pramuka.',
    '/var/www/pages/info.txt': 'Mading digital SMK.',
    '/var/log/access.log': 'GET /mading HTTP/1.1 200\nGET /jadwal.txt HTTP/1.1 200',
    '/etc/passwd': 'root:x:0:0:root:/root:/bin/sh\npanitia:x:1000:1000:Panitia Arsip:/home/panitia:/bin/sh',
    '/home/panitia/profile.txt': 'Akun panitia menyimpan arsip pribadi di home directory.',
    '/home/panitia/flag.txt': F('FLAG_LFI')
  };
  const filtered = file.replace(/\.\.\//g, '');
  const target = path.normalize(path.join('/var/www/pages', filtered));
  const output = readVirtualFile(target, files);
  return result(output, output.includes(F('FLAG_LFI')));
}

function lfi2(params) {
  const file = params.get('file') || 'pengumuman.txt';
  const files = {
    '/srv/site/pages/pengumuman.txt': 'Portal informasi sekolah.',
    '/srv/site/pages/kontak.txt': 'Hubungi admin lab.',
    '/srv/private/backup-l2.txt': F('FLAG_LFI_L2')
  };
  const filtered = file.replace(/\.\.\//g, '').replace(/\\/g, '/');
  const target = path.normalize(path.join('/srv/site/pages', filtered));
  const output = readVirtualFile(target, files);
  return result(output, output.includes(F('FLAG_LFI_L2')));
}

function lfi3(params) {
  const file = params.get('file') || 'beranda.txt';
  const files = {
    '/opt/portal/pages/beranda.txt': 'Portal arsip digital.',
    '/opt/portal/pages/tentang.txt': 'Dokumen publik.',
    '/opt/portal/private/flag-l3.txt': F('FLAG_LFI_L3')
  };
  const filtered = file.replace(/\.\.\//g, '');
  let decoded;
  try { decoded = decodeURIComponent(filtered); }
  catch { return result('400 Bad Request: malformed percent-encoding in file path.', false); }
  const target = path.normalize(path.join('/opt/portal/pages', decoded));
  const output = readVirtualFile(target, files);
  return result(output, output.includes(F('FLAG_LFI_L3')));
}

function idor1(params) {
  const data = {
    1: ['Kamu (siswa)', 'Nilai: 80'],
    2: ['Wali Kelas', F('FLAG_IDOR')],
    3: ['Budi', 'Nilai: 75']
  };
  const id = params.get('id') || '1';
  if (!Object.prototype.hasOwnProperty.call(data, id)) return result('Rapor tidak ditemukan.', false, '', { record: null, requestedId: id });
  const row = data[id];
  return result('Rapor berhasil diambil.', row[1] === F('FLAG_IDOR'), '', { record: { id: Number(id), owner: row[0], rapor: row[1] } });
}

function idor2(params) {
  const invoices = {
    'INV-2026-0412': ['Milikmu', 'Tagihan kegiatan kelas: lunas. Batch pembayaran: PENSI-17.'],
    'INV-ARCH-6F2A9C': ['Arsip panitia', F('FLAG_IDOR_L2')],
    'INV-2026-1138': ['Budi', 'Tagihan kegiatan kelas: belum lunas.']
  };
  const ref = params.get('id') || 'INV-2026-0412';
  if (!Object.prototype.hasOwnProperty.call(invoices, ref)) return result('Invoice tidak ditemukan.', false, '', { record: null, requestedId: ref });
  const row = invoices[ref];
  return result('Invoice berhasil diambil.', row[1] === F('FLAG_IDOR_L2'), '', { record: { id: ref, owner: row[0], detail: row[1] } });
}

function idor3(params) {
  const docs = {
    'DOC-4B7A-92': ['student-1007', 'Nilai rapor: 80.'],
    'NOTE-9D2F-A71C': ['teacher-9001', F('FLAG_IDOR_L3')],
    'PUB-3381': ['public', 'Jadwal ujian tersedia.']
  };
  const doc = params.get('id') || 'DOC-4B7A-92';
  if (!Object.prototype.hasOwnProperty.call(docs, doc)) return result('Dokumen tidak ditemukan.', false, '', { record: null, requestedId: doc });
  const row = docs[doc];
  return result('Dokumen berhasil diambil.', row[1] === F('FLAG_IDOR_L3'), '', { record: { id: doc, owner: row[0], isi: row[1] } });
}

const challenges = [
  { slug: 'sqli-1', env: 'FLAG_SQLI', level: 1, category: 'SQL Injection', title: 'Brankas Bu Kantin', points: 100, description: 'Kantin sekolah baru memindahkan menunya ke katalog digital. Siswa bisa mencari makanan dan melihat harga yang tersedia.', objective: 'Temukan isi brankas yang tidak tampil di katalog biasa.', hint: 'Periksa jumlah kolom yang ditampilkan. Metadata tabel SQLite tersimpan di sqlite_master.', fields: [{ name: 'q', label: 'Parameter pencarian: q', placeholder: 'Rawon' }], defaults: { q: 'Rawon' }, run: sql1 },
  { slug: 'sqli-2', env: 'FLAG_SQLI_L2', level: 2, category: 'SQL Injection', title: 'Rapor Beasiswa', points: 200, description: 'Portal beasiswa sekolah menampilkan data pendaftar berdasarkan nomor rapor. Panitia menyimpan satu catatan tambahan untuk proses seleksi.', objective: 'Temukan catatan internal yang berkaitan dengan proses beasiswa.', hint: 'Amati bentuk record awal, lalu bandingkan hasil ketika query menampilkan beberapa record.', fields: [{ name: 'id', label: 'Parameter ID rapor: id', placeholder: '1007' }], defaults: { id: '1007' }, run: sql2 },
  { slug: 'sqli-3', env: 'FLAG_SQLI_L3', level: 3, category: 'SQL Injection', title: 'Audit Log Panitia', points: 300, description: 'Panel audit menyimpan aktivitas portal untuk diperiksa panitia. Ada satu arsip evaluasi yang tidak muncul dalam pencarian harian.', objective: 'Temukan kunci yang tersimpan bersama arsip evaluasi.', hint: 'Enumerasi definisi tabel dari sqlite_master. Setelah menemukan tabel relevan, baca baris datanya untuk mengetahui ID dan nama kolom yang berisi kunci.', fields: [{ name: 'q', label: 'Parameter pencarian event: q', placeholder: 'Login berhasil' }], defaults: { q: 'Login berhasil' }, run: sql3 },
  { slug: 'cmdi-1', env: 'FLAG_CMDI', level: 1, category: 'Command Injection', title: 'Cek Server Lab', points: 100, description: 'Teknisi sekolah menyediakan panel kecil untuk memeriksa apakah host di jaringan lab merespons.', objective: 'Temukan file catatan yang tersimpan pada mesin layanan.', hint: 'Bandingkan respons host valid dengan host yang tidak dikenal. Perhatikan karakter pemisah dan spasi.', fields: [{ name: 'host', label: 'Parameter host', placeholder: '127.0.0.1' }], defaults: { host: '127.0.0.1' }, run: cmd1 },
  { slug: 'cmdi-2', env: 'FLAG_CMDI_L2', level: 2, category: 'Command Injection', title: 'Arsip Backup', points: 200, description: 'Server arsip sekolah menjalankan pemeriksaan jaringan. Teknisi biasa membaca catatan backup melalui utilitas terminal.', objective: 'Temukan isi arsip backup yang dirujuk catatan server.', hint: 'Perhatikan kapan output setelah host dijalankan. Ada lebih dari satu utilitas untuk membaca file.', fields: [{ name: 'host', label: 'Parameter host', placeholder: '127.0.0.1' }], defaults: { host: '127.0.0.1' }, run: cmd2 },
  { slug: 'cmdi-3', env: 'FLAG_CMDI_L3', level: 3, category: 'Command Injection', title: 'Snapshot Monitor', points: 300, description: 'Monitor layanan membuat snapshot diagnostik ketika pemeriksaan kesehatan berjalan. File itu disimpan dalam format yang tidak langsung terbaca.', objective: 'Pulihkan isi snapshot diagnostik.', hint: 'Pelajari perbedaan `&&` dan `||`, lalu perhatikan substitusi dan encoding teks.', fields: [{ name: 'host', label: 'Parameter host', placeholder: '127.0.0.1' }], defaults: { host: '127.0.0.1' }, run: cmd3 },
  { slug: 'lfi-1', env: 'FLAG_LFI', level: 1, category: 'LFI / Path Traversal', title: 'Mading Digital', points: 100, description: 'Mading sekolah menampilkan jadwal dan informasi kegiatan yang tersimpan sebagai berkas pada server.', objective: 'Temukan berkas internal dari layanan mading.', hint: 'Respons server dapat menunjukkan daftar isi ketika parameter menunjuk direktori.', fields: [{ name: 'file', label: 'Parameter file', placeholder: 'jadwal.txt' }], defaults: { file: 'jadwal.txt' }, run: lfi1 },
  { slug: 'lfi-2', env: 'FLAG_LFI_L2', level: 2, category: 'LFI / Path Traversal', title: 'Arsip Backup', points: 200, description: 'Portal informasi lama menampilkan pengumuman dan kontak dari file server. Beberapa arsip masih tersimpan di mesin yang sama.', objective: 'Baca salah satu arsip yang tidak ditautkan di portal.', hint: 'Lihat isi respons untuk parent directory dan perhatikan bagaimana separator path diproses.', fields: [{ name: 'file', label: 'Parameter file', placeholder: 'pengumuman.txt' }], defaults: { file: 'pengumuman.txt' }, run: lfi2 },
  { slug: 'lfi-3', env: 'FLAG_LFI_L3', level: 3, category: 'LFI / Path Traversal', title: 'Portal Arsip', points: 300, description: 'Portal dokumen menampilkan halaman publik sekolah. Arsip lama tetap ada di server walau tautannya sudah dihapus.', objective: 'Temukan isi arsip dari struktur direktori portal.', hint: 'Bandingkan tampilan parameter di Repeater dengan tahap decode yang dilakukan aplikasi.', fields: [{ name: 'file', label: 'Parameter file', placeholder: 'beranda.txt' }], defaults: { file: 'beranda.txt' }, run: lfi3 },
  { slug: 'idor-1', env: 'FLAG_IDOR', level: 1, category: 'IDOR', title: 'E-Rapor', points: 100, description: 'Portal sekolah menyediakan halaman rapor pribadi. Petugas wali kelas menggunakan sistem yang sama untuk melihat data kelas.', objective: 'Buka record rapor yang tidak muncul pada akun siswa.', hint: 'Bandingkan objek yang dikembalikan saat nilai ID pada request berubah.', fields: [{ name: 'id', label: 'Parameter ID rapor: id', placeholder: '1' }], defaults: { id: '1' }, run: idor1 },
  { slug: 'idor-2', env: 'FLAG_IDOR_L2', level: 2, category: 'IDOR', title: 'Invoice Kegiatan', points: 200, description: 'Portal keuangan sekolah menampilkan invoice kegiatan milik peserta. Referensi invoice arsip tidak memakai nomor yang berdekatan dan tidak ditampilkan pada form.', objective: 'Temukan dan buka invoice arsip panitia yang tidak terlihat pada akun peserta.', hint: 'Periksa respons request lain yang muncul saat portal dibuka. Salah satunya memuat metadata transaksi.', fields: [], defaults: {}, run: idor2 },
  { slug: 'idor-3', env: 'FLAG_IDOR_L3', level: 3, category: 'IDOR', title: 'Catatan Wali Kelas', points: 300, description: 'Portal kesiswaan memuat catatan pendampingan melalui request JSON. Notifikasi menyertakan kode lampiran internal.', objective: 'Temukan dan buka catatan wali kelas yang tidak menjadi milik akun siswa.', hint: 'Periksa body JSON pada request dokumen dan respons notifikasi. Kode lampiran mungkin perlu diurai sebelum digunakan.', fields: [], defaults: {}, run: idor3 }
];

const aliases = { kantin: 'sqli-1', ping: 'cmdi-1', mading: 'lfi-1', rapor: 'idor-1' };
const levelTitles = { 1: 'Pemanasan', 2: 'Naik Level', 3: 'Expert' };
const levelDescriptions = {
  1: 'Kenali pola dasar dan temukan flag pertamamu.',
  2: 'Lewati filter sederhana dan uji batas kepercayaan aplikasi.',
  3: 'Rangkai beberapa petunjuk untuk menembus proteksi yang lebih ketat.'
};

const progressScript = '<script>(function(){try{var done=JSON.parse(localStorage.getItem("lks-web-solved")||"[]");document.querySelectorAll("[data-challenge]").forEach(function(card){if(done.indexOf(card.dataset.challenge)!==-1){card.classList.add("is-done");var badge=card.querySelector(".card-state");if(badge)badge.textContent="SELESAI";}});var count=document.getElementById("progress-count");if(count)count.textContent=done.length;}catch(e){}})();</script>';

const style = '<style>' +
':root{color-scheme:dark;--bg:#080d18;--panel:#111a2b;--panel2:#151f33;--line:#24324a;--muted:#91a1ba;--text:#edf4ff;--cyan:#5ee7f5;--violet:#9b8cff;--lime:#b8f36b;--orange:#ffbb6b}' +
'*{box-sizing:border-box}body{margin:0;min-height:100vh;background:radial-gradient(ellipse at 12% 0%,rgba(68,103,255,.16),transparent 38%),radial-gradient(ellipse at 88% 8%,rgba(22,210,210,.1),transparent 28%),var(--bg);color:var(--text);font:15px/1.6 Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}' +
'body:before{content:"";position:fixed;inset:0;pointer-events:none;opacity:.18;background-image:linear-gradient(rgba(129,157,201,.12) 1px,transparent 1px),linear-gradient(90deg,rgba(129,157,201,.12) 1px,transparent 1px);background-size:42px 42px;mask-image:linear-gradient(to bottom,black,transparent 86%)}' +
'a{color:inherit;text-decoration:none}.wrap{position:relative;max-width:1180px;margin:auto;padding:0 26px}.nav{height:76px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid rgba(157,183,224,.13)}.brand{display:flex;align-items:center;gap:12px;font-weight:800;letter-spacing:.04em}.brand-icon{width:36px;height:36px;border-radius:11px;display:grid;place-items:center;background:linear-gradient(135deg,#5ee7f5,#8c73ff);color:#07101c;font-weight:950;box-shadow:0 0 28px rgba(94,231,245,.23)}.brand small{display:block;font-size:10px;color:var(--muted);letter-spacing:.18em;font-weight:700}.nav-right{display:flex;gap:12px;align-items:center;color:var(--muted);font-size:12px}.live-dot{width:7px;height:7px;border-radius:99px;background:var(--lime);box-shadow:0 0 12px var(--lime);display:inline-block;margin-right:7px}.pill{border:1px solid var(--line);border-radius:99px;padding:6px 11px;background:rgba(255,255,255,.025)}' +
'.hero{display:grid;grid-template-columns:1.25fr .75fr;gap:38px;align-items:center;padding:62px 0 34px}.eyebrow{color:var(--cyan);font-size:11px;font-weight:850;letter-spacing:.2em;text-transform:uppercase}.hero h1{font-size:clamp(38px,6vw,68px);line-height:1.02;letter-spacing:-.055em;margin:16px 0 18px;max-width:740px}.hero h1 span{background:linear-gradient(100deg,#66e4ee,#a591ff 72%);color:transparent;background-clip:text}.hero-copy{color:#aebbd0;max-width:600px;font-size:16px}.hero-actions{display:flex;gap:12px;align-items:center;margin-top:26px;flex-wrap:wrap}.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;border-radius:11px;padding:11px 16px;font-weight:800;font-size:13px;border:1px solid var(--line);background:var(--panel2);transition:.18s}.btn:hover{transform:translateY(-2px);border-color:#5b7399}.btn-primary{background:linear-gradient(105deg,#5bdbe9,#8c7df5);color:#08111c;border:0;box-shadow:0 8px 30px rgba(76,198,231,.19)}.terminal{border:1px solid #263750;border-radius:18px;background:linear-gradient(150deg,rgba(24,38,60,.96),rgba(11,17,30,.97));padding:18px;box-shadow:0 24px 70px rgba(0,0,0,.3);transform:rotate(1deg)}.terminal-head{display:flex;justify-content:space-between;align-items:center;color:var(--muted);font-size:11px;border-bottom:1px solid var(--line);padding-bottom:12px;margin-bottom:14px}.traffic{display:flex;gap:5px}.traffic i{width:7px;height:7px;border-radius:50%;background:#61728b}.terminal-line{font:12px/2.1 ui-monospace,SFMono-Regular,Consolas,monospace;color:#cad6e8}.terminal-line b{color:var(--cyan);font-weight:700}.terminal-line .green{color:var(--lime)}.metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:14px 0 52px}.metric{padding:15px 18px;border:1px solid var(--line);border-radius:14px;background:rgba(14,22,37,.78)}.metric strong{display:block;font-size:22px;letter-spacing:-.03em}.metric span{color:var(--muted);font-size:11px;text-transform:uppercase;letter-spacing:.12em}' +
'.section-head{display:flex;justify-content:space-between;align-items:end;gap:16px;margin:0 0 18px}.section-head h2{font-size:24px;line-height:1.2;margin:7px 0 0;letter-spacing:-.03em}.section-head p{margin:0;color:var(--muted);font-size:12px}.level-section{margin:0 0 44px}.level-top{display:flex;align-items:center;gap:12px;margin-bottom:14px}.level-number{width:42px;height:42px;display:grid;place-items:center;border-radius:13px;background:rgba(94,231,245,.11);border:1px solid rgba(94,231,245,.24);color:var(--cyan);font-size:18px;font-weight:900}.level-meta h3{margin:0;font-size:18px}.level-meta p{margin:1px 0 0;color:var(--muted);font-size:12px}.level-points{margin-left:auto;color:#d8e5f7;font-size:11px;border:1px solid var(--line);padding:6px 10px;border-radius:99px}.challenge-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:13px}.challenge-card{position:relative;min-height:188px;padding:17px;border:1px solid var(--line);border-radius:15px;background:linear-gradient(145deg,rgba(20,31,50,.96),rgba(13,20,34,.94));transition:.2s;overflow:hidden}.challenge-card:before{content:"";position:absolute;top:0;left:0;width:100%;height:2px;background:linear-gradient(90deg,var(--cyan),transparent 80%);opacity:.65}.challenge-card:hover{transform:translateY(-3px);border-color:#4b6687;box-shadow:0 15px 36px rgba(0,0,0,.18)}.challenge-card.is-done{border-color:rgba(184,243,107,.55)}.challenge-card.is-done:before{background:var(--lime);opacity:1}.card-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:17px}.category-tag{font-size:9px;letter-spacing:.11em;text-transform:uppercase;color:#aab8cf;border:1px solid #2b3a54;border-radius:99px;padding:4px 7px}.card-state{font-size:9px;color:var(--cyan);font-weight:900;letter-spacing:.08em}.challenge-card h4{margin:0 0 6px;font-size:16px;line-height:1.3}.challenge-card p{margin:0;color:var(--muted);font-size:11px;line-height:1.5}.card-bottom{display:flex;justify-content:space-between;align-items:center;margin-top:18px;color:#91a1ba;font-size:10px}.arrow{color:var(--cyan);font-size:15px}.footer{margin-top:50px;padding:22px 0 34px;border-top:1px solid rgba(157,183,224,.13);display:flex;justify-content:space-between;color:#73839c;font-size:11px}' +
'.crumb{padding:24px 0 10px;color:var(--muted);font-size:12px}.crumb a{color:var(--cyan)}.game-title{padding:17px 0 24px}.game-title h1{font-size:clamp(32px,5vw,48px);letter-spacing:-.045em;line-height:1.08;margin:8px 0}.game-title p{margin:0;color:#acbad0;max-width:760px}.game-layout{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:18px;align-items:start}.panel{border:1px solid var(--line);border-radius:17px;background:linear-gradient(150deg,rgba(18,28,46,.96),rgba(12,19,32,.97));padding:22px}.panel h2{margin:0 0 8px;font-size:18px}.panel-copy{color:var(--muted);margin:0 0 18px;font-size:13px}.objective{border:1px solid rgba(94,231,245,.23);background:rgba(94,231,245,.055);border-radius:12px;padding:13px 15px;margin:17px 0}.objective strong{display:block;color:var(--cyan);font-size:10px;letter-spacing:.13em;text-transform:uppercase}.objective span{display:block;margin-top:4px;font-size:13px}.fields{display:grid;gap:12px;margin-top:18px}.field span{display:block;color:#b9c8dd;font-size:11px;font-weight:750;margin-bottom:6px}.field input{width:100%;background:#090f1b;color:var(--text);border:1px solid #2b3a53;border-radius:10px;padding:12px 13px;outline:none;font:13px ui-monospace,SFMono-Regular,Consolas,monospace}.field input:focus{border-color:var(--cyan);box-shadow:0 0 0 3px rgba(94,231,245,.1)}.submit-row{display:flex;gap:10px;align-items:center;margin-top:14px}.submit-row small{color:var(--muted);font-size:10px}.result-box{margin-top:20px;border:1px solid var(--line);border-radius:12px;overflow:hidden}.result-head{padding:9px 13px;background:rgba(255,255,255,.03);border-bottom:1px solid var(--line);display:flex;justify-content:space-between;color:#aebbd0;font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase}.result-head.success{color:var(--lime)}.result-body{padding:14px;background:#070c15;min-height:68px}.result-body pre{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;color:#dbe8fa;font:12px/1.7 ui-monospace,SFMono-Regular,Consolas,monospace}.result-note{margin-top:11px;color:var(--lime);font-size:12px;font-weight:750}.hint{margin-top:15px;border:1px solid var(--line);border-radius:12px;padding:12px 14px;color:#a8b7cc;font-size:12px}.hint summary{cursor:pointer;color:#e4edf9;font-weight:800}.hint p{margin:9px 0 0}.side-stack{display:grid;gap:13px}.side-card{border:1px solid var(--line);border-radius:15px;background:rgba(16,25,41,.85);padding:17px}.side-card h3{margin:0 0 12px;font-size:13px}.side-row{display:flex;justify-content:space-between;gap:10px;color:var(--muted);font-size:11px;padding:8px 0;border-bottom:1px solid rgba(145,161,186,.12)}.side-row:last-child{border:0}.side-row b{color:#e2ebf7;text-align:right}.level-badge{display:inline-flex;align-items:center;gap:7px;padding:6px 10px;border-radius:99px;border:1px solid rgba(155,140,255,.3);color:#c4bbff;background:rgba(155,140,255,.08);font-size:10px;font-weight:850;letter-spacing:.1em;text-transform:uppercase}.back-link{display:inline-flex;margin-top:5px;color:var(--cyan);font-size:12px;font-weight:800}.empty-output{color:#70819b;font:12px ui-monospace,SFMono-Regular,Consolas,monospace}.not-found{text-align:center;padding:80px 0}.not-found h1{font-size:42px}.not-found p{color:var(--muted)}' +
'@media(max-width:950px){.challenge-grid{grid-template-columns:repeat(2,1fr)}.hero{gap:24px}.game-layout{grid-template-columns:minmax(0,1fr) 250px}}@media(max-width:700px){.wrap{padding:0 17px}.nav{height:66px}.nav-right .pill{display:none}.hero{grid-template-columns:1fr;padding:42px 0 24px}.terminal{transform:none}.metrics{margin-bottom:40px}.game-layout{grid-template-columns:1fr}.side-stack{grid-template-columns:repeat(2,1fr)}.section-head{align-items:start;flex-direction:column}}@media(max-width:480px){.challenge-grid{grid-template-columns:1fr}.side-stack{grid-template-columns:1fr}.hero h1{font-size:41px}.metrics{gap:7px}.metric{padding:12px}.metric strong{font-size:18px}.level-points{font-size:9px}.submit-row{align-items:stretch;flex-direction:column}.submit-row .btn{width:100%}.footer{gap:10px;flex-direction:column}}' +
'.ctf-detail{max-width:820px;margin:0 auto 44px}.detail-head,.detail-section{border:1px solid var(--line);border-radius:16px;background:rgba(24,34,52,.88);padding:24px;margin:16px 0}.detail-category{color:#aab8cf;text-transform:lowercase;font-size:13px}.detail-head h1{font:700 clamp(30px,5vw,40px)/1.15 Georgia,serif;margin:4px 0 14px}.detail-meta{display:flex;align-items:center;gap:18px;flex-wrap:wrap;color:#b2c0d4;font-size:13px}.difficulty{border-radius:99px;padding:3px 12px;border:1px solid rgba(88,224,158,.3);background:rgba(30,185,115,.12);color:#56e09b}.difficulty.menengah{color:#f6cf70;background:rgba(246,207,112,.1);border-color:rgba(246,207,112,.3)}.difficulty.sulit{color:#ff9a9a;background:rgba(255,90,90,.1);border-color:rgba(255,90,90,.3)}.detail-section h2{font:700 20px/1.3 Georgia,serif;margin:0 0 12px}.detail-description{color:#c5d0df;white-space:pre-line}.access-link{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:15px 17px;border:1px solid rgba(76,220,151,.3);border-radius:10px;background:rgba(33,190,120,.1);color:#58e49c;overflow-wrap:anywhere}.access-link:hover{background:rgba(33,190,120,.17)}.access-instructions{color:var(--muted);font-size:12px;margin:12px 0 0}.submit-flag{display:flex;gap:10px}.submit-flag input{flex:1;min-width:0;background:#101827;border:1px solid #2b3a53;border-radius:9px;padding:13px 15px;color:var(--text);font:13px ui-monospace,SFMono-Regular,Consolas,monospace}.submit-flag input:focus{outline:2px solid rgba(94,231,245,.35);border-color:var(--cyan)}.submit-flag .btn{background:#dc2626;color:white;border:0;border-radius:9px;min-width:104px}.submit-status{min-height:24px;margin:10px 0 0;font-size:13px;color:var(--muted)}.submit-status.ok{color:var(--lime)}.submit-status.bad{color:#ff9a9a}.optional-hint{margin-top:14px}.target-main{max-width:1000px;margin:22px auto 44px}.target-banner{border-bottom:1px solid rgba(157,183,224,.14);padding:20px 0;margin-bottom:28px}.target-banner .eyebrow{font-size:10px}.target-banner h1{margin:6px 0;font-size:clamp(27px,4vw,38px);line-height:1.2}.target-banner p{color:var(--muted);margin:0}.target-panel{border:1px solid var(--line);border-radius:13px;background:rgba(17,26,43,.88);padding:20px;margin:14px 0}.target-panel h2{margin:0 0 14px;font-size:18px}.target-form{display:flex;align-items:end;gap:10px;flex-wrap:wrap}.target-form .field{flex:1;min-width:200px}.target-response{margin-top:18px;border:1px solid var(--line);border-radius:10px;overflow:hidden}.target-response-head{padding:9px 13px;background:rgba(255,255,255,.035);border-bottom:1px solid var(--line);font-size:11px;letter-spacing:.1em;color:#aebbd0;text-transform:uppercase}.target-response pre{margin:0;padding:16px;background:#080d18;white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.7 ui-monospace,SFMono-Regular,Consolas,monospace;color:#dbe8fa;min-height:70px}.target-table{width:100%;border-collapse:collapse;font-size:13px}.target-table th,.target-table td{text-align:left;padding:10px 12px;border-bottom:1px solid var(--line);overflow-wrap:anywhere}.target-table th{color:#aab8cf;background:rgba(255,255,255,.035)}.target-table tr:last-child td{border-bottom:0}.target-back{display:inline-flex;margin:4px 0 18px;color:var(--cyan);font-size:13px}.target-json{white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.7 ui-monospace,SFMono-Regular,Consolas,monospace;color:#dbe8fa}.target-error{border-left:3px solid #f59e0b;color:#ffd58e;padding:13px 15px;background:rgba(245,158,11,.07);font:13px/1.7 ui-monospace,SFMono-Regular,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}@media(max-width:520px){.detail-head,.detail-section{padding:18px}.detail-meta{gap:10px}.submit-flag{flex-direction:column}.submit-flag .btn{width:100%}.target-form{align-items:stretch;flex-direction:column}.target-form .btn{width:100%}.target-panel{padding:16px}}' +
'</style>';

function shell(content, title) {
  return '<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#080d18"><title>' +
    esc(title || 'Cyber Lab LKS Jatim') + '</title>' + style + '</head><body><div class="wrap">' +
    '<header class="nav"><a class="brand" href="/"><span class="brand-icon">C</span><span>CYBER LAB<small>LKS JATIM · WEB ARENA</small></span></a><div class="nav-right"><span><i class="live-dot"></i>LAB ONLINE</span><span class="pill">12 TANTANGAN</span></div></header>' +
    content +
    '<footer class="footer"><span>CYBER LAB · LATIHAN WEB EXPLOITATION</span><span>Belajar di lab, tulis proses, kumpulkan flag.</span></footer></div>' +
    progressScript + '</body></html>';
}

function card(challenge) {
  return '<a class="challenge-card" data-challenge="' + esc(challenge.slug) + '" href="/challenge/' + esc(challenge.slug) + '">' +
    '<div class="card-top"><span class="category-tag">' + esc(challenge.category) + '</span><span class="card-state">BELUM</span></div>' +
    '<h4>' + esc(challenge.title) + '</h4><p>' + esc(challenge.description) + '</p>' +
    '<div class="card-bottom"><span>' + challenge.points + ' poin</span><span class="arrow">→</span></div></a>';
}

function home() {
  const levelSections = [1, 2, 3].map(level => {
    const set = challenges.filter(challenge => challenge.level === level);
    return '<section class="level-section" id="level-' + level + '"><div class="level-top"><div class="level-number">0' + level +
      '</div><div class="level-meta"><h3>Level ' + level + ' · ' + levelTitles[level] + '</h3><p>' +
      esc(levelDescriptions[level]) + '</p></div><div class="level-points">4 SOAL · ' + (level * 100) + ' POIN / SOAL</div></div>' +
      '<div class="challenge-grid">' + set.map(card).join('') + '</div></section>';
  }).join('');
  return shell(
    '<main><section class="hero"><div><div class="eyebrow">LKS CYBER SECURITY · TRAINING MODE</div><h1>Pecahkan. Buktikan.<br><span>Ambil flag.</span></h1><p class="hero-copy">Arena latihan web exploitation bertingkat. Mulai dari pola dasar, tingkatkan teknik, lalu tuntaskan tantangan expert di empat kategori.</p><div class="hero-actions"><a class="btn btn-primary" href="#level-1">Mulai latihan <span>↗</span></a><span class="pill">Progress lokal: <b id="progress-count">0</b> / 12</span></div></div>' +
    '<div class="terminal"><div class="terminal-head"><span class="traffic"><i></i><i></i><i></i></span><span>training-session.log</span><span>ONLINE</span></div><div class="terminal-line"><b>operator</b>@lks-lab:~$ ./start-training</div><div class="terminal-line">categories ........ <span class="green">04 ready</span></div><div class="terminal-line">levels ............. <span class="green">03 unlocked</span></div><div class="terminal-line">challenges ......... <span class="green">12 available</span></div><div class="terminal-line">mode ............... <span class="green">learn / exploit / writeup</span></div><div class="terminal-line"><b>operator</b>@lks-lab:~$ <span class="green">_</span></div></div></section>' +
    '<section class="metrics"><div class="metric"><strong>04</strong><span>Kategori web</span></div><div class="metric"><strong>03</strong><span>Level progresif</span></div><div class="metric"><strong>12</strong><span>Total soal</span></div></section>' +
    '<div class="section-head"><div><div class="eyebrow">PILIH MISI</div><h2>Jalur latihan</h2></div><p>Setiap level berisi empat tantangan. Flag untuk tiap soal berbeda.</p></div>' + levelSections + '</main>',
    'Cyber Lab LKS Jatim — 12 Web Challenges'
  );
}

function targetUrl(challenge) {
  const query = new URLSearchParams(challenge.defaults).toString();
  return '/' + challenge.slug + (query ? '?' + query : '');
}

function challengePage(challenge) {
  const difficulty = challenge.level === 1 ? 'mudah' : challenge.level === 2 ? 'menengah' : 'sulit';
  const access = targetUrl(challenge);
  const detailScript = '<script>(function(){var access=document.getElementById("access-url");if(access)access.textContent=window.location.origin+access.dataset.path;var form=document.getElementById("flag-form");var input=form.elements.flag;var status=document.getElementById("submit-status");var button=form.querySelector("button[type=submit]");form.addEventListener("submit",async function(event){event.preventDefault();button.disabled=true;status.className="submit-status";status.textContent="Memeriksa flag…";try{var response=await fetch(form.action,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({flag:input.value})});var data=await response.json();status.className="submit-status "+(data.accepted?"ok":"bad");status.textContent=data.message;if(data.accepted){var id=' + JSON.stringify(challenge.slug) + ';var done=JSON.parse(localStorage.getItem("lks-web-solved")||"[]");if(done.indexOf(id)===-1)done.push(id);localStorage.setItem("lks-web-solved",JSON.stringify(done));input.value="";}}catch(error){status.className="submit-status bad";status.textContent="Submit gagal. Coba lagi.";}finally{button.disabled=false;}});})();</script>';
  const content = '<main class="ctf-detail"><a class="target-back" href="/">← Kembali ke Challenges</a>' +
    '<section class="detail-head"><div class="detail-category">Web</div><h1>' + esc(challenge.title) + '</h1><div class="detail-meta"><span class="difficulty ' + difficulty + '">' + difficulty + '</span><span>' + challenge.points + ' poin</span><span>level ' + challenge.level + ' / 3</span><span>Cyber Lab</span></div></section>' +
    '<section class="detail-section"><h2>Deskripsi</h2><p class="detail-description">' + esc(challenge.description) + '</p></section>' +
    '<section class="detail-section"><h2>🌐 Akses Tantangan</h2><a class="access-link" href="' + esc(access) + '" target="_blank" rel="noopener"><span>🔗　<span id="access-url" data-path="' + esc(access) + '">' + esc(access) + '</span></span><span>↗</span></a><p class="access-instructions">Target terbuka di tab baru. Gunakan Burp Suite → Proxy → HTTP history untuk memeriksa request, lalu kirim ke Repeater. Setelah menemukan flag, kembali ke tab ini untuk mengirimnya.</p></section>' +
    '<section class="detail-section"><h2>Kirim Flag</h2><form id="flag-form" class="submit-flag" action="/lab-submit/' + esc(challenge.slug) + '" method="post"><input type="text" name="flag" placeholder="LKSJATIM{...}" autocomplete="off" spellcheck="false" required aria-label="Flag"><button class="btn" type="submit">Kirim</button></form><p id="submit-status" class="submit-status" aria-live="polite"></p></section>' +
    '<details class="hint optional-hint"><summary>Hint (opsional)</summary><p>' + esc(challenge.hint) + '</p></details></main>';
  return shell(content + detailScript, challenge.title + ' — Challenge');
}

function targetPage(challenge, params, output) {
  if (challenge.category === 'IDOR') return idorPortalPage(challenge, params, output);
  const isSql = challenge.category === 'SQL Injection';
  const skins = {
    'sqli-1': { brand: 'Kantin Digital', sub: 'KATALOG KANTIN SEKOLAH', page: 'Menu hari ini', intro: 'Cari menu dan lihat informasi harga yang tersedia.', icon: 'KD', theme: 'food', action: 'Cari menu' },
    'sqli-2': { brand: 'SIBEASISWA', sub: 'SISTEM INFORMASI BEASISWA', page: 'Data pendaftar', intro: 'Pusat informasi penerima bantuan pendidikan.', icon: 'SB', theme: 'scholarship', action: 'Cari pendaftar' },
    'sqli-3': { brand: 'LogTrack', sub: 'MONITOR AUDIT DAN EVENT', page: 'Pencarian aktivitas', intro: 'Konsol internal untuk meninjau event aplikasi.', icon: 'LT', theme: 'log', action: 'Cari log' },
    'cmdi-1': { brand: 'NetCheck', sub: 'DIAGNOSTIK JARINGAN', page: 'Pemeriksaan host', intro: 'Periksa konektivitas perangkat pada jaringan lab.', icon: 'NC', theme: 'net', action: 'Jalankan pemeriksaan' },
    'cmdi-2': { brand: 'BackupVault', sub: 'ARSIP & PEMULIHAN DATA', page: 'Pemeriksaan server arsip', intro: 'Status koneksi layanan penyimpanan cadangan.', icon: 'BV', theme: 'backup', action: 'Periksa server' },
    'cmdi-3': { brand: 'MonitorX', sub: 'PEMANTAU KESEHATAN LAYANAN', page: 'Diagnostik layanan', intro: 'Jalankan pemeriksaan kesehatan dan tinjau respons monitor.', icon: 'MX', theme: 'monitor', action: 'Jalankan diagnostik' },
    'lfi-1': { brand: 'Mading Digital', sub: 'INFORMASI SEKOLAH', page: 'Baca pengumuman', intro: 'Pilih halaman informasi yang ingin dibuka.', icon: 'MD', theme: 'mading', action: 'Buka informasi' },
    'lfi-2': { brand: 'Portal Informasi', sub: 'LAYANAN INFORMASI SEKOLAH', page: 'Pusat dokumen', intro: 'Buka pengumuman dan arsip informasi sekolah.', icon: 'PI', theme: 'legacy', action: 'Buka dokumen' },
    'lfi-3': { brand: 'E-Arsip', sub: 'SISTEM ARSIP DIGITAL', page: 'Pencarian dokumen', intro: 'Layanan arsip digital untuk dokumen publik.', icon: 'EA', theme: 'archive', action: 'Buka arsip' }
  };
  const skin = skins[challenge.slug];
  const responseTitle = isSql ? 'Hasil pencarian' : challenge.category === 'Command Injection' ? 'Hasil pemeriksaan' : 'Konten dokumen';
  let responseHtml;
  if (isSql && !output.output.startsWith('Database:')) {
    const rows = output.output === 'Kueri berhasil dijalankan, tetapi belum ada hasil.' ? [] : output.output.split(/\r?\n/).map(row => row.split(/\s+\|\s+/));
    responseHtml = rows.length
      ? '<table class="target-table"><tbody>' + rows.map(row => '<tr>' + row.map(value => '<td>' + esc(value) + '</td>').join('') + '</tr>').join('') + '</tbody></table>'
      : '<div class="empty-result">' + esc(output.output) + '</div>';
  } else if (output.output.startsWith('Database:')) {
    responseHtml = '<div class="target-error">' + esc(output.output) + '</div>';
  } else {
    responseHtml = '<pre>' + esc(output.output) + '</pre>';
  }
  const style = '<style>' +
    ':root{color-scheme:light;--bg:#f3f6fa;--panel:#fff;--ink:#17263b;--muted:#69798f;--line:#dde5ee;--accent:#2865a2;--accent-soft:#eaf2fb;--bar:#fff}' +
    '*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}.theme-food{--bg:#fff7ed;--panel:#fffdf9;--ink:#392619;--muted:#8e715b;--line:#f0ddc7;--accent:#c76525;--accent-soft:#fff0df;--bar:#fffaf3}.theme-scholarship{--bg:#eff6fb;--panel:#fff;--ink:#18344c;--muted:#647b8d;--line:#d8e5ee;--accent:#087f8c;--accent-soft:#e2f5f5;--bar:#f9fdfd}.theme-log{color-scheme:dark;--bg:#0c1320;--panel:#121e2e;--ink:#eaf2fd;--muted:#91a4bc;--line:#27374b;--accent:#8c91ff;--accent-soft:#20223d;--bar:#101a29}.theme-net{color-scheme:dark;--bg:#0b1514;--panel:#111f1d;--ink:#e7f5ef;--muted:#8ba99c;--line:#28423a;--accent:#52d29a;--accent-soft:#17352c;--bar:#0e1a18}.theme-backup{color-scheme:dark;--bg:#101522;--panel:#171f31;--ink:#eaf0ff;--muted:#98a6bf;--line:#303b55;--accent:#f3bd64;--accent-soft:#342b21;--bar:#151d2d}.theme-monitor{color-scheme:dark;--bg:#10101a;--panel:#1a1927;--ink:#f0edff;--muted:#a5a0bc;--line:#3a3454;--accent:#c19aff;--accent-soft:#302345;--bar:#171624}.theme-mading{--bg:#f6f1e4;--panel:#fffdf6;--ink:#343020;--muted:#827b62;--line:#e8dfc4;--accent:#9d6b1c;--accent-soft:#f7edce;--bar:#fffaf0}.theme-legacy{--bg:#eef0f2;--panel:#fff;--ink:#303943;--muted:#77818b;--line:#d7dce1;--accent:#516a7f;--accent-soft:#e9eef2;--bar:#f8f9fa}.theme-archive{--bg:#eff3f6;--panel:#fff;--ink:#1b2e43;--muted:#6e8194;--line:#dae4ec;--accent:#39738b;--accent-soft:#e6f1f4;--bar:#fafdff}' +
    '.site-header{height:74px;background:var(--bar);border-bottom:1px solid var(--line)}.site-header-inner{max-width:1120px;height:100%;padding:0 24px;margin:auto;display:flex;align-items:center;justify-content:space-between;gap:20px}.site-brand{display:flex;align-items:center;gap:11px;color:var(--ink);text-decoration:none}.site-logo{width:38px;height:38px;border-radius:10px;background:var(--accent-soft);color:var(--accent);display:grid;place-items:center;font-size:11px;font-weight:900}.site-brand strong{display:block;font-size:14px;letter-spacing:.025em}.site-brand small{display:block;color:var(--muted);font-size:9px;letter-spacing:.12em}.site-back{color:var(--muted);font-size:11px;text-decoration:none}.site-wrap{max-width:1120px;margin:0 auto;padding:27px 24px 50px}.site-crumb{font-size:11px;color:var(--muted);margin-bottom:23px}.site-crumb a{color:var(--accent);text-decoration:none}.site-heading{margin:0 0 20px}.site-kicker{font-size:9px;font-weight:850;letter-spacing:.16em;color:var(--accent);text-transform:uppercase}.site-heading h1{font-size:clamp(27px,4vw,38px);line-height:1.15;letter-spacing:-.035em;margin:7px 0}.site-heading p{color:var(--muted);font-size:13px;margin:0}.target-card{border:1px solid var(--line);border-radius:13px;background:var(--panel);padding:19px;margin:14px 0;box-shadow:0 6px 22px rgba(20,39,61,.045)}.target-card-head{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px}.target-card-head h2{margin:0;font-size:15px}.target-card-head span{color:var(--muted);font-size:10px}.target-form{display:flex;align-items:end;gap:10px;flex-wrap:wrap}.target-form .field{flex:1;min-width:190px}.target-form .field span{display:block;color:var(--muted);font-size:11px;margin-bottom:5px}.target-form input{width:100%;min-height:42px;padding:9px 11px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--ink);font:13px ui-monospace,SFMono-Regular,Consolas,monospace}.target-form button{min-height:42px;padding:0 16px;border:0;border-radius:8px;background:var(--accent);color:#fff;font-weight:800;cursor:pointer}.target-response{border:1px solid var(--line);border-radius:9px;overflow:hidden}.response-meta{padding:9px 12px;background:var(--accent-soft);color:var(--accent);font:10px ui-monospace,SFMono-Regular,Consolas,monospace;border-bottom:1px solid var(--line)}.target-table{width:100%;border-collapse:collapse;font-size:13px}.target-table td{padding:10px 12px;border-bottom:1px solid var(--line);overflow-wrap:anywhere}.target-table tr:last-child td{border-bottom:0}.target-response pre{margin:0;padding:16px;background:rgba(8,18,28,.035);color:var(--ink);white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.7 ui-monospace,SFMono-Regular,Consolas,monospace;min-height:62px}.theme-log .target-response pre,.theme-net .target-response pre,.theme-backup .target-response pre,.theme-monitor .target-response pre{background:#090f18;color:#d8e7f7}.target-error{padding:13px;color:#a23d31;background:#fff0ed;font:12px/1.6 ui-monospace,SFMono-Regular,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}.theme-log .target-error,.theme-net .target-error,.theme-backup .target-error,.theme-monitor .target-error{background:#2a1c20;color:#ffaaa4}.empty-result{padding:15px;color:var(--muted);font-size:12px}.site-footer{max-width:1120px;padding:0 24px 23px;margin:auto;display:flex;justify-content:space-between;gap:10px;color:var(--muted);font-size:9px}.theme-log .site-header,.theme-net .site-header,.theme-backup .site-header,.theme-monitor .site-header{background:var(--bar)}@media(max-width:540px){.site-header-inner{padding:0 16px}.site-wrap{padding:22px 16px 38px}.target-card{padding:15px}.target-form{align-items:stretch;flex-direction:column}.target-form button{width:100%}.site-back{font-size:0}.site-back:after{content:"← Kembali";font-size:11px}.site-footer{padding:0 16px 20px;flex-direction:column}}' +
    '</style>';
  const fieldHtml = challenge.fields.map(item => field(item.name, item.label, item.placeholder, params.get(item.name) ?? challenge.defaults[item.name])).join('');
  const status = output.output.startsWith('Database:') ? '500 Internal Server Error' : '200 OK';
  const html = '<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#10243c"><title>' + esc(skin.brand + ' — ' + skin.page) + '</title>' + style + '</head><body class="theme-' + esc(skin.theme) + '">' +
    '<header class="site-header"><div class="site-header-inner"><a class="site-brand" href="/"><span class="site-logo">' + esc(skin.icon) + '</span><span><strong>' + esc(skin.brand) + '</strong><small>' + esc(skin.sub) + '</small></span></a><a class="site-back" href="/challenge/' + esc(challenge.slug) + '">← Kembali ke briefing</a></div></header>' +
    '<main class="site-wrap"><div class="site-crumb"><a href="/challenge/' + esc(challenge.slug) + '">Tantangan</a>　/　' + esc(challenge.category) + '</div><section class="site-heading"><div class="site-kicker">' + esc(skin.sub) + '</div><h1>' + esc(skin.page) + '</h1><p>' + esc(skin.intro) + '</p></section>' +
    '<section class="target-card"><div class="target-card-head"><h2>' + (isSql ? 'Pencarian data' : challenge.category === 'Command Injection' ? 'Pemeriksaan jaringan' : 'Pilih dokumen') + '</h2><span>PERMINTAAN · GET /' + esc(challenge.slug) + '</span></div><form class="target-form" method="get" action="/' + esc(challenge.slug) + '">' + fieldHtml + '<button type="submit">' + esc(skin.action) + '</button></form></section>' +
    '<section class="target-card"><div class="target-card-head"><h2>' + esc(responseTitle) + '</h2><span>RESPONS SERVER · HTTP ' + status + '</span></div><div class="target-response"><div class="response-meta">' + esc(challenge.slug.toUpperCase()) + ' · ' + esc(challenge.category.toUpperCase()) + '</div>' + responseHtml + '</div></section></main>' +
    '<footer class="site-footer"><span>' + esc(skin.brand.toUpperCase()) + ' · LAYANAN SIMULASI</span><span>Permintaan diproses oleh layanan aplikasi.</span></footer></body></html>';
  return { html, responseType: 'text/html; charset=utf-8', statusCode: output.output.startsWith('Database:') ? 500 : 200 };
}

function idorPortalPage(challenge, params, output) {
  const record = output.record;
  const isAjax = challenge.slug !== 'idor-1';
  const config = challenge.slug === 'idor-1'
    ? { brand: 'E-Rapor', section: 'Akademik', heading: 'Rapor peserta didik', detailLabel: 'Ringkasan nilai', icon: 'ER', note: 'Dokumen hasil belajar semester berjalan.', defaultId: '1' }
    : challenge.slug === 'idor-2'
      ? { brand: 'Keuangan Sekolah', section: 'Administrasi', heading: 'Rincian invoice kegiatan', detailLabel: 'Keterangan tagihan', icon: 'KS', note: 'Arsip transaksi kegiatan sekolah.', defaultId: 'INV-2026-0412' }
      : { brand: 'Catatan Wali Kelas', section: 'Kesiswaan', heading: 'Dokumen pendampingan', detailLabel: 'Isi catatan', icon: 'WK', note: 'Dokumen internal wali kelas.', defaultId: 'DOC-4B7A-92' };
  const currentId = params.get('id') || config.defaultId;
  const recordHtml = record
    ? '<article id="school-record" class="school-record" data-record-id="' + esc(record.id) + '" data-owner="' + esc(record.owner) + '">' +
      '<div class="record-top"><div><span id="record-state" class="small-label">RECORD BERHASIL DIMUAT</span><h2>' + esc(config.heading) + '</h2></div><span id="record-chip" class="status-chip">Tersedia</span></div>' +
      '<div class="record-grid"><div class="record-cell"><span>Nomor dokumen</span><strong id="record-number">' + esc(record.id) + '</strong></div>' +
      '<div class="record-cell"><span>Nama pemilik</span><strong id="record-owner">' + esc(record.owner) + '</strong></div>' +
      '<div class="record-cell record-full"><span>' + esc(config.detailLabel) + '</span><strong id="record-value" class="record-value">' + esc(record.rapor ?? record.detail ?? record.isi ?? '') + '</strong></div></div>' +
      '<p class="record-note">' + esc(config.note) + '</p></article>'
    : '<article id="school-record" class="school-record record-missing" data-record-id="" data-owner=""><span id="record-state" class="small-label">DATA TIDAK DITEMUKAN</span><h2>' + esc(config.heading) + '</h2><p>Periksa kembali nomor dokumen yang diminta.</p><div id="record-value" class="error-code">ID ' + esc(output.requestedId || currentId) + ' tidak memiliki record aktif.</div><strong id="record-number" hidden></strong><strong id="record-owner" hidden></strong></article>';
  const pageStyle = '<style>' +
    ':root{color-scheme:light;--ink:#15243b;--muted:#66768c;--line:#dfe6ef;--blue:#1e4b83;--blue2:#2f6ba9;--wash:#f4f7fb;--white:#fff;--green:#18794e}' +
    'a{color:inherit;text-decoration:none}*{box-sizing:border-box}body{margin:0;background:var(--wash);color:var(--ink);font:15px/1.55 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}.school-top{height:72px;background:#10243c;color:#fff}.school-top-inner{max-width:1180px;height:100%;margin:auto;padding:0 24px;display:flex;align-items:center;justify-content:space-between}a.school-brand{display:flex;align-items:center;gap:12px;color:#fff;text-decoration:none;font-weight:800;letter-spacing:.015em}.school-logo{width:39px;height:39px;display:grid;place-items:center;border-radius:11px;background:#fff;color:#173c68;font-size:12px;font-weight:950}.school-brand small{display:block;color:#afc3dc;font-size:10px;font-weight:600;letter-spacing:.12em}.school-account{display:flex;align-items:center;gap:10px;color:#d7e2ef;font-size:12px}.avatar{width:31px;height:31px;border-radius:50%;display:grid;place-items:center;background:#dce9f8;color:#18385c;font-weight:800}.school-subbar{background:#fff;border-bottom:1px solid var(--line)}.school-subbar-inner{max-width:1180px;margin:auto;padding:11px 24px;display:flex;justify-content:space-between;color:var(--muted);font-size:12px}.school-subbar b{color:var(--blue)}.school-shell{max-width:1180px;margin:30px auto 54px;padding:0 24px;display:grid;grid-template-columns:225px minmax(0,1fr);gap:25px}.school-sidebar{align-self:start;background:#fff;border:1px solid var(--line);border-radius:14px;padding:16px 12px;box-shadow:0 4px 16px rgba(22,43,69,.035)}.sidebar-label{padding:6px 10px 11px;color:#8190a3;font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase}.sidebar-link{display:flex;align-items:center;gap:10px;padding:10px;border-radius:8px;color:#586980;font-size:13px}.sidebar-link.active{background:#edf4fc;color:#1c4c80;font-weight:750}.sidebar-icon{width:20px;text-align:center;color:#6483a9}.school-main{min-width:0}.school-breadcrumb{font-size:12px;color:#8190a3;margin:1px 0 9px}.school-breadcrumb b{color:#4b5d73}.school-heading{display:flex;justify-content:space-between;gap:18px;align-items:end;margin-bottom:20px}.school-heading h1{font-size:clamp(25px,4vw,34px);letter-spacing:-.035em;line-height:1.15;margin:3px 0 5px}.school-heading p{color:var(--muted);margin:0;font-size:13px}.school-kicker{font-size:10px;color:var(--blue2);font-weight:850;letter-spacing:.13em;text-transform:uppercase}.term-chip{flex:none;border:1px solid #d7e1ed;border-radius:99px;background:#fff;padding:7px 11px;color:#60728a;font-size:11px}.lookup-card,.school-record{background:#fff;border:1px solid var(--line);border-radius:14px;box-shadow:0 5px 20px rgba(22,43,69,.035)}.lookup-card{padding:17px 19px;margin-bottom:15px}.lookup-head{display:flex;justify-content:space-between;gap:10px;align-items:center;margin-bottom:11px}.lookup-head strong{font-size:14px}.lookup-head span{font-size:11px;color:var(--muted)}.lookup-form{display:flex;gap:9px;align-items:end}.lookup-field{flex:1}.lookup-field label{display:block;color:#52647b;font-size:11px;font-weight:700;margin-bottom:5px}.lookup-field input{width:100%;height:42px;border:1px solid #cbd6e3;border-radius:8px;padding:0 12px;color:#172b45;background:#fff;font:14px ui-monospace,SFMono-Regular,Consolas,monospace}.lookup-field input:focus{outline:3px solid #dceafa;border-color:#5c83b1}.lookup-form button{height:42px;border:0;border-radius:8px;background:var(--blue);color:#fff;padding:0 17px;font-weight:750;cursor:pointer}.lookup-form button:hover{background:var(--blue2)}.school-record{padding:21px 22px}.record-top{display:flex;align-items:start;justify-content:space-between;gap:12px;border-bottom:1px solid #edf0f4;padding-bottom:17px;margin-bottom:17px}.small-label{font-size:9px;font-weight:850;letter-spacing:.14em;color:#718299}.record-top h2,.school-record h2{font-size:20px;line-height:1.25;margin:5px 0 0;letter-spacing:-.02em}.status-chip{border:1px solid #cce8d9;border-radius:99px;padding:5px 10px;background:#eff9f3;color:var(--green);font-size:10px;font-weight:800}.record-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.record-cell{border:1px solid #e8edf3;border-radius:9px;padding:12px 14px;background:#fbfcfe;min-width:0}.record-cell span{display:block;color:#76869a;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px}.record-cell strong{display:block;color:#1b2d45;font-size:14px;overflow-wrap:anywhere}.record-full{grid-column:1/-1}.record-value{white-space:pre-wrap}.record-note{margin:14px 0 0;color:#8592a3;font-size:11px}.record-missing{border-left:4px solid #d28a37}.record-missing h2{margin:6px 0}.record-missing p{color:var(--muted);margin:0 0 12px}.error-code{background:#f7f8fa;padding:10px 12px;border-radius:7px;color:#65748a;font:12px ui-monospace,SFMono-Regular,Consolas,monospace}.school-footer{max-width:1180px;margin:0 auto;padding:0 24px 25px;color:#8290a2;font-size:10px;display:flex;justify-content:space-between;gap:12px}@media(max-width:700px){.school-shell{grid-template-columns:1fr;margin-top:20px}.school-sidebar{display:none}.school-heading{align-items:start;flex-direction:column}.school-top-inner,.school-subbar-inner{padding-left:16px;padding-right:16px}.school-shell{padding-left:16px;padding-right:16px}.school-footer{padding-left:16px;padding-right:16px}.school-account .account-name{display:none}}@media(max-width:440px){.lookup-form{align-items:stretch;flex-direction:column}.lookup-form button{width:100%}.record-grid{grid-template-columns:1fr}.record-full{grid-column:auto}.term-chip{display:none}.school-subbar-inner span:last-child{display:none}.school-record{padding:17px}}' +
    '</style>';
  const title = esc(config.brand + ' — Portal Akademik SMK Nusantara Digital');
  const formDescription = challenge.slug === 'idor-1'
    ? 'Masukkan nomor rapor untuk melihat detail'
    : challenge.slug === 'idor-2'
      ? 'Rincian invoice akan dimuat dari layanan keuangan'
      : 'Catatan akan dimuat dari layanan kesiswaan';
  const apiScript = isAjax
    ? '<script>(function(){var mode=' + JSON.stringify(challenge.slug) + ';var form=document.getElementById("record-lookup");var input=document.getElementById("record-id");var card=document.getElementById("school-record");var state=document.getElementById("record-state");var number=document.getElementById("record-number");var owner=document.getElementById("record-owner");var value=document.getElementById("record-value");var chip=document.getElementById("record-chip");var related=document.getElementById("related-summary");async function loadRecord(id){try{var response;if(mode==="idor-2"){response=await fetch("/idor-2/record",{method:"GET",headers:{"X-Invoice-Id":id},cache:"no-store"});}else{response=await fetch("/idor-3/record",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({document_id:id}),cache:"no-store"});}var data=await response.json();card.classList.toggle("record-missing",!response.ok||!data.record);card.dataset.recordId=data.record?String(data.record.id):"";card.dataset.owner=data.record?String(data.record.owner):"";number.textContent=data.record?String(data.record.id):id;owner.textContent=data.record?String(data.record.owner):"—";value.textContent=data.record?(data.record.detail||data.record.isi||""):(data.error||"Dokumen tidak ditemukan.");state.textContent=data.record?"RECORD BERHASIL DIMUAT":"DATA TIDAK DITEMUKAN";if(chip)chip.textContent=data.record?"Tersedia":"Tidak ditemukan";}catch(error){state.textContent="LAYANAN TIDAK DAPAT DIHUBUNGI";value.textContent="Periksa koneksi lalu coba lagi.";}}async function loadRelated(){try{var response=mode==="idor-2"?await fetch("/idor-2/activity",{cache:"no-store"}):await fetch("/idor-3/notifications",{cache:"no-store"});var data=await response.json();if(related)related.textContent=mode==="idor-2"?(data.events?.length||0)+" aktivitas pembayaran tersedia.":(data.notifications?.length||0)+" notifikasi belum dibaca.";}catch(error){if(related)related.textContent="Informasi terkait belum tersedia.";}}form.addEventListener("submit",function(event){event.preventDefault();loadRecord(input.value.trim());});loadRecord(input.value);loadRelated();})();</script>'
    : '';
  const html = '<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#10243c"><title>' + title + '</title>' + pageStyle + '</head><body>' +
    '<header class="school-top"><div class="school-top-inner"><a class="school-brand" href="/"><span class="school-logo">' + esc(config.icon) + '</span><span>SMK NUSANTARA DIGITAL<small>SISTEM INFORMASI AKADEMIK</small></span></a><div class="school-account"><span class="avatar">S</span><span class="account-name">Siswa · Portal Akademik</span></div></div></header>' +
    '<div class="school-subbar"><div class="school-subbar-inner"><span>Portal Akademik <b>› ' + esc(config.section) + '</b></span><span>Semester Ganjil · Tahun Ajaran 2026/2027</span></div></div>' +
    '<div class="school-shell"><aside class="school-sidebar"><div class="sidebar-label">Menu utama</div><div class="sidebar-link"><span class="sidebar-icon">⌂</span>Beranda</div><div class="sidebar-link active"><span class="sidebar-icon">▤</span>' + esc(config.brand) + '</div><div class="sidebar-link"><span class="sidebar-icon">◷</span>Riwayat dokumen</div><div class="sidebar-link"><span class="sidebar-icon">⚙</span>Pengaturan akun</div></aside>' +
    '<main class="school-main"><div class="school-breadcrumb">Beranda　›　' + esc(config.section) + '　›　<b>' + esc(config.brand) + '</b></div><section class="school-heading"><div><div class="school-kicker">Layanan ' + esc(config.section) + '</div><h1>' + esc(config.brand) + '</h1><p>Kelola dan lihat dokumen akademik yang tersedia.</p></div><span class="term-chip">Portal aktif</span></section>' +
    '<section class="lookup-card"><div class="lookup-head"><strong>Cari dokumen</strong><span>' + esc(formDescription) + '</span></div><form id="record-lookup" class="lookup-form" method="get" action="/' + esc(challenge.slug) + '"><div class="lookup-field"><label for="record-id">' + (challenge.slug === 'idor-1' ? 'Nomor rapor · parameter id' : 'Nomor dokumen') + '</label><input id="record-id" type="text" ' + (challenge.slug === 'idor-1' ? 'inputmode="numeric"' : 'inputmode="text"') + ' name="id" value="' + esc(currentId) + '" autocomplete="off" aria-label="ID dokumen"></div><button type="submit">Tampilkan dokumen</button></form></section>' +
    recordHtml + (isAjax ? '<section class="lookup-card related-card"><div class="lookup-head"><strong>Aktivitas terkait</strong><span>Informasi terbaru dari layanan sekolah</span></div><p id="related-summary" class="record-note">Memuat informasi…</p></section>' : '') + '</main></div><footer class="school-footer"><span>SMK NUSANTARA DIGITAL · PORTAL AKADEMIK</span><span>Dokumen ditampilkan sesuai permintaan layanan.</span></footer>' + apiScript + '</body></html>';
  return { html, responseType: 'text/html; charset=utf-8', statusCode: record ? 200 : 404 };
}

async function submitFlag(req, res, challenge) {
  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.setHeader('allow', 'POST');
    res.setHeader('content-type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ accepted: false, message: 'Gunakan method POST.' }));
  }
  try {
    let body = req.body;
    const contentType = String(req.headers['content-type'] || '');
    if (Buffer.isBuffer(body)) body = body.toString('utf8');
    if (typeof body === 'string') body = contentType.includes('application/json') ? JSON.parse(body) : Object.fromEntries(new URLSearchParams(body));
    if (!body || typeof body !== 'object') {
      const chunks = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const raw = Buffer.concat(chunks).toString('utf8');
      body = contentType.includes('application/json') ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw));
    }
    const submitted = String(body.flag || '').trim();
    const accepted = submitted !== '' && submitted === F(challenge.env);
    res.statusCode = 200;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    return res.end(JSON.stringify({ accepted, message: accepted ? 'Flag benar. Tantangan berhasil diselesaikan.' : 'Flag salah. Periksa kembali hasil analisismu.' }));
  } catch (error) {
    console.error('[lab-submit]', challenge.slug, error.key ? 'missing env: ' + error.key : error.message);
    res.statusCode = 503;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ accepted: false, message: 'Submit belum siap. Hubungi panitia.' }));
  }
}

function levelPage(level) {
  const items = challenges.filter(challenge => challenge.level === level);
  const next = level < 3 ? '<a class="btn btn-primary" href="/level-' + (level + 1) + '">Level berikutnya →</a>' : '';
  const cards = items.map(card).join('');
  return shell('<main><div class="crumb"><a href="/">← Semua tantangan</a>　/　Level ' + level + '</div><section class="game-title"><span class="level-badge">LEVEL ' + level + ' · ' + levelTitles[level] + '</span><h1>' + levelTitles[level] + '</h1><p>' + esc(levelDescriptions[level]) + ' Empat kategori, satu flag untuk setiap misi.</p></section><div class="challenge-grid">' + cards + '</div><div class="hero-actions"><a class="btn" href="/">Kembali ke dashboard</a>' + next + '</div></main>', 'Level ' + level + ' — Cyber Lab');
}

function notFound() {
  return shell('<main class="not-found"><span class="eyebrow">404 · RUTE TIDAK DITEMUKAN</span><h1>Halaman tidak ditemukan</h1><p>Pilih salah satu misi dari dashboard latihan.</p><a class="btn btn-primary" href="/">Kembali ke dashboard</a></main>', '404 — Cyber Lab');
}

// Admin-only self-check, not linked from any page. Reports whether each flag
// env var is set (name only, never the value) plus the SQLite runtime
// status, so the organizer can confirm a deploy is complete before handing
// the link to peserta instead of finding out live when a submit returns 503.
// If STATUS_KEY is set in the environment, /_status requires ?key=<value> or
// it responds 404 as if the route didn't exist; if STATUS_KEY is unset the
// page is reachable by anyone who knows the path and says so at the top.
function statusPage(req, res, url) {
  const gate = process.env.STATUS_KEY;
  if (gate && url.searchParams.get('key') !== gate) {
    res.statusCode = 404;
    res.setHeader('content-type', 'text/html; charset=utf-8');
    return res.end(notFound());
  }
  const rows = REQUIRED_FLAG_KEYS.map(key => {
    const ok = typeof process.env[key] === 'string' && process.env[key].trim() !== '';
    return '<div class="side-row"><span>' + key + '</span><b style="color:' + (ok ? 'var(--lime)' : '#ff8e8e') + '">' + (ok ? 'OK' : 'BELUM DISET') + '</b></div>';
  }).join('');
  const missing = REQUIRED_FLAG_KEYS.filter(key => !(typeof process.env[key] === 'string' && process.env[key].trim() !== ''));
  const banner = !gate
    ? '<div class="objective"><strong>Perhatian</strong><span>STATUS_KEY belum diset, halaman ini bisa diakses siapa pun yang tahu path-nya. Tambahkan env STATUS_KEY lalu buka dengan ?key=... untuk menutupnya.</span></div>'
    : '';
  const summary = missing.length === 0
    ? '<div class="objective"><strong>Status</strong><span>Semua 12 flag sudah diset. Lab siap dipakai.</span></div>'
    : '<div class="objective"><strong>Status</strong><span>' + missing.length + ' dari 12 flag belum diset: ' + missing.join(', ') + '. Tambahkan di Vercel → Settings → Environment Variables, lalu redeploy — perubahan env TIDAK berlaku di deployment yang sudah jalan.</span></div>';
  res.statusCode = 200;
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.setHeader('x-robots-tag', 'noindex, nofollow');
  res.setHeader('cache-control', 'no-store');
  return res.end(shell(
    '<main><div class="crumb">Diagnostik panitia, tidak ditautkan di mana pun</div>' +
    '<section class="game-title"><h1>Status Lab</h1><p>Node ' + esc(process.version) + ' · SQLite ' + (DatabaseSync ? 'tersedia' : 'TIDAK tersedia (' + esc(sqliteLoadError ? sqliteLoadError.message : '') + ')') + '</p></section>' +
    banner + summary +
    '<section class="side-card" style="margin-top:18px"><h3>Flag env vars</h3>' + rows + '</section></main>',
    'Status Lab — Cyber Lab'
  ));
}

async function readJsonRequest(req) {
  let body = req.body;
  if (Buffer.isBuffer(body)) body = body.toString('utf8');
  if (typeof body === 'string') return JSON.parse(body);
  if (body && typeof body === 'object') return body;
  const chunks = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  if (!chunks.length) throw new Error('Empty JSON body');
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function sendIdorRecord(res, output) {
  res.statusCode = output.record ? 200 : 404;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  return res.end(JSON.stringify(output.record
    ? { record: output.record }
    : { error: output.output, requestedId: output.requestedId }));
}

async function route(req, res) {
  const url = new URL(req.url, 'http://localhost');
  let page = (url.searchParams.get('p') ?? url.pathname.slice(1)).replace(/\/$/, '');
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'no-referrer');
  if (page.toLowerCase() === 'writeup_panitia.md') {
    res.statusCode = 404;
    res.setHeader('content-type', 'text/plain; charset=utf-8');
    res.setHeader('x-robots-tag', 'noindex, nofollow');
    return res.end('Not Found');
  }
  const apiMatch = page.match(/^lab-api\/([a-z0-9-]+)$/i);
  if (apiMatch) {
    res.statusCode = 404;
    res.setHeader('content-type', 'text/plain; charset=utf-8');
    return res.end('Not Found');
  }
  if (page.toLowerCase() === '_status') return statusPage(req, res, url);
  page = aliases[page] || page;
  const submitMatch = page.match(/^lab-submit\/([a-z0-9-]+)$/i);
  if (submitMatch) {
    const challenge = challenges.find(item => item.slug === submitMatch[1].toLowerCase());
    if (!challenge) {
      res.statusCode = 404;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify({ accepted: false, message: 'Challenge tidak ditemukan.' }));
    }
    return submitFlag(req, res, challenge);
  }
  if (page === 'idor-2/activity' || page === 'idor-3/notifications') {
    if (req.method !== 'GET') {
      res.statusCode = 405;
      res.setHeader('allow', 'GET');
      res.setHeader('content-type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify({ error: 'Gunakan method GET.' }));
    }
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    if (page === 'idor-2/activity') {
      return res.end(JSON.stringify({
        events: [{ time: '2026-11-18 14:32', summary: 'Rekonsiliasi invoice kegiatan', batch: 'PENSI-17', invoice_ref: 'INV-ARCH-6F2A9C' }]
      }));
    }
    return res.end(JSON.stringify({
      notifications: [{ time: '2026-11-21 09:14', title: 'Catatan pendampingan diperbarui', attachment_code: Buffer.from('NOTE-9D2F-A71C').toString('base64') }]
    }));
  }
  const idorRecordMatch = page.match(/^idor-([23])\/record$/i);
  if (idorRecordMatch) {
    const slug = 'idor-' + idorRecordMatch[1];
    const challenge = challenges.find(item => item.slug === slug);
    if (slug === 'idor-2') {
      if (req.method !== 'GET') {
        res.statusCode = 405;
        res.setHeader('allow', 'GET');
        res.setHeader('content-type', 'application/json; charset=utf-8');
        return res.end(JSON.stringify({ error: 'Gunakan method GET.' }));
      }
      const id = req.headers['x-invoice-id'];
      if (typeof id !== 'string' || !id.trim()) {
        res.statusCode = 400;
        res.setHeader('content-type', 'application/json; charset=utf-8');
        return res.end(JSON.stringify({ error: 'Header X-Invoice-Id wajib diisi.' }));
      }
      return sendIdorRecord(res, challenge.run(new URLSearchParams({ id: id.trim() })));
    }
    if (req.method !== 'POST') {
      res.statusCode = 405;
      res.setHeader('allow', 'POST');
      res.setHeader('content-type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify({ error: 'Gunakan method POST.' }));
    }
    if (!String(req.headers['content-type'] || '').toLowerCase().includes('application/json')) {
      res.statusCode = 415;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify({ error: 'Body harus menggunakan application/json.' }));
    }
    try {
      const body = await readJsonRequest(req);
      const id = body && (typeof body.document_id === 'string' || typeof body.document_id === 'number')
        ? String(body.document_id).trim()
        : '';
      if (!id) {
        res.statusCode = 400;
        res.setHeader('content-type', 'application/json; charset=utf-8');
        return res.end(JSON.stringify({ error: 'Field document_id wajib diisi.' }));
      }
      return sendIdorRecord(res, challenge.run(new URLSearchParams({ id })));
    } catch {
      res.statusCode = 400;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify({ error: 'Body JSON tidak valid.' }));
    }
  }
  res.setHeader('content-type', 'text/html; charset=utf-8');
  if (page === '' || page === 'index') return res.end(home());
  const levelMatch = page.match(/^level-([123])$/);
  if (levelMatch) return res.end(levelPage(Number(levelMatch[1])));
  const detailMatch = page.match(/^challenge\/([a-z0-9-]+)$/i);
  if (detailMatch) {
    const challenge = challenges.find(item => item.slug === detailMatch[1].toLowerCase());
    if (!challenge) {
      res.statusCode = 404;
      return res.end(notFound());
    }
    return res.end(challengePage(challenge));
  }
  const challenge = challenges.find(item => item.slug === page);
  if (!challenge) {
    res.statusCode = 404;
    return res.end(notFound());
  }
  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.setHeader('allow', 'GET');
    return res.end(notFound());
  }
  if (challenge.slug === 'idor-2' || challenge.slug === 'idor-3') {
    const defaultId = challenge.slug === 'idor-2' ? 'INV-2026-0412' : 'DOC-4B7A-92';
    const baseline = new URLSearchParams({ id: defaultId });
    try {
      const output = challenge.run(baseline);
      const target = targetPage(challenge, baseline, output);
      res.setHeader('content-type', target.responseType);
      res.setHeader('cache-control', 'no-store');
      return res.end(target.html);
    } catch (error) {
      console.error('[target]', challenge.slug, error.key ? 'missing env: ' + error.key : error.message);
      res.statusCode = 503;
      res.setHeader('content-type', 'text/html; charset=utf-8');
      return res.end(shell('<main><section class="target-panel"><h1>Service unavailable</h1><p>Target belum siap. Hubungi panitia.</p></section></main>', 'Target unavailable'));
    }
  }
  if (!challenge.fields.every(item => url.searchParams.has(item.name))) {
    const query = new URLSearchParams();
    challenge.fields.forEach(item => query.set(item.name, url.searchParams.has(item.name) ? url.searchParams.get(item.name) : challenge.defaults[item.name]));
    res.statusCode = 302;
    res.setHeader('location', '/' + challenge.slug + '?' + query.toString());
    return res.end();
  }
  try {
    const output = challenge.run(url.searchParams);
    const target = targetPage(challenge, url.searchParams, output);
    if (target.statusCode) res.statusCode = target.statusCode;
    else if (output.output.startsWith('Database:')) res.statusCode = 500;
    res.setHeader('content-type', target.responseType);
    res.setHeader('cache-control', 'no-store');
    if (challenge.category === 'IDOR') res.setHeader('x-content-type-options', 'nosniff');
    return res.end(target.html);
  } catch (error) {
    console.error('[target]', challenge.slug, error.key ? 'missing env: ' + error.key : error.message);
    res.statusCode = 503;
    res.setHeader('content-type', 'text/html; charset=utf-8');
    return res.end(shell('<main><section class="target-panel"><h1>Service unavailable</h1><p>Target belum siap. Hubungi panitia.</p></section></main>', 'Target unavailable'));
  }
}

module.exports = async (req, res) => {
  try {
    return await route(req, res);
  } catch (error) {
    // Last-resort net: an unexpected bug here should never show Vercel's raw
    // platform crash screen. Full detail goes to the function logs only.
    console.error('[route] unhandled error:', error);
    try {
      res.statusCode = 500;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify({ error: 'Terjadi kesalahan di server. Coba lagi nanti.' }));
    } catch (sendError) {
      console.error('[route] failed to send error response:', sendError);
      return res.end();
    }
  }
};

