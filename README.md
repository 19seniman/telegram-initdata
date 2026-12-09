# get-initdata.js — initData Mini App Telegram, multi-akun

Login sebagai akun Telegram sendiri (nomor + OTP, cukup sekali per akun), lalu script meminta
webview ke bot dan membaca `tgWebAppData` dari URL yang dikembalikan. Hasilnya ditampilkan dalam
tabel — satu baris per akun. Tidak ada server perantara, dan initData **tidak** ditulis ke `.env`.

```
┌──────────────────────────────────────────────┐
│  T E L E G R A M   initData · multi-akun     │
│  project  Mini App · login MTProto           │
│  author   19Seniman                          │
│  build    v2.1.3                             │
└──────────────────────────────────────────────┘
```

## 1. Ambil `api_id` & `api_hash`

```bash
https://my.telegram.org  →  login nomor  →  API development tools  →  Create new application
```

Setelah dibuat, halaman itu menampilkan **App api_id** (deretan angka) dan **App api_hash**
(32 karakter hex). Salin keduanya apa adanya — jangan pakai angka contoh seperti `1234567`
(script akan menolaknya dengan pesan khusus, dan Telegram membalas `API_ID_INVALID`).

## 2. Clone & pasang

```bash
git clone https://github.com/19seniman/telegram-initdata.git
cd telegram-initdata
npm install
```

## 3. Isi `.env`

```bash
cp .env.example .env
notepad .env        # Windows  ·  nano .env di Linux/Mac
```

```ini
TG_API_ID=1234567
TG_API_HASH=0123456789abcdef0123456789abcdef
TG_BOT=Epsiloncrypto_bot
```

## 4. Daftarkan akun & login sekali per akun

```bash
node get-initdata.js add akun1
node get-initdata.js login akun1
```

Ulangi untuk akun kedua dan seterusnya:

```bash
node get-initdata.js add akun2
node get-initdata.js login akun2
```

Tiap login minta nomor + OTP sekali. Setelah itu sesi disimpan di `tg-session-<nama>.txt`
(mode 600), jadi pemanggilan berikutnya tidak minta OTP lagi.

Kalau nomornya mau disimpan supaya tidak diketik ulang, tambahkan `--phone` saat `add`:

```bash
node get-initdata.js add akun2 --phone +6281399991111
node get-initdata.js login akun2        # nomor terisi otomatis, tinggal OTP
```

**`TG_API_ID`/`TG_API_HASH` tidak per akun.** Keduanya identitas aplikasi dari my.telegram.org dan
dipakai semua akun — jadi `.env` tetap satu baris itu, tidak bertambah tiap akun. Yang membedakan
akun hanya `accounts.json` (nama + nomor) dan file sesinya.

## 5. Ambil initData semua akun

> `login` hanya menyiapkan sesi. InitData diambil oleh `init` — dua perintah berbeda.


```bash
node get-initdata.js init
```

```
┌───┬───────┬────────────┬──────────────────────┬────────┬───────────────────────────┬───────────────────────────────┐
│ # │ AKUN  │ TELEGRAM   │ AUTH_DATE            │ UMUR   │ METODE                    │ INITDATA                      │
├───┼───────┼────────────┼──────────────────────┼────────┼───────────────────────────┼───────────────────────────────┤
│ 1 │ akun1 │ @Camvero12 │ 2026-12-09 15:12:04Z │ 2 mnt  │ requestAppWebView(Epsilo… │ query_id=AAHdF6IQAAAAA…7b4c3e │
│ 2 │ akun2 │ @budi_s    │ 2026-12-09 15:20:11Z │ baru   │ requestAppWebView(Epsilo… │ query_id=AAHxYzabc&has…1b77cd │
└───┴───────┴────────────┴──────────────────────┴────────┴───────────────────────────┴───────────────────────────────┘

  initData lengkap:
  akun1      query_id=AAHdF6IQAAAAAN0XohDhrOrc&user=…&auth_date=…&hash=…
  akun2      query_id=AAHxYzabc…&user=…&auth_date=…&hash=…
```

## Perintah

```bash
node get-initdata.js add akun3          # daftarkan akun
node get-initdata.js login akun3        # login akun itu (nomor + OTP, sekali)
node get-initdata.js init               # tabel initData semua akun
node get-initdata.js init akun3         # satu akun saja
node get-initdata.js init --full        # tabel dengan initData utuh
node get-initdata.js init --json        # keluaran JSON
node get-initdata.js list               # daftar akun + status sesi
node get-initdata.js me                 # akun Telegram di balik tiap sesi
node get-initdata.js logout akun3       # cabut sesi + hapus file sesi
node get-initdata.js self-test          # uji parser & strategi, tanpa jaringan
```

