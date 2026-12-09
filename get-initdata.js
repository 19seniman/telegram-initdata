#!/usr/bin/env node
// get-initdata.js — ambil initData (query) Mini App Telegram untuk BANYAK akun sekaligus.
// Login MTProto per akun (nomor + OTP sekali saja, sesi disimpan), lalu
// messages.requestAppWebView / requestWebView → baca tgWebAppData dari URL.
// initData hanya DITAMPILKAN (tidak ditulis ke .env).

const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const VERSION = '2.1.3';
const HERE = __dirname;
const argv = process.argv.slice(2);
const cmd = argv[0] || 'help';
const has = (k) => argv.includes(k);
const arg = (k, d = null) => {
  const i = argv.indexOf(k);
  return i > -1 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
};
const positional = () => {
  const out = [];
  for (let i = 1; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) { if (VALued.has(a)) i += 1; continue; }
    out.push(a);
  }
  return out;
};
const VALued = new Set([
  '--bot', '--url', '--app', '--start-param', '--phone', '--code', '--password',
  '--session', '--accounts', '--api-id', '--api-hash', '--timeout', '--only',
]);

// Node 22 memunculkan ExperimentalWarning localStorage dari GramJS — bukan masalah, tapi berisik.
{
  const emit = process.emitWarning.bind(process);
  const name = (w, a) => (typeof w === 'object' && w ? w.name : typeof a === 'string' ? a : (a && a.type) || '');
  process.emitWarning = (w, ...a) => {
    if (/ExperimentalWarning/.test(name(w, a[0]))) return;
    if (/localStorage is not available/i.test(String(w))) return;
    return emit(w, ...a);
  };
}
// GramJS menulis log [INFO]/[DEBUG]/[WARN] miliknya ke stdout — mengotori keluaran.
if (process.env.GRAMJS_LOG !== '1') {
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk, ...rest) =>
    typeof chunk === 'string' && /\[(INFO|DEBUG|WARN)\] - /.test(chunk) ? true : write(chunk, ...rest);
}

/* ───────────────────────────── banner ───────────────────────────── */
const ON = process.stdout.isTTY && !process.env.NO_COLOR && !has('--quiet') && !has('-q');
const A = (c) => (s) => (ON ? `\u001b[${c}m${s}\u001b[0m` : String(s));
const dim = A('2'), bold = A('1'), cyan = A('36'), green = A('32'), yellow = A('33'), red = A('31');

function banner() {
  if (!ON) return;
  const rows = [
    ['T E L E G R A M', 'initData · multi-akun'],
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

const strip = (s) => String(s ?? '').replace(/\u001b\[[0-9;]*m/g, '');
const vlen = (s) => [...strip(s)].length;
const pad = (s, n, right = false) => {
  const gap = ' '.repeat(Math.max(0, n - vlen(s)));
  return right ? gap + String(s ?? '') : String(s ?? '') + gap;
};

function table(headers, rows, aligns = []) {
  const cols = headers.map((h, i) => Math.max(vlen(h), ...rows.map((r) => vlen(r[i] ?? ''))));
  const rule = (l, m, r) => dim(l + cols.map((w) => '─'.repeat(w + 2)).join(m) + r);
  const line = (cells, isHead) =>
    dim('│') + cells.map((c, i) => ` ${isHead ? bold(pad(c, cols[i], aligns[i] === 'r')) : pad(c, cols[i], aligns[i] === 'r')} `).join(dim('│')) + dim('│');
  console.log(rule('┌', '┬', '┐'));
  console.log(line(headers, true));
  console.log(rule('├', '┼', '┤'));
  for (const r of rows) console.log(line(r, false));
  console.log(rule('└', '┴', '┘'));
}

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
  if (!process.stdin.isTTY) throw new Error(`input tidak interaktif — pakai flag (${question.trim()})`);
  if (!rl) rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (!hidden) return new Promise((res) => rl.question(question, (a) => res(a.trim())));

  return new Promise((res) => {
    process.stdout.write(question);
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.resume();
    let buf = '';
    const onData = (chunk) => {
      for (const ch of chunk.toString('utf8')) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false);
          stdin.removeListener('data', onData);
          stdin.pause();
          process.stdout.write('\n');
          return res(buf);
        }
        if (ch === '\u0003') { stdin.setRawMode(false); process.stdout.write('\n'); process.exit(130); }
        if (ch === '\u007f' || ch === '\b') { buf = buf.slice(0, -1); continue; }
        buf += ch;
      }
    };
    stdin.on('data', onData);
  });
}

