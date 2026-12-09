#!/usr/bin/env node
// get-initdata.js — ambil initData (query) Mini App Telegram lewat login akun sendiri.
// Alur: login MTProto (nomor + OTP) → messages.requestWebView → ambil tgWebAppData dari URL.
// Tidak ada server pihak ketiga: initData ditandatangani Telegram, kita hanya membacanya.

const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const VERSION = '1.0.1';

// GramJS menulis log [INFO]/[DEBUG] miliknya ke stdout — mengotori output yang dipipe.
// Saring hanya baris berformat log GramJS; keluaran kita sendiri tidak pernah berbentuk itu.
// Node 22 memunculkan ExperimentalWarning localStorage dari GramJS — bukan masalah, tapi berisik.
process.on('warning', (w) => { if (w.name !== 'ExperimentalWarning') console.warn(w.message); });

if (process.env.GRAMJS_LOG !== '1') {
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk, ...rest) =>
    typeof chunk === 'string' && /\[(INFO|DEBUG)\] - /.test(chunk) ? true : write(chunk, ...rest);
}

const HERE = __dirname;
const argv = process.argv.slice(2);
const cmd = argv[0] || 'help';
const has = (k) => argv.includes(k);
const arg = (k, d = null) => {
  const i = argv.indexOf(k);
  return i > -1 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
};

/* ───────────────────────────── banner ───────────────────────────── */
const ON = process.stdout.isTTY && !process.env.NO_COLOR && !has('--quiet') && !has('-q');
const A = (c) => (s) => (ON ? `\u001b[${c}m${s}\u001b[0m` : String(s));
const dim = A('2'), bold = A('1'), cyan = A('36'), green = A('32'), yellow = A('33'), red = A('31');

function banner() {
  if (!ON) return;
  const rows = [
    ['T E L E G R A M', 'initData helper'],
    ['project', 'Mini App · login MTProto'],
    ['author', '19Seniman'],
    ['build', `v${VERSION}`],
  ];
  const L = Math.max(...rows.map((r) => r[0].length));
  const V = Math.max(...rows.map((r) => r[1].length));
  const W = 1 + L + 2 + V + 1;
  const rule = (l, r) => dim(l + '─'.repeat(W) + r);
  console.log('');
  console.log(rule('┌', '┐'));
  for (const [a, b] of rows) {
    const label = a === 'T E L E G R A M' ? cyan(bold(a.padEnd(L))) : dim(bold(a.padEnd(L)));
    console.log(dim('│') + ' ' + label + '  ' + b.padEnd(V) + ' ' + dim('│'));
  }
  console.log(rule('└', '┘'));
  console.log('');
}

/* ───────────────────────────── util ───────────────────────────── */
const ok = (m) => console.log(`${green('✔')} ${m}`);
const warn = (m) => console.log(`${yellow('!')} ${m}`);
const fail = (m) => console.error(`${red('✖')} ${m}`);
const die = (m) => { fail(m); process.exit(1); };

function loadEnv() {
  const out = { ...process.env };
  for (const p of [path.join(HERE, '.env'), path.join(process.cwd(), '.env')]) {
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
      if (!m || out[m[1]] !== undefined) continue;
      let v = m[2];
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (v !== '') out[m[1]] = v;
    }
  }
  return out;
}
const ENV = loadEnv();

let rl = null;
function ask(question, { hidden = false } = {}) {
  if (!process.stdin.isTTY) return Promise.reject(new Error(`input tidak interaktif — pakai flag (${question.trim()})`));
  if (!rl) rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (!hidden) return new Promise((res) => rl.question(question, (a) => res(a.trim())));

  return new Promise((res) => {
    process.stdout.write(question);
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.resume();
    let buf = '';
    const onData = (chunk) => {
      const s = chunk.toString('utf8');
      for (const ch of s) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false);
          stdin.removeListener('data', onData);
          stdin.pause();
          process.stdout.write('\n');
          res(buf);
          return;
        }
        if (ch === '\u0003') { stdin.setRawMode(false); process.stdout.write('\n'); process.exit(130); }
        if (ch === '\u007f' || ch === '\b') { buf = buf.slice(0, -1); continue; }
        buf += ch;
      }
    };
    stdin.on('data', onData);
  });
}