| Opsi | Arti |
|---|---|
| `--bot <username>` | bot pemilik Mini App (default `Epsiloncrypto_bot`) |
| `--app <nama>` | nama Mini App dari link `t.me/<bot>/<nama>` (mis. `Epsilon`) |
| `--url <webapp-url>` | URL Mini App kalau bot tidak punya menu button |
| `--start-param <data>` | nilai `?startapp=` pada link |
| `--phone` `--code` `--password` | isi otomatis kalau tidak mau ditanya |
| `--force-sms` | minta kode lewat SMS |
| `--force` | lanjut walau nomor beda dengan sesi |
| `--json` / `--full` | keluaran JSON / tabel tanpa pemotongan |
| `--quiet`, `-q` | tanpa banner; keluaran TSV `akun<TAB>initData` |
| `--accounts <file>` | file daftar akun (default `accounts.json`) |
| `--timeout <ms>` | batas tunggu (default 120000) |
| `--debug` | tampilkan tiap langkah + error asli Telegram (ke stderr) |

Dengan `--quiet` (atau kalau output dipipe) hasilnya baris `akun<TAB>initData`, enak diproses
script lain:

```bash
node get-initdata.js init --quiet | while IFS=$'\t' read -r akun data; do echo "$akun → ${#data} char"; done
```

## Peran tiap file

| File | Isi | Untuk berapa akun |
|---|---|---|
| `.env` | `TG_API_ID`, `TG_API_HASH`, `TG_BOT` | **satu untuk semua** (identitas aplikasi) |
| `accounts.json` | daftar `name`, `phone` (opsional), `session` (opsional) | semua akun |
| `tg-session-<nama>.txt` | sesi login akun itu | satu per akun |

Nomor HP dan OTP tidak disimpan sebagai kredensial login — yang menyimpan akses adalah file sesi.

## Kenapa sesi penting

Sesi tersimpan **selalu dipakai lebih dulu**. Mengganti `TG_API_ID`/`TG_API_HASH` tidak mengganti
akun — keduanya identitas *aplikasi*, bukan akun. Karena itu tiap akun punya file sesi sendiri.
Kalau `--phone` tidak cocok dengan akun pada sesi, script berhenti dengan pesan jelas (bukan
diam-diam memakai akun lama); paksa dengan `--force`.

## Bot lain

Script ini tidak terikat satu proyek. Ganti bot dengan `--bot <username>` atau `TG_BOT` di `.env`.
Syaratnya: bot punya Mini App aktif, dan akunmu sudah pernah membuka app-nya.

```bash
node get-initdata.js init --bot namabotlain
node get-initdata.js init --bot x --app NamaApp
node get-initdata.js init --bot x --url https://app.contoh.com/
```

Mini App **bernama** (`t.me/<bot>/<nama>`) dibuka lewat `messages.requestAppWebView`; yang punya
menu button lewat `messages.requestWebView`. Script mencoba keduanya otomatis dan melaporkan jalur
mana yang berhasil pada kolom `METODE`.

## Keamanan

- `tg-session-*.txt` setara login penuh akun Telegram. Jangan dibagikan; `logout` kalau selesai.
- `initData` juga kredensial: siapa pun yang memegangnya bisa login ke akun Mini App itu selama
  masa berlakunya. Ambil tepat sebelum dipakai.
- `api_id`/`api_hash` milikmu sendiri — jangan pakai milik orang lain.
- `accounts.json`, `.env`, dan semua `tg-session*.txt` sudah masuk `.gitignore`.

## Riwayat

| Versi | Isi |
|---|---|
| 2.1.3 | `login` menerima `--json` & `--debug`, dan mengingatkan bahwa login hanya menyiapkan sesi (initData diambil lewat `init`) |
| 2.1.2 | mode `--debug` (jejak sesi, bot, tiap strategi) + baris progres per akun |
| 2.1.1 | tolak `TG_API_ID`/`TG_API_HASH` bernilai contoh + validasi panjang hash; `init` tidak lagi memicu login interaktif (sesi kosong → suruh `login` dulu) |
| 2.1.0 | nomor per akun di `accounts.json` (`add --phone`), kolom NOMOR di `list`, prioritas `--phone` → akun → `TG_PHONE` |
| 2.0.0 | multi-akun: `add`/`login`/`init`/`list`/`me`/`logout`, tabel per akun, initData tidak lagi ditulis ke `.env`, sesi per akun |
| 1.1.0 | sesi per akun (`--account`), tolak `--phone` yang tidak cocok dengan sesi |
| 1.0.3 | perbaiki `make is not a function` di jalur `requestAppWebView` |
| 1.0.2 | dukung Mini App bernama via `requestAppWebView` + fallback otomatis |
| 1.0.1 | perbaiki `400 BOT_INVALID` (`bot` harus `InputUser`) |
| 1.0.0 | rilis awal |

## Lisensi

MIT