/* ───────────────────────────── konfigurasi ───────────────────────────── */
const API_ID = Number(arg('--api-id') || ENV.TG_API_ID || 0);
const API_HASH = arg('--api-hash') || ENV.TG_API_HASH || '';
const BOT = (arg('--bot') || ENV.TG_BOT || ENV.EPS_BOT || 'Epsiloncrypto_bot')
  .replace(/^@/, '')
  .replace(/^https?:\/\/t\.me\//i, '')
  .split(/[/?#]/)[0];
const WEBAPP_URL = arg('--url') || ENV.TG_WEBAPP_URL || ENV.EPS_WEBAPP_URL || '';
const START_PARAM = arg('--start-param') || ENV.TG_START_PARAM || '';
// Mini App "bernama" (link t.me/<bot>/<app>) dibuka lewat requestAppWebView.
const APP_FLAG = arg('--app') || ENV.TG_APP || '';
const APP = APP_FLAG || (BOT === 'Epsiloncrypto_bot' ? 'Epsilon' : '');

const DEBUG = has('--debug') || ENV.TG_DEBUG === '1';
const dbg = (m) => { if (DEBUG) console.error(dim('  · ' + m)); };

const digits = (v) => String(v || '').replace(/[^0-9]/g, '');
const samePhone = (a, b) => !!digits(a) && !!digits(b) && digits(a) === digits(b);
const slug = (s) => String(s).replace(/[^A-Za-z0-9._-]/g, '_');

const ACCOUNTS_FILE = path.resolve(HERE, arg('--accounts') || ENV.TG_ACCOUNTS_FILE || 'accounts.json');
const LEGACY_SESSION = path.resolve(HERE, ENV.TG_SESSION_FILE || 'tg-session.txt');
const sessionPath = (acc) => path.resolve(HERE, acc.session || `tg-session-${slug(acc.name)}.txt`);

// Nilai contoh yang sering ikut tersalin dari pesan bantuan.
const SAMPLE_IDS = new Set(['1234567', '12345', '123456', '0', '1']);
const looksSample = (id, hash) =>
  SAMPLE_IDS.has(String(id)) ||
  /^abcdef0123456789/i.test(String(hash || '')) ||
  /^(x+|\.\.\.|<.*>)$/i.test(String(hash || ''));

function needCredentials() {
  const missing = [];
  if (!API_ID) missing.push('TG_API_ID');
  if (!API_HASH) missing.push('TG_API_HASH');
  if (!BOT) missing.push('TG_BOT');

  if (!missing.length && looksSample(API_ID, API_HASH)) {
    die(
      `TG_API_ID / TG_API_HASH masih berisi NILAI CONTOH (${API_ID} / ${String(API_HASH).slice(0, 12)}…).\n` +
        '  Itu hanya ilustrasi dari pesan bantuan, bukan milik akunmu.\n' +
        '  Telegram akan selalu membalas API_ID_INVALID untuk nilai itu.\n\n' +
        '  Ambil nilai asli: buka https://my.telegram.org → login nomor → API development tools\n' +
        '  → Create new application → salin App api_id (angka) dan App api_hash (32 karakter hex).',
    );
  }
  if (!missing.length && !/^[0-9a-f]{32}$/i.test(API_HASH)) {
    die(`TG_API_HASH harus 32 karakter hex (sekarang ${String(API_HASH).length} karakter). Salin ulang dari my.telegram.org.`);
  }
  if (!missing.length) return;

  die(
    `belum lengkap: ${missing.join(', ')}\n
  Isi di .env (folder ini), pakai nilai ASLI dari my.telegram.org:
    TG_API_ID=<angka dari App api_id>
    TG_API_HASH=<32 karakter dari App api_hash>
    TG_BOT=username_bot            # tanpa @, bot pemilik Mini App

  Atau lewat flag: --api-id <angka> --api-hash <hex> --bot namabot`,
  );
}

/* ───────────────────────────── daftar akun ───────────────────────────── */
function normalizeAccounts(arr) {
  return (Array.isArray(arr) ? arr : [])
    .map((a, i) => {
      if (typeof a === 'string') return { name: a, session: '', phone: '', note: '' };
      return {
        name: String(a.name || `akun${i + 1}`),
        session: a.session || '',
        phone: a.phone ? '+' + digits(a.phone) : '',
        note: a.note || '',
      };
    })
    .filter((a) => a.name);
}

function readAccountsFile() {
  try {
    const raw = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8').replace(/^\uFEFF/, ''));
    const arr = Array.isArray(raw) ? raw : raw.accounts || [];
    return normalizeAccounts(arr);
  } catch {
    return null;
  }
}

function writeAccountsFile(list) {
  fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(list.map(({ name, session, phone, note }) =>
    ({ name, ...(phone ? { phone } : {}), ...(session ? { session } : {}), ...(note ? { note } : {}) })), null, 2) + '\n');
}

/** Akun yang dikenal: accounts.json, atau sesi tunggal lama sebagai "akun1". */
function accounts() {
  const list = readAccountsFile();
  if (list) return list;
  if (fs.existsSync(LEGACY_SESSION)) return [{ name: 'akun1', session: path.basename(LEGACY_SESSION) }];
  return [];
}

function hasSession(acc) {
  const p = sessionPath(acc);
  try { return fs.statSync(p).size > 0; } catch { return false; }
}

function pickAccounts(names) {
  const all = accounts();
  if (!all.length) {
    die(`belum ada akun. Tambahkan dulu:\n  node get-initdata.js add akun1\n  node get-initdata.js login akun1`);
  }
  if (!names.length) return all;
  const picked = [];
  for (const n of names) {
    const hit = all.find((a) => a.name === n);
    if (!hit) die(`akun "${n}" tidak ada di ${path.basename(ACCOUNTS_FILE)}. Yang ada: ${all.map((a) => a.name).join(', ')}`);
    picked.push(hit);
  }
  return picked;
}

/* ─────────────────── InputPeer → InputUser (wajib) ─────────────────── */
/**
 * messages.requestWebView / requestAppWebView punya dua field berbeda tipe:
 *   peer : InputPeer   (boleh InputPeerUser)
 *   bot  : InputUser   (HARUS InputUser)
 * getInputEntity() mengembalikan InputPeerUser, dan Telegram menolak objek itu
 * di field bot dengan 400 BOT_INVALID.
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

/* ─────────────────── urutan strategi membuka Mini App ─────────────────── */
/**
 * messages.requestWebView     → menu button / url biasa
 * messages.requestAppWebView  → Mini App bernama (t.me/<bot>/<nama>)
 * Jalur yang salah membalas 400 BOT_INVALID / BOT_MENU_DISABLED.
 */
function buildAttempts(ctx) {
  const { Api, peer, bot, url, app, explicitApp, startParam } = ctx;
  const extra = startParam ? { startParam } : {};
  const view = (o) => () => new Api.messages.RequestWebView({ peer, bot, platform: 'android', ...extra, ...o });
  const appView = () =>
    new Api.messages.RequestAppWebView({
      peer,
      app: new Api.InputBotAppShortName({ botId: bot, shortName: app }),
      platform: 'android',
      ...extra,
    });

  const list = [];
  if (url) list.push(['requestWebView(url)', view({ url })]);
  if (app && explicitApp) list.push([`requestAppWebView(${app})`, appView]);
  if (!url) list.push(['requestWebView(menu)', view({ fromBotMenu: true })]);
  if (app && !explicitApp) list.push([`requestAppWebView(${app})`, appView]);
  return list;
}

/* ───────────────────────────── parser initData ───────────────────────────── */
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
    hash: f.hash || '',
    versi: parsed.version || '-',
    platform: parsed.platform || '-',
  };
}