/* ───────────────────── InputPeer → InputUser (wajib) ───────────────────── */
/**
 * messages.requestWebView punya dua field berbeda tipe:
 *   peer: InputPeer   (boleh InputPeerUser)
 *   bot : InputUser   (HARUS InputUser#f21158c6)
 * getInputEntity() mengembalikan InputPeerUser#dde8a54c, dan Telegram menolak
 * objek itu di field bot dengan 400 BOT_INVALID. Jadi harus dikonversi.
 */
function asInputUser(Api, peer) {
  if (!peer) throw new Error('entitas bot kosong');
  if (peer.userId === undefined || peer.userId === null) {
    throw new Error('username yang diberikan bukan user/bot (mungkin channel atau grup)');
  }
  if (peer instanceof Api.InputUser) return peer;
  const out = new Api.InputUser({ userId: peer.userId, accessHash: peer.accessHash });
  if (peer.min) out.min = true;
  return out;
}

/* ───────────────────────────── parser initData ───────────────────────────── */
/** URL webview Telegram -> initData. Bentuk: https://host/#tgWebAppData=<urlencoded>&tgWebAppVersion=..&tgWebAppPlatform=.. */
function parseWebViewUrl(url) {
  const hash = String(url || '').split('#')[1] || '';
  if (!hash) throw new Error('URL tidak punya fragment (#tgWebAppData=…)');
  const params = new URLSearchParams(hash);
  const initData = params.get('tgWebAppData');
  if (!initData) throw new Error('fragment tidak memuat tgWebAppData');
  return {
    initData,
    version: params.get('tgWebAppVersion') || '',
    platform: params.get('tgWebAppPlatform') || '',
    fields: Object.fromEntries(new URLSearchParams(initData)),
  };
}

function describe(parsed) {
  const f = parsed.fields;
  let user = null;
  try { user = f.user ? JSON.parse(f.user) : null; } catch { user = null; }
  const authDate = Number(f.auth_date || 0);
  return {
    akun: user ? (user.username ? '@' + user.username : [user.first_name, user.last_name].filter(Boolean).join(' ') || String(user.id)) : '-',
    telegramId: user?.id ?? '-',
    authDate: authDate ? new Date(authDate * 1000).toISOString().replace('T', ' ').slice(0, 19) + 'Z' : '-',
    umurMenit: authDate ? Math.max(0, Math.round((Date.now() / 1000 - authDate) / 60)) : null,
    queryId: f.query_id || '-',
    hash: f.hash ? f.hash.slice(0, 12) + '…' : '-',
    signature: f.signature ? 'ada' : 'tidak ada',
    versi: parsed.version || '-',
    platform: parsed.platform || '-',
  };
}

/* ───────────────────────────── initData -> .env ───────────────────────────── */
function writeEnvFile(file, value) {
  const line = `INIT_DATA=${value}`;
  let body = '';
  try { body = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); } catch { body = ''; }
  const re = /^\s*INIT_DATA\s*=.*$/m;
  let next;
  if (re.test(body)) next = body.replace(re, line);
  else next = (body && !body.endsWith('\n') ? body + '\n' : body) + line + '\n';
  fs.writeFileSync(file, next, { mode: 0o600 });
  try { fs.chmodSync(file, 0o600); } catch {}
  return file;
}

