# get-initdata.js — ambil initData Mini App Telegram (tanpa pihak ketiga)

Login sebagai akun Telegram sendiri (nomor + OTP), lalu script meminta webview ke bot dan
membaca `tgWebAppData` dari URL yang dikembalikan. Hasilnya satu string `initData` yang siap
dipakai untuk login ke backend Mini App mana pun. Tidak ada server perantara — semua jalan lokal.

```
┌──────────────────────────────────────────────┐
│  T E L E G R A M   initData helper           │
│  project  Mini App · login MTProto           │
│  author   19Seniman                          │
│  build    v1.1.0                             │
└──────────────────────────────────────────────┘
```

## 1. Ambil `api_id` & `api_hash`

```bash
# buka di browser, login nomor Telegram
https://my.telegram.org  →  API development tools  →  Create new application
```

Simpan dua nilai itu: `api_id` (angka) dan `api_hash` (32 karakter hex).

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

## 4. Ambil initData

```bash
node get-initdata.js init --env
```

Alurnya: nomor Telegram → kode OTP yang masuk di aplikasi Telegram → password 2FA (kalau aktif)
→ script memanggil `messages.requestWebView`, mengambil `tgWebAppData`, lalu menulis
`INIT_DATA=` ke `.env`. Sesi disimpan di `tg-session.txt` (mode 600), jadi pemanggilan
berikutnya tidak minta OTP lagi.

## Perintah

```bash
node get-initdata.js init                 # cetak initData + ringkasan akun
node get-initdata.js init --env           # sekalian tulis INIT_DATA= ke .env
node get-initdata.js init --json          # keluaran JSON
node get-initdata.js init --out id.txt    # simpan ke file
node get-initdata.js init --quiet > id.txt  # mode pipe: hanya baris initData
node get-initdata.js me                   # cek sesi tersimpan
node get-initdata.js logout               # cabut sesi + hapus file sesi
node get-initdata.js self-test            # uji parser & penulisan .env, tanpa jaringan
```

| Opsi | Arti |
|---|---|
| `--bot <username>` | bot pemilik Mini App (tanpa `@`) |
| `--url <webapp-url>` | URL Mini App kalau bot tidak punya menu button |
| `--app <nama>` | nama Mini App dari link `t.me/<bot>/<nama>` (mis. `Epsilon`) |
| `--start-param <data>` | nilai `?startapp=` pada link Mini App |
| `--phone <+62…>` | nomor Telegram (default: ditanya) |
| `--code <xxxxx>` | kode OTP (default: ditanya) |
| `--password <…>` | password 2FA (default: ditanya, tersembunyi) |
| `--force-sms` | minta kode lewat SMS |
| `--timeout <ms>` | batas tunggu login/request (default 120000) |
| `--session <file>` | file sesi (default `tg-session.txt`) |
| `--quiet`, `-q` | tanpa banner |

## Beberapa akun Telegram

Sesi login disimpan di file (`tg-session.txt`), dan **sesi tersimpan selalu dipakai lebih dulu**.
Mengganti `TG_API_ID` / `TG_API_HASH` tidak mengganti akun — keduanya identitas *aplikasi*,
bukan akun. Jadi kalau akun kedua masih menghasilkan initData akun pertama, itu karena sesinya
masih sesi akun pertama.

Pakai sesi terpisah per akun:

```bash
node get-initdata.js init --account akun2 --env    # sesi: tg-session-akun2.txt
node get-initdata.js init --account akun3 --env    # sesi: tg-session-akun3.txt
```

Perintah lain juga menerima `--account`, jadi tiap akun bisa dicek/di-logout sendiri:

```bash
node get-initdata.js me --account akun2
node get-initdata.js logout --account akun2
```

Kalau `--phone` tidak cocok dengan akun pada sesi tersimpan, script berhenti dengan pesan jelas
(tidak diam-diam memakai akun lama). Paksa dengan `--force` kalau memang itu yang diinginkan.

## Bot lain

Script ini tidak terikat satu proyek. Ganti bot dengan `--bot <username>` atau `TG_BOT` di `.env`.
Syaratnya: bot punya Mini App aktif, dan akunmu sudah pernah membuka app-nya.

```bash
node get-initdata.js init --bot namabotlain --env
node get-initdata.js init --bot x --url https://app.contoh.com/
node get-initdata.js init --bot x --start-param kode123
```

Hasil `initData` bersifat **per-bot**: ditandatangani HMAC dengan token bot itu sendiri, jadi
tidak bisa dipakai di backend bot lain.

## Keamanan

- `tg-session.txt` setara login penuh akun Telegram. Jangan dibagikan; pakai `logout` kalau selesai.
- `initData` juga kredensial: siapa pun yang memegangnya bisa login ke akun Mini App itu selama
  masa berlakunya. Ambil tepat sebelum dipakai, jangan disimpan berhari-hari.
- `api_id`/`api_hash` milikmu sendiri — jangan pakai milik orang lain.
- Script hanya membaca initData. Tidak ada transfer, tidak ada perubahan data di sisi Telegram.

## Riwayat

| Versi | Isi |
|---|---|
| 1.0.0 | rilis awal — login MTProto, `RequestWebView`, parser initData, tulis `.env` |
| 1.0.1 | perbaiki `400 BOT_INVALID`: field `bot` harus `InputUser`, `getInputEntity()` mengembalikan `InputPeerUser`. Tambah pesan error yang menuntun + uji otomatis. |

## Lisensi

MIT