/* ───────────────────────────── koneksi ───────────────────────────── */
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

function readSession(file) {
  try { return fs.readFileSync(file, 'utf8').trim(); } catch { return ''; }
}
function saveSession(client, file) {
  const s = client.session.save();
  fs.writeFileSync(file, s, { mode: 0o600 });
  try { fs.chmodSync(file, 0o600); } catch {}
  return s;
}

function telegramLib() {
  try {
    const { TelegramClient, Api, sessions: { StringSession } } = require('telegram');
    return { TelegramClient, Api, StringSession };
  } catch {
    return die('paket "telegram" belum terpasang. Jalankan: npm install');
  }
}

/** Buka sesi akun. Kalau belum ada sesi, login pakai nomor + OTP (kecuali allowLogin=false). */
async function connectAccount(acc, { allowLogin = true } = {}) {
  const { TelegramClient, Api, StringSession } = telegramLib();
  const file = sessionPath(acc);
  if (!allowLogin && readSession(file).length < 60) {
    throw new Error(`belum login — jalankan: node get-initdata.js login ${acc.name}`);
  }
  const client = new TelegramClient(new StringSession(readSession(file)), API_ID, API_HASH, {
    connectionRetries: 3,
    retryDelay: 500,
    autoReconnect: false,
    deviceModel: `getinitdata-${slug(acc.name)}`,
    systemVersion: 'Windows',
    appVersion: String(VERSION),
    langCode: 'en',
  });
  client.setLogLevel?.('error');

  let lastAuthErr = '';
  // prioritas: --phone → phone di accounts.json → TG_PHONE di .env
  const phone = arg('--phone') || acc.phone || ENV.TG_PHONE || '';
  const code = arg('--code') || '';
  const pass = arg('--password') || '';

  try {
    await withTimeout(
      client.start({
        phoneNumber: async () => phone || (await ask(`[${acc.name}] Nomor Telegram (mis. +62812xxxx): `)),
        phoneCode: async (viaApp) =>
          code || (await ask(`[${acc.name}] ${viaApp === false ? 'Kode OTP (SMS)' : 'Kode OTP (aplikasi Telegram)'}: `)),
        password: async (hint) =>
          pass || (await ask(`[${acc.name}] Password 2FA${hint ? ` (petunjuk: ${hint})` : ''}: `, { hidden: true })),
        forceSMS: has('--force-sms'),
        onError: (e) => {
          const msg = e.message || String(e);
          if (/API_ID_INVALID|API_ID_PUBLISHED_FLOOD|API_HASH_INVALID|PHONE_NUMBER_INVALID|PHONE_NUMBER_BANNED/.test(msg)) {
            fail(msg);
            fail('api_id / api_hash / nomor salah — perbaiki di my.telegram.org, lalu ulangi.');
            process.exit(1);
          }
          if (msg !== lastAuthErr) fail(msg);
          lastAuthErr = msg;
          return false;
        },
      }),
      `login ${acc.name}`,
    );
  } catch (e) {
    await client.disconnect().catch(() => {});
    throw e;
  }

  saveSession(client, file);
  const me = await client.getMe();
  return { client, Api, me, file };
}