/* ───────────────────────────── kredensial ───────────────────────────── */
const SESSION_FILE = path.resolve(HERE, arg('--session') || ENV.TG_SESSION_FILE || 'tg-session.txt');
const API_ID = Number(arg('--api-id') || ENV.TG_API_ID || 0);
const API_HASH = arg('--api-hash') || ENV.TG_API_HASH || '';
// Bot apa pun yang punya Mini App bisa dipakai: --bot <username>, atau TG_BOT di .env.
// Default diarahkan ke bot Epsilon supaya sekali jalan tanpa konfigurasi.
const BOT = (arg('--bot') || ENV.TG_BOT || ENV.EPS_BOT || 'Epsiloncrypto_bot')
  .replace(/^@/, '')
  .replace(/^https?:\/\/t\.me\//i, '')
  .split(/[/?#]/)[0];
const WEBAPP_URL = arg('--url') || ENV.TG_WEBAPP_URL || ENV.EPS_WEBAPP_URL || '';
const START_PARAM = arg('--start-param') || ENV.TG_START_PARAM || '';

function needCredentials() {
  const missing = [];
  if (!API_ID) missing.push('TG_API_ID');
  if (!API_HASH) missing.push('TG_API_HASH');
  if (!BOT) missing.push('EPS_BOT');
  if (!missing.length) return;
  die(
    `belum lengkap: ${missing.join(', ')}\n
  Isi di .env (folder ini):
    TG_API_ID=1234567              # my.telegram.org → API development tools
    TG_API_HASH=abcdef0123...      # idem
    TG_BOT=username_bot            # tanpa @, bot apa pun yang punya Mini App

  Atau lewat flag: --api-id 1234567 --api-hash abc... --bot namabot`,
  );
}

function readSession() {
  try { return fs.readFileSync(SESSION_FILE, 'utf8').trim(); } catch { return ''; }
}
function saveSession(client) {
  const s = client.session.save();
  fs.writeFileSync(SESSION_FILE, s, { mode: 0o600 });
  try { fs.chmodSync(SESSION_FILE, 0o600); } catch {}
  return s;
}

/* ───────────────────────────── perintah ───────────────────────────── */
const TIMEOUT_MS = Number(arg('--timeout') || ENV.TG_TIMEOUT_MS || 120000);
const withTimeout = (p, label) =>
  Promise.race([
    p,
    new Promise((_, rej) =>
      setTimeout(
        () => rej(new Error(`${label} timeout ${Math.round(TIMEOUT_MS / 1000)}s — cek koneksi / api_id (--timeout untuk memperpanjang)`)),
        TIMEOUT_MS,
      ).unref(),
    ),
  ]);

async function connect() {
  let TelegramClient, Api, StringSession;
  try {
    ({ TelegramClient, Api, sessions: { StringSession } } = require('telegram'));
  } catch {
    die('paket "telegram" belum terpasang. Jalankan: npm install');
  }
  const client = new TelegramClient(new StringSession(readSession()), API_ID, API_HASH, {
    connectionRetries: 3,
    retryDelay: 500,
    autoReconnect: false,
    deviceModel: 'getinitdata',
    systemVersion: 'Windows',
    appVersion: String(VERSION),
    langCode: 'en',
  });


  let lastAuthErr = '';
  const phone = arg('--phone') || ENV.TG_PHONE || '';
  const code = arg('--code') || '';
  const pass = arg('--password') || '';

  try {
    await withTimeout(
      client.start({
        phoneNumber: async () => phone || (await ask('Nomor Telegram (mis. +62812xxxx): ')),
        phoneCode: async (viaApp) =>
          code || (await ask(viaApp === false ? 'Kode OTP (SMS): ' : 'Kode OTP (dari aplikasi Telegram): ')),
        password: async (hint) =>
          pass || (await ask(`Password 2FA${hint ? ` (petunjuk: ${hint})` : ''}: `, { hidden: true })),
        forceSMS: has('--force-sms'),
        onError: (e) => {
          const msg = e.message || String(e);
          // kesalahan kredensial tidak akan sembuh dengan retry
          if (/API_ID_INVALID|API_ID_PUBLISHED_FLOOD|API_HASH_INVALID|PHONE_NUMBER_INVALID|PHONE_NUMBER_BANNED/.test(msg)) {
            fail(msg);
            fail('api_id / api_hash / nomor salah — perbaiki di my.telegram.org, lalu ulangi.');
            process.exit(1);
          }
          if (msg !== lastAuthErr) fail(msg);
          lastAuthErr = msg;
          return false; // berhenti, jangan ulang otomatis
        },
      }),
      'login',
    );
  } catch (e) {
    await client.disconnect().catch(() => {});
    throw e;
  }

  saveSession(client);
  return { client, Api };
}

async function cmdInit() {
  needCredentials();
  const { client, Api } = await connect();
  const me = await client.getMe();
  ok(`login sebagai ${me.username ? '@' + me.username : [me.firstName, me.lastName].filter(Boolean).join(' ') || me.id}`);

  let peer, botUser;
  try {
    peer = await client.getInputEntity(BOT);
    botUser = asInputUser(Api, peer);
  } catch (e) {
    await client.disconnect();
    die(`@${BOT} tidak bisa dipakai: ${e.message}\n  Pastikan username benar (tanpa @) dan akunmu sudah pernah /start bot itu.`);
  }

  try {
    const full = await client.getEntity(BOT);
    if (full.bot !== true) {
      await client.disconnect();
      die(`@${BOT} bukan bot (${full.className || 'entitas lain'}). Cek ulang TG_BOT.`);
    }
  } catch (e) {
    if (/bukan bot/.test(e.message)) throw e;
  }

  const req = { peer, bot: botUser, platform: 'android' };
  if (WEBAPP_URL) req.url = WEBAPP_URL;
  else req.fromBotMenu = true;
  if (START_PARAM) req.startParam = START_PARAM;

  const started = Date.now();
  let res;
  try {
    res = await withTimeout(client.invoke(new Api.messages.RequestWebView(req)), 'requestWebView');
  } catch (e) {
    await client.disconnect();
    const m = e.message || '';
    const code = (m.match(/\b(BOT_INVALID|BOT_WEBVIEW_DISABLED|BOT_MENU_DISABLED|URL_INVALID|PEER_ID_INVALID)\b/) || [])[1];
    const hint = {
      BOT_INVALID: `Telegram tidak mengenali @${BOT} sebagai bot pada request ini.`,
      BOT_WEBVIEW_DISABLED: `@${BOT} punya Mini App tapi tidak bisa dibuka lewat menu. Coba: --url <url-webapp>`,
      BOT_MENU_DISABLED: `@${BOT} tidak punya menu button. Coba: --url <url-webapp>`,
      URL_INVALID: 'URL web app tidak valid. Cek --url / TG_WEBAPP_URL.',
      PEER_ID_INVALID: `Akun ini belum pernah membuka chat @${BOT}. Kirim /start dulu.`,
    }[code];
    die(hint ? `${m}\n  ${hint}` : m);
  }
  await client.disconnect();

  const parsed = parseWebViewUrl(res.url);
  const d = describe(parsed);

  if (has('--json')) {
    console.log(JSON.stringify({ ...d, url: res.url, initData: parsed.initData }, null, 2));
  } else if (!ON) {
    console.log(parsed.initData); // mode pipe: keluaran bersih, siap disimpan
  } else {
    const rows = [
      ['akun', d.akun],
      ['telegram id', String(d.telegramId)],
      ['auth_date', `${d.authDate} (${d.umurMenit ?? '?'} menit lalu)`],
      ['query_id', d.queryId],
      ['hash', d.hash],
      ['signature', d.signature],
      ['webapp', `${d.versi} · ${d.platform}`],
      ['bot', '@' + BOT],
    ];
    const L = Math.max(...rows.map((r) => r[0].length));
    console.log('');
    for (const [a, b] of rows) console.log(`  ${dim(a.padEnd(L))}  ${b}`);
    console.log('');
    if ((d.umurMenit ?? 0) > 60) warn('auth_date lebih dari 60 menit — sebagian server menolak initData lama. Jalankan ulang.');
    console.log(dim('  INIT_DATA:'));
    console.log(parsed.initData);
    console.log('');
    console.log(dim(`  diambil dalam ${Date.now() - started} ms · sesi: ${path.basename(SESSION_FILE)}`));
  }

  const outFile = arg('--out');
  if (outFile) {
    fs.writeFileSync(path.resolve(process.cwd(), outFile), parsed.initData + '\n', { mode: 0o600 });
    ok(`initData ditulis ke ${outFile}`);
  }
  if (has('--env')) {
    const f = writeEnvFile(path.join(HERE, '.env'), parsed.initData);
    ok(`INIT_DATA diperbarui di ${path.relative(process.cwd(), f) || f} — lanjut: node epsilon.js login`);
  }
  return parsed;
}

async function cmdMe() {
  needCredentials();
  if (!readSession()) die(`belum ada sesi (${path.basename(SESSION_FILE)}). Jalankan: node get-initdata.js init`);
  const { client } = await connect();
  const me = await client.getMe();
  ok(`${me.username ? '@' + me.username : me.firstName || me.id} · id ${me.id} · ${me.phone || '(nomor disembunyikan)'}`);
  await client.disconnect();
}

async function cmdLogout() {
  needCredentials();
  if (!readSession()) die('tidak ada sesi untuk dihapus');
  const { client, Api } = await connect();
  try { await client.invoke(new Api.auth.LogOut()); ok('sesi Telegram dicabut (logout)'); } catch (e) { warn(`logout: ${e.message}`); }
  await client.disconnect();
  try { fs.rmSync(SESSION_FILE); } catch {}
  ok(`${path.basename(SESSION_FILE)} dihapus`);
}

function selfTest() {
  const sample = {
    url:
      'https://mining.epsilons.io/#tgWebAppData=' +
      encodeURIComponent(
        'query_id=AAHdF6IQAAAAAN0XohDhrOrc&user=%7B%22id%22%3A279058397%2C%22first_name%22%3A%22Vlad%22%2C%22username%22%3A%22vdkfrost%22%7D&auth_date=1765286400&hash=8f2c1f0d9a7b4c3e5f60718293a4b5c6d7e8f901a2b3c4d5e6f708192a3b4c5d&signature=abc123',
      ) +
      '&tgWebAppVersion=8.0&tgWebAppPlatform=android',
  };
  const parsed = parseWebViewUrl(sample.url);
  const d = describe(parsed);
  const checks = [
    ['initData ter-parse', parsed.initData.startsWith('query_id=')],
    ['user terbaca', d.akun === '@vdkfrost'],
    ['telegram id', String(d.telegramId) === '279058397'],
    ['platform', d.platform === 'android'],
    ['versi', d.versi === '8.0'],
    ['hash terpotong', d.hash.endsWith('…')],
    ['auth_date ISO', /^\d{4}-\d{2}-\d{2} /.test(d.authDate)],
  ];
  // uji konversi InputPeerUser -> InputUser (sumber 400 BOT_INVALID)
  try {
    const { Api } = require('telegram');
    const peer = new Api.InputPeerUser({ userId: 42, accessHash: 99n });
    const asUser = asInputUser(Api, peer);
    checks.push(['bot dikirim sebagai InputUser', asUser instanceof Api.InputUser]);
    checks.push(['userId/accessHash dipertahankan', String(asUser.userId) === '42' && BigInt(asUser.accessHash) === 99n]);
    checks.push(['InputUser tidak dibungkus ulang', asInputUser(Api, asUser) === asUser]);
    let threw = false;
    try { asInputUser(Api, { className: 'InputPeerChannel' }); } catch { threw = true; }
    checks.push(['entitas bukan user ditolak', threw]);
  } catch (e) {
    checks.push([`konversi InputUser (${e.message})`, false]);
  }

  // uji penulisan .env (mengganti baris lama, tidak menghapus kunci lain)
  const os = require('node:os');
  const tmp = path.join(os.tmpdir(), `gi-env-${process.pid}.env`);
  try {
    fs.writeFileSync(tmp, 'FOO=1\nINIT_DATA=lama\nBAR=2\n');
    writeEnvFile(tmp, 'query_id=BARU');
    const body = fs.readFileSync(tmp, 'utf8');
    checks.push(['.env: baris diganti', body.includes('INIT_DATA=query_id=BARU') && !body.includes('INIT_DATA=lama')]);
    checks.push(['.env: kunci lain utuh', body.includes('FOO=1') && body.includes('BAR=2')]);
    fs.writeFileSync(tmp, 'FOO=1');
    writeEnvFile(tmp, 'query_id=BARU');
    checks.push(['.env: ditambahkan bila belum ada', fs.readFileSync(tmp, 'utf8').includes('INIT_DATA=query_id=BARU')]);
  } finally {
    try { fs.rmSync(tmp); } catch {}
  }

  let bad = 0;
  for (const [name, pass] of checks) console.log(`${pass ? green('✔') : red('✖')} ${name}`);
  // negatif
  for (const bad_url of ['https://x/#foo=1', 'https://x/']) {
    let threw = false;
    try { parseWebViewUrl(bad_url); } catch { threw = true; }
    if (!threw) bad++;
    console.log(`${threw ? green('✔') : red('✖')} tolak URL tanpa tgWebAppData (${bad_url})`);
  }
  bad += checks.filter((c) => !c[1]).length;
  console.log('');
  bad ? die(`${bad} pemeriksaan gagal`) : ok('semua pemeriksaan lulus');
}

/* ───────────────────────────── main ───────────────────────────── */
async function main() {
  if (cmd === 'init') await cmdInit();
  else if (cmd === 'me') await cmdMe();
  else if (cmd === 'logout') await cmdLogout();
  else if (cmd === 'self-test') selfTest();
  else {
    console.log(`get-initdata.js — ambil initData Mini App Telegram (v${VERSION})

  node get-initdata.js init           login (nomor + OTP) lalu cetak initData
  node get-initdata.js init --env     sekalian tulis INIT_DATA=… ke .env
  node get-initdata.js init --json    keluaran JSON (akun, hash, initData)
  node get-initdata.js init --out f   simpan initData ke file
  node get-initdata.js me             cek sesi tersimpan
  node get-initdata.js logout         cabut sesi + hapus file sesi
  node get-initdata.js self-test      uji parser tanpa jaringan

Opsi:
  --bot <username>     bot pemilik mini app (tanpa @, default Epsiloncrypto_bot)
  --start-param <data> parameter startapp mini app (kalau link-nya pakai ?startapp=)
  --url <webapp-url>   URL mini app (default: menu button bot)
  --phone <+62...>     nomor Telegram (default: tanya)
  --code <xxxxx>       kode OTP (default: tanya)
  --password <...>     password 2FA (default: tanya, tersembunyi)
  --force-sms          minta kode lewat SMS
  --timeout <ms>       batas tunggu login/request (default 120000)
  --session <file>     file sesi (default tg-session.txt)
  --quiet, -q          tanpa banner

.env: TG_API_ID, TG_API_HASH, TG_BOT (atau EPS_BOT), TG_WEBAPP_URL, TG_START_PARAM

Hasil initData dipakai oleh: INIT_DATA=… di .env → node epsilon.js login`);
  }
}

banner();
main().catch((e) => {
  fail(e.message || String(e));
  if (process.env.DEBUG) console.error(e);
  process.exit(1);
});
