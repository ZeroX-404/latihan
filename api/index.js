const { DatabaseSync } = require('node:sqlite');
const path = require('node:path').posix;
const F = k => {
  const value = process.env[k];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Missing required environment variable: ${k}`);
  }
  return value;
};
const esc = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const form = (name, hint) => `<form><input name="${name}" placeholder="${hint}" size="40"><button>Kirim</button></form>`;

const chall = {
  // 1. SQL Injection (UNION)
  kantin(q) {
    const s = q.get('q') || '';
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE menu(nama TEXT, harga INT);
      INSERT INTO menu VALUES('Rawon',15000),('Rujak Cingur',12000),('Es Dawet',5000);
      CREATE TABLE brankas_bu_kantin(isi TEXT);`);
    db.prepare('INSERT INTO brankas_bu_kantin VALUES(?)').run(F('FLAG_SQLI'));
    let out;
    try {
      out = db.prepare(`SELECT nama, harga FROM menu WHERE nama LIKE '%${s}%'`).all()
        .map(r => `<li>${esc(r.nama)} - ${esc(r.harga)}</li>`).join('');
    } catch (e) { out = `<li>${esc(e.message)}</li>`; }
    return `<h1>Kantin Online</h1>${form('q', 'cari menu')}<ul>${out}</ul>`;
  },
  // 2. Command injection (simulasi shell, spasi diblokir)
  ping(q) {
    const h = q.get('host') || '';
    const fs = { 'index.js': '// bukan di sini', 'flag_9c1e.txt': F('FLAG_CMDI') };
    let out = '';
    if (/\s/.test(h)) out = 'Ditolak: spasi tidak boleh!';
    else if (h) {
      const [host, ...cmds] = h.split(/;|\|\||&&|\|/);
      out = `PING ${host}: 1 packet transmitted, 1 received\n`;
      for (const c of cmds) {
        const [bin, ...args] = c.replace(/\$\{IFS\}|\$IFS(\$9)?/g, ' ').trim().split(/ +/);
        if (bin === 'ls') out += Object.keys(fs).join('\n') + '\n';
        else if (bin === 'id' || bin === 'whoami') out += 'www-data\n';
        else if (bin === 'cat') out += args.map(a => fs[a.replace(/^\.\//, '')] || `cat: ${a}: No such file`).join('\n') + '\n';
        else out += `sh: ${bin}: not found\n`;
      }
    }
    return `<h1>Cek Server Lab</h1>${form('host', '127.0.0.1')}<pre>${esc(out)}</pre>`;
  },
  // 3. Directory traversal (filter sekali jalan)
  mading(q) {
    const file = q.get('file') || 'jadwal.txt';
    const fs = {
      '/var/www/pages/jadwal.txt': 'Senin: upacara. Jumat: pramuka.',
      '/var/www/pages/info.txt': 'Mading digital SMK.',
      '/etc/passwd': 'root:x:0:0:root:/root:/bin/sh\npanitia:x:1000:1000:simpan flag.txt di home:/home/panitia:/bin/sh',
      '/home/panitia/flag.txt': F('FLAG_LFI'),
    };
    const target = path.join('/var/www/pages', file.replace(/\.\.\//g, ''));
    return `<h1>Mading</h1><a href="?file=jadwal.txt">Jadwal</a> | <a href="?file=info.txt">Info</a><pre>${esc(fs[target] || 'File tidak ditemukan: ' + target)}</pre>`;
  },
  // 4. IDOR (id di-base64)
  rapor(q) {
    const data = {
      1000: ['Wali Kelas', F('FLAG_IDOR')],
      1006: ['Sari', 'Nilai: 88'], 1007: ['Kamu (siswa)', 'Nilai: 80'], 1008: ['Budi', 'Nilai: 75'],
    };
    const id = Buffer.from(q.get('id') || 'MTAwNw==', 'base64').toString();
    const [nama, isi] = data[id] || ['-', 'Rapor tidak ada'];
    return `<h1>E-Rapor</h1><a href="?id=MTAwNw==">Rapor saya</a><h3>${esc(nama)}</h3><p>${esc(isi)}</p>`;
  },
};

module.exports = (req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = (u.searchParams.get('p') ?? u.pathname.slice(1)).replace(/\/$/, '');
  if (p.toLowerCase() === 'writeup_panitia.md') {
    res.statusCode = 404;
    res.setHeader('content-type', 'text/plain; charset=utf-8');
    res.setHeader('x-robots-tag', 'noindex, nofollow');
    return res.end('Not Found');
  }
  const page = Object.hasOwn(chall, p) ? chall[p](u.searchParams)
    : '<h1>Web Sesi 1</h1>' + Object.keys(chall).map(k => `<p><a href="/${k}">${k}</a></p>`).join('');
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><meta name="viewport" content="width=device-width"><body style="font-family:monospace;max-width:640px;margin:2em auto;padding:0 1em">${page}`);
};