/* ───────────────────────────── initData per akun ───────────────────────────── */
async function initForAccount(acc) {
  dbg(`${acc.name}: sesi ${path.basename(sessionPath(acc))} (${readSession(sessionPath(acc)).length} char)`);
  const { client, Api, me, file } = await connectAccount(acc, { allowLogin: false });
  dbg(`${acc.name}: login ${me.username ? '@' + me.username : me.id} · bot target @${BOT} · app ${APP || '(menu button)'}`);
  const who = me.username ? '@' + me.username : [me.firstName, me.lastName].filter(Boolean).join(' ') || String(me.id);

  const wantPhone = arg('--phone') || ENV.TG_PHONE || '';
  if (digits(wantPhone) && me.phone && !samePhone(wantPhone, me.phone) && !has('--force')) {
    await client.disconnect().catch(() => {});
    throw new Error(`sesi ${path.basename(file)} milik ${who} (+${digits(me.phone)}), bukan +${digits(wantPhone)}`);
  }

  let peer;
  let botUser;
  try {
    peer = await client.getInputEntity(BOT);
    botUser = asInputUser(Api, peer);
  } catch (e) {
    await client.disconnect().catch(() => {});
    throw new Error(`@${BOT} tidak bisa dipakai: ${e.message}`);
  }

  const attempts = buildAttempts({
    Api, peer, bot: botUser, url: WEBAPP_URL, app: APP, explicitApp: !!APP_FLAG, startParam: START_PARAM,
  });
  const errors = [];
  let res = null;
  let method = '';
  for (const [label, make] of attempts) {
    try {
      dbg(`${acc.name}: coba ${label} …`);
      res = await withTimeout(client.invoke(make()), label);
      method = label;
      dbg(`${acc.name}: ${label} berhasil`);
      break;
    } catch (e) {
      errors.push(`${label}: ${e.message}`);
      dbg(`${acc.name}: ${label} gagal — ${e.message}`);
    }
  }
  await client.disconnect().catch(() => {});

  if (!res) {
    const code = (errors.join(' ').match(/\b(BOT_INVALID|BOT_WEBVIEW_DISABLED|BOT_MENU_DISABLED|URL_INVALID|PEER_ID_INVALID)\b/) || [])[1];
    const extra = {
      BOT_INVALID: `coba: --app <nama-dari-link t.me/${BOT}/<nama>`,
      BOT_WEBVIEW_DISABLED: `coba: --url <url-webapp>`,
      BOT_MENU_DISABLED: `coba: --url <url-webapp>`,
      PEER_ID_INVALID: `akun ini belum pernah membuka chat @${BOT} — kirim /start dulu`,
    }[code];
    throw new Error(errors.join('\n         ') + (extra ? `\n         ${extra}` : ''));
  }

  const parsed = parseWebViewUrl(res.url);
  const d = describe(parsed);
  return {
    akun: acc.name,
    telegram: who,
    phone: me.phone ? '+' + digits(me.phone) : '-',
    telegramId: d.telegramId,
    authDate: d.authDate,
    umurMenit: d.umurMenit,
    metode: method,
    queryId: d.queryId,
    hash: d.hash,
    initData: parsed.initData,
    sesi: path.basename(file),
  };
}

/* ───────────────────────────── perintah ───────────────────────────── */
const short = (s, n = 20) => (vlen(s) <= n ? s : strip(s).slice(0, n) + '…');
const umur = (m) => (m == null ? '-' : m < 1 ? 'baru' : `${m} mnt`);

async function cmdAdd() {
  const names = positional();
  if (!names.length) die('sebut nama akun: node get-initdata.js add akun2');
  const list = accounts().slice();
  const phone = arg('--phone') || '';
  for (const n of names) {
    if (list.some((a) => a.name === n)) { warn(`${n} sudah ada`); continue; }
    list.push({ name: n, phone: phone ? '+' + digits(phone) : '', session: '', note: '' });
    ok(`${n} ditambahkan${phone ? ' · +' + digits(phone) : ''}`);
  }
  writeAccountsFile(list);
  ok(`tersimpan di ${path.basename(ACCOUNTS_FILE)} — login: node get-initdata.js login ${names[names.length - 1]}`);
}

async function cmdLogin() {
  needCredentials();
  const picked = pickAccounts(positional());
  const out = [];
  for (const acc of picked) {
    const sudah = hasSession(acc);
    dbg(`${acc.name}: membuka ${path.basename(sessionPath(acc))} (${readSession(sessionPath(acc)).length} char)`);
    try {
      const { client, me, file } = await connectAccount(acc);
      const who = me.username ? '@' + me.username : [me.firstName, me.lastName].filter(Boolean).join(' ') || me.id;
      const row = {
        akun: acc.name,
        telegram: who,
        phone: me.phone ? '+' + digits(me.phone) : '-',
        sesi: path.basename(file),
        status: sudah ? 'sesi lama dipakai' : 'login baru',
      };
      out.push(row);
      if (!has('--json')) {
        ok(`${acc.name}: ${row.status} · ${who}${me.phone ? ' · +' + digits(me.phone) : ''} · ${row.sesi}`);
      }
      await client.disconnect().catch(() => {});
    } catch (e) {
      out.push({ akun: acc.name, status: 'gagal', error: e.message });
      if (!has('--json')) fail(`${acc.name}: ${e.message}`);
    }
  }

  if (has('--json')) return console.log(JSON.stringify(out, null, 2));
  if (picked.length) {
    console.log(dim(`\n  login hanya menyiapkan sesi. Ambil initData-nya dengan:`));
    console.log(`  ${bold(`node get-initdata.js init${picked.length === 1 ? ' ' + picked[0].name : ''}`)}`);
  }
}

async function cmdInit() {
  needCredentials();
  const picked = pickAccounts(positional());
  const rows = [];
  const errs = [];

  for (const acc of picked) {
    if (!hasSession(acc)) {
      errs.push(`${acc.name}: belum login — node get-initdata.js login ${acc.name}`);
      continue;
    }
    if (DEBUG || ON) console.error(dim(`  › ${acc.name}: mengambil initData…`));
    try {
      rows.push(await initForAccount(acc));
      dbg(`${acc.name}: initData ${rows[rows.length - 1].initData.length} char`);
    } catch (e) {
      const m = e.message || '';
      const hint = /AUTH_KEY_UNREGISTERED|SESSION_REVOKED|AUTH_KEY_INVALID|USER_DEACTIVATED/.test(m)
        ? ` — sesi tidak berlaku lagi, login ulang: node get-initdata.js login ${acc.name}`
        : '';
      errs.push(`${acc.name}: ${m}${hint}`);
    }
  }

  if (has('--json')) {
    console.log(JSON.stringify({ accounts: rows, errors: errs }, null, 2));
    return;
  }
  if (!ON) {
    for (const r of rows) console.log(`${r.akun}\t${r.initData}`);
    for (const e of errs) console.error(e);
    if (!rows.length) process.exit(1);
    return;
  }
  if (!rows.length) {
    fail('tidak ada initData yang berhasil diambil');
    for (const e of errs) console.log('  · ' + e);
    process.exit(1);
  }

  const full = has('--full');
  const head = ['#', 'AKUN', 'TELEGRAM', 'AUTH_DATE', 'UMUR', 'METODE', 'INITDATA'];
  const body = rows.map((r, i) => [
    String(i + 1),
    r.akun,
    r.telegram,
    r.authDate,
    umur(r.umurMenit),
    short(r.metode, 24),
    full ? r.initData : `${strip(r.initData).slice(0, 22)}…${strip(r.initData).slice(-6)}`,
  ]);
  console.log('');
  table(head, body, ['r']);
  console.log('');

  if (!full) {
    console.log(dim('  initData lengkap:'));
    for (const r of rows) {
      console.log(`  ${bold(pad(r.akun, 10))} ${r.initData}`);
    }
    console.log('');
  }
  if (rows.some((r) => (r.umurMenit ?? 0) > 60)) {
    warn('ada initData berumur > 60 menit — sebagian server menolak. Jalankan ulang tepat sebelum dipakai.');
  }
  for (const e of errs) fail(e);
}

async function cmdList() {
  const list = accounts();
  if (!list.length) die('belum ada akun. Mulai: node get-initdata.js add akun1');
  const rows = list.map((a, i) => {
    const p = sessionPath(a);
    let size = '-', mtime = '-';
    try {
      const st = fs.statSync(p);
      size = `${(st.size / 1024).toFixed(1)} KB`;
      mtime = st.mtime.toISOString().replace('T', ' ').slice(0, 16);
    } catch { /* belum ada sesi */ }
    return [String(i + 1), a.name, a.phone || '-', path.basename(p), hasSession(a) ? 'login' : 'belum login', size, mtime];
  });
  if (has('--json')) return console.log(JSON.stringify(rows, null, 2));
  console.log('');
  table(['#', 'AKUN', 'NOMOR', 'FILE SESI', 'STATUS', 'UKURAN', 'DIUBAH'], rows, ['r']);
  console.log('');
}

async function cmdMe() {
  needCredentials();
  const picked = pickAccounts(positional());
  const rows = [];
  for (const acc of picked) {
    if (!hasSession(acc)) { rows.push([acc.name, '-', '-', 'belum login']); continue; }
    try {
      const { client, me } = await connectAccount(acc);
      const who = me.username ? '@' + me.username : [me.firstName, me.lastName].filter(Boolean).join(' ') || me.id;
      rows.push([acc.name, who, me.phone ? '+' + digits(me.phone) : '-', String(me.id)]);
      await client.disconnect().catch(() => {});
    } catch (e) {
      rows.push([acc.name, '-', '-', `error: ${e.message}`]);
    }
  }
  if (has('--json')) return console.log(JSON.stringify(rows, null, 2));
  console.log('');
  table(['AKUN', 'TELEGRAM', 'NOMOR', 'ID'], rows);
  console.log('');
}

async function cmdLogout() {
  needCredentials();
  const names = positional();
  if (!names.length) die('sebut akun yang mau di-logout: node get-initdata.js logout akun2  (atau --all)');
  const picked = has('--all') ? accounts() : pickAccounts(names);
  for (const acc of picked) {
    const p = sessionPath(acc);
    if (!hasSession(acc)) { warn(`${acc.name}: belum ada sesi`); continue; }
    try {
      const { client, Api } = await connectAccount(acc);
      try { await client.invoke(new Api.auth.LogOut()); ok(`${acc.name}: sesi dicabut`); } catch (e) { warn(`${acc.name}: ${e.message}`); }
      await client.disconnect().catch(() => {});
    } catch (e) {
      warn(`${acc.name}: ${e.message}`);
    }
    try { fs.rmSync(p); ok(`${acc.name}: ${path.basename(p)} dihapus`); } catch {}
  }
}

/* ───────────────────────────── self-test ───────────────────────────── */
function selfTest() {
  const checks = [];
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
  checks.push(['initData ter-parse', parsed.initData.startsWith('query_id=')]);
  checks.push(['user terbaca', d.akun === '@vdkfrost']);
  checks.push(['telegram id', String(d.telegramId) === '279058397']);
  checks.push(['platform', d.platform === 'android']);
  checks.push(['hash utuh (bukan dipotong)', d.hash.startsWith('8f2c1f0d') && d.hash.length === 64]);
  checks.push(['auth_date ISO', /^\d{4}-\d{2}-\d{2} /.test(d.authDate)]);
  for (const bad of ['https://x/#foo=1', 'https://x/']) {
    let threw = false;
    try { parseWebViewUrl(bad); } catch { threw = true; }
    checks.push([`tolak URL tanpa tgWebAppData (${bad})`, threw]);
  }

  checks.push(['nomor +62 812-3456-7890 == 6281234567890', samePhone('+62 812-3456-7890', '6281234567890')]);
  checks.push(['nomor beda terdeteksi', !samePhone('+628111', '+628222')]);
  checks.push(['nomor kosong tidak dianggap sama', !samePhone('', '628123456789')]);
  checks.push(['slug aman untuk nama file', slug('akun 1/b') === 'akun_1_b']);

  // accounts.json: string maupun objek, nomor dinormalkan
  const norm = normalizeAccounts(['akunA', { name: 'akunB', phone: '+62 812-3456-7890', session: 'x.txt' }, { phone: '+62811' }]);
  checks.push(['akun string diterima', norm[0].name === 'akunA' && norm[0].phone === '']);
  checks.push(['nomor akun dinormalkan', norm[1].phone === '+6281234567890']);
  checks.push(['field session dipertahankan', norm[1].session === 'x.txt']);
  checks.push(['akun tanpa nama diberi nomor', norm[2].name === 'akun3']);

  // nilai contoh dari pesan bantuan harus ditolak
  checks.push(['contoh api_id terdeteksi', looksSample(1234567, 'abcdef0123456789abcdef0123456789')]);
  checks.push(['api_hash contoh terdeteksi', looksSample(9999999, 'abcdef0123456789abcdef0123456789')]);
  checks.push(['nilai asli lolos', !looksSample(28543210, 'b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6')]);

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

    const bot = new Api.InputUser({ userId: 42, accessHash: 99n });
    const base = { Api, peer, bot, startParam: '' };
    const list = buildAttempts({ ...base, url: '', app: 'Epsilon', explicitApp: false });
    checks.push(['default: menu dulu, lalu app',
      list[0][0] === 'requestWebView(menu)' && list[1][0] === 'requestAppWebView(Epsilon)']);
    checks.push(['--app eksplisit: app lebih dulu',
      buildAttempts({ ...base, url: '', app: 'Epsilon', explicitApp: true })[0][0] === 'requestAppWebView(Epsilon)']);
    checks.push(['--url: tanpa menu',
      buildAttempts({ ...base, url: 'https://x/', app: '', explicitApp: false }).length === 1]);
    for (const c of [
      { url: '', app: 'Epsilon', explicitApp: false },
      { url: '', app: 'Epsilon', explicitApp: true },
      { url: 'https://x/', app: 'Epsilon', explicitApp: true },
    ]) {
      checks.push([`tiap strategi berupa fungsi (${c.url ? 'url' : 'menu'}${c.explicitApp ? '/app' : ''})`,
        buildAttempts({ ...base, ...c }).every(([, mk]) => typeof mk === 'function')]);
    }
    // setiap thunk harus menghasilkan request yang bisa diserialisasi
    const built = buildAttempts({ ...base, url: '', app: 'Epsilon', explicitApp: false }).map(([label, mk]) => {
      try { return [label, mk().getBytes().length > 0]; } catch { return [label, false]; }
    });
    for (const [label, good] of built) checks.push([`request valid: ${label}`, good]);
  } catch (e) {
    checks.push([`pemeriksaan Telegram API (${e.message})`, false]);
  }

  // tabel: lebar kolom harus mengikuti isi
  try {
    const rows = [['1', 'akun1', '@a', '2026-01-01 00:00:00', '2 mnt', 'x', 'y']];
    const widths = ['#', 'AKUN', 'TELEGRAM', 'AUTH_DATE', 'UMUR', 'METODE', 'INITDATA']
      .map((h, i) => Math.max(vlen(h), ...rows.map((r) => vlen(r[i]))));
    checks.push(['tabel: lebar kolom >= header', widths.every((w, i) => w >= vlen(['#', 'AKUN', 'TELEGRAM', 'AUTH_DATE', 'UMUR', 'METODE', 'INITDATA'][i]))]);
    checks.push(['potong teks panjang', short('abcdefghijklmnopqrstuvwxyz', 10) === 'abcdefghij…']);
    checks.push(['potong teks pendek tidak berubah', short('abc', 10) === 'abc']);
  } catch (e) {
    checks.push([`tabel (${e.message})`, false]);
  }

  let bad = 0;
  for (const [name, pass] of checks) {
    if (!pass) bad += 1;
    console.log(`${pass ? green('✔') : red('✖')} ${name}`);
  }
  console.log('');
  bad ? die(`${bad} pemeriksaan gagal`) : ok('semua pemeriksaan lulus');
}

/* ───────────────────────────── main ───────────────────────────── */
async function main() {
  if (cmd === 'add') return cmdAdd();
  if (cmd === 'login') return cmdLogin();
  if (cmd === 'init') return cmdInit();
  if (cmd === 'list' || cmd === 'ls') return cmdList();
  if (cmd === 'me') return cmdMe();
  if (cmd === 'logout') return cmdLogout();
  if (cmd === 'self-test') return selfTest();

  console.log(`get-initdata.js — initData Mini App Telegram, banyak akun (v${VERSION})

  node get-initdata.js add akun2              daftarkan akun baru
  node get-initdata.js add akun2 --phone +62…  sekalian simpan nomornya
  node get-initdata.js login akun2            siapkan sesi akun itu (nomor + OTP, sekali)
  node get-initdata.js init                   ambil initData SEMUA akun (tabel)
  node get-initdata.js init akun2             initData satu akun
  node get-initdata.js init --full            tabel dengan initData utuh
  node get-initdata.js init --json            keluaran JSON
  node get-initdata.js list                   daftar akun + status sesi
  node get-initdata.js me                     akun Telegram di balik tiap sesi
  node get-initdata.js logout akun2           cabut sesi + hapus file sesi
  node get-initdata.js self-test              uji parser & strategi, tanpa jaringan

Opsi:
  --bot <username>     bot pemilik Mini App (default Epsiloncrypto_bot)
  --app <nama>         nama Mini App dari link t.me/<bot>/<nama>
  --url <webapp-url>   URL Mini App kalau bot tidak punya menu button
  --start-param <data> parameter ?startapp= pada link
  --phone <+62...>     nomor untuk login (default: tanya)
  --code <xxxxx>       kode OTP (default: tanya)
  --password <...>     password 2FA (default: tanya, tersembunyi)
  --force-sms          minta kode lewat SMS
  --force              lanjut walau nomor beda dengan sesi
  --debug              tampilkan tiap langkah + error asli Telegram
  --quiet, -q          tanpa banner (keluaran TSV: akun<TAB>initData)
  --full               tabel memuat initData apa adanya
  --json               keluaran JSON
  --accounts <file>    file daftar akun (default accounts.json)
  --timeout <ms>       batas tunggu login/request (default 120000)

Alur:
  add akun1 → login akun1 → add akun2 → login akun2 → init

Sesi disimpan per akun (tg-session-<nama>.txt, mode 600) sehingga tidak perlu
OTP lagi. initData TIDAK ditulis ke .env — hanya ditampilkan.

.env: TG_API_ID, TG_API_HASH, TG_BOT, TG_APP (opsional)`);
}

banner();
main().catch((e) => {
  fail(e.message || String(e));
  if (process.env.DEBUG) console.error(e);
  process.exit(1);
});
