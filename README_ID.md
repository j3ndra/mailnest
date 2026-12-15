<p align="center"><img src="brand/logo-horizontal.png" alt="Mailnest" width="420"></p>

<p align="center">
  <a href="README.md">English</a> · <b>Bahasa Indonesia</b>
</p>

<p align="center">
  Inbox testing email self-hosted — alternatif Mailtrap. Tangkap semua email dari aplikasi kamu (lewat SMTP <i>atau</i> HTTP) dan lihat di UI modern yang realtime. Dibuat agar ringan di VPS NAT dengan <a href="https://dokploy.com">Dokploy</a>.
</p>

![Preview](docs/screenshots/preview.png)

## Fitur
- **Multi-inbox** — tiap inbox punya kredensial SMTP dan API token sendiri, seperti Mailtrap
- **Realtime** (SSE) dengan notifikasi toast dan badge unread
- **Preview HTML responsif** (desktop / tablet / mobile), sandboxed, dengan opsi **blokir gambar remote** (tracking pixel)
- Tab Text, Raw (download `.eml`), Headers + SMTP envelope, dan Attachments; gambar inline `cid:` tampil otomatis
- Tab **Check** — analisis HTML: alt text hilang, link kosong/relatif/`http://`, tidak ada versi teks, ukuran di atas batas clipping Gmail (~102 KB)
- Snippet integrasi siap salin: Nodemailer, Laravel, Django, Python, cURL
- **HTTP ingest API** — kirim email lewat HTTPS saat port SMTP tidak bisa dibuka (cocok untuk VPS NAT)
- Dark / light mode, shortcut keyboard (`j`/`k`, `d`, `/`), nyaman di mobile
- Retensi otomatis, satu file SQLite, ringan (jalan di Bun, hanya 3 dependency)

| Tab Check | Dark mode | Mobile |
|---|---|---|
| ![](docs/screenshots/check.png) | ![](docs/screenshots/dark.png) | <img src="docs/screenshots/mobile.png" width="180"> |

## Mulai cepat (lokal)
Butuh [Bun](https://bun.sh) ≥ 1.2 (memakai `bun:sqlite` bawaan, tanpa native build).
```bash
bun install
ADMIN_PASSWORD=dev bun run start          # UI di :3000, SMTP di :2525
bun run seed                          # opsional: kirim email contoh (set env SMTP_USER / SMTP_PASS)
```
Buka <http://localhost:3000>, login dengan `ADMIN_PASSWORD`, lalu klik **Integration** pada sebuah inbox untuk melihat kredensial SMTP-nya.

## Deploy di Dokploy (VPS NAT)
Ada dua cara; cara kedua (pull image jadi) disarankan karena VPS tidak perlu build apa pun.

**A. Build di VPS** — Create Service → *Compose* → arahkan ke repo ini → `docker-compose.yml`.

**B. Pull image jadi dari GHCR** — pakai `docker-compose.image.yml` dan set `MAILNEST_IMAGE=ghcr.io/<owner>/<repo>:latest` (huruf kecil). Lihat [CI/CD](#cicd-build-image-dan-auto-redeploy).

Lalu:
1. Di tab **Environment** isi (lihat `.env.example`):
   ```
   ADMIN_PASSWORD=password-kuat
   SMTP_PUBLIC_PORT=20123        # port yang di-forward provider NAT ke VPS kamu
   PUBLIC_SMTP_HOST=host-atau-ip-nat-kamu
   ```
2. Di tab **Domains** tambahkan host `mail.domainkamu.com`, **Service Name** `mailnest`, **Port** `3000`, HTTPS aktif.
3. Deploy, lalu login di `https://mail.domainkamu.com`.

### Catatan VPS NAT
| Situasi | Solusi |
|---|---|
| Hanya 80/443 yang bisa diakses dari luar | Web UI lewat Traefik sudah cukup. Untuk kirim email dari luar, pakai **HTTP ingest** (`POST /api/inboxes/:id/ingest`; snippet ada di *Integration → HTTP*). |
| Provider memberi range port (mis. 20100–20120) | Set `SMTP_PUBLIC_PORT` ke salah satunya. Compose memetakan `host:<port>` → container `2525`. |
| Aplikasi lain ada di Dokploy yang sama | Tidak perlu port publik: pakai host `mailnest`, port `2525` lewat `dokploy-network`. |
| Domain memakai proxy Cloudflare | Aman untuk web UI (SSE didukung). **SMTP tidak bisa lewat proxy Cloudflare** — isi `PUBLIC_SMTP_HOST` dengan IP/host langsung. |

**Keamanan:** SMTP default **wajib login** (`SMTP_REQUIRE_AUTH=true`) dan Mailnest **tidak pernah meneruskan** email ke luar, jadi bukan open relay. Tetap pakai password admin yang kuat; cookie sesi `HttpOnly` dan `Secure` saat lewat HTTPS.

## CI/CD: build image dan auto-redeploy
`.github/workflows/docker.yml` berjalan di setiap push ke `main`:

1. **test** — menjalankan server dan smoke test end-to-end (SMTP dengan kredensial, kredensial salah ditolak, HTTP ingest, parsing attachment, API wajib auth).
2. **docker** — build image multi-arch (`amd64` + `arm64`) dan push ke **GitHub Container Registry**.
3. **deploy** — memanggil **webhook Dokploy** agar image baru ditarik dan service di-restart.

| Tag image | Kapan |
|---|---|
| `ghcr.io/<owner>/<repo>:latest` | setiap push ke `main` |
| `ghcr.io/<owner>/<repo>:sha-<7 karakter>` | setiap push (untuk pin / rollback) |
| `:1.2.3`, `:1.2` | saat push tag `v1.2.3` |

Pull request hanya menjalankan test dan build (tanpa push). Image tidak butuh secret tambahan — memakai `GITHUB_TOKEN`.

### Pull image di Dokploy
Jika repo/package **private**: Dokploy → *Settings → Registry* → tambah `ghcr.io`, username GitHub kamu, dan Personal Access Token dengan scope `read:packages` (atau jadikan package *Public* di GitHub → Packages).

### Webhook auto-redeploy
1. Di Dokploy, buka service lalu aktifkan **Auto Deploy**. Salin **webhook URL**-nya dari tab *Deployments* service (label bisa sedikit berbeda antar versi Dokploy):
   - Application: `https://<host-dokploy>/api/deploy/<token>`
   - Compose: `https://<host-dokploy>/api/deploy/compose/<token>`
2. Di GitHub → *Settings → Secrets and variables → Actions → New repository secret*: nama **`DOKPLOY_WEBHOOK_URL`**, isi dengan URL di atas. URL berisi token rahasia — simpan sebagai secret, jangan di-commit.
3. Push ke `main`. Setelah image terbit, job `deploy` memanggil webhook. Tanpa secret, job di-skip dengan notice sehingga pipeline tetap jalan.

Perlu diketahui:
- Panel Dokploy harus **bisa dijangkau dari runner GitHub** (domain publik, atau port yang di-forward di NAT).
- Jika **Auto Deploy mati**, Dokploy membalas HTTP 400 dan job gagal dengan petunjuk. Token salah menghasilkan 404. Script hanya mengulang error sementara (jaringan / 5xx).
- Untuk *Application* dengan provider Docker, isi image `ghcr.io/<owner>/<repo>:latest`. Untuk *Compose*, pakai `docker-compose.image.yml` (`pull_policy: always` menarik `latest` terbaru).
- Tes manual: `DOKPLOY_WEBHOOK_URL=... sh scripts/dokploy-deploy.sh`

## HTTP ingest API
```bash
# JSON
curl -X POST https://mail.domainkamu.com/api/inboxes/<INBOX_ID>/ingest \
  -H "Authorization: Bearer <API_TOKEN>" -H "Content-Type: application/json" \
  -d '{"from":"app@x.com","to":"u@y.com","subject":"Hi","html":"<b>Hello</b>","text":"Hello"}'

# File .eml mentah
curl -X POST https://mail.domainkamu.com/api/inboxes/<INBOX_ID>/ingest \
  -H "Authorization: Bearer <API_TOKEN>" -H "Content-Type: message/rfc822" --data-binary @mail.eml
```
API token inbox juga bisa dipakai untuk `GET /api/inboxes/:id/messages` dan `GET /api/messages/:id` — berguna untuk E2E test (tunggu email, lalu ambil link verifikasi).

## Konfigurasi
| Variabel | Default | Keterangan |
|---|---|---|
| `ADMIN_PASSWORD` | *(acak, dicetak di log)* | Password UI |
| `SESSION_SECRET` | *(otomatis, disimpan di `/data`)* | Penanda tangan cookie |
| `SMTP_REQUIRE_AUTH` | `true` | `false` → SMTP anonim masuk ke inbox pertama |
| `SMTP_PUBLIC_PORT` / `PUBLIC_SMTP_HOST` | `2525` / domain UI | Ditampilkan di snippet; `SMTP_PUBLIC_PORT` juga port host di compose |
| `MAX_MESSAGES_PER_INBOX` | `500` | Pesan terlama dihapus otomatis |
| `RETENTION_DAYS` | `14` | `0` menonaktifkan pembersihan berdasarkan umur |
| `MAX_MESSAGE_MB` | `25` | Batas ukuran email |
| `SMTP_TLS_KEY` / `SMTP_TLS_CERT` | – | Aktifkan STARTTLS jika keduanya diisi |
| `PORT` / `SMTP_PORT` / `DATA_DIR` | `3000` / `2525` / `./data` | Port listen dan lokasi penyimpanan |

## Struktur proyek
```
src/          server (http + api), smtp, store sqlite, parsing email
public/       UI (vanilla JS, tanpa build step)
scripts/      seed, smoke test, dokploy-deploy.sh
brand/        sumber logo (.figcraft) dan hasil ekspor
.github/      workflow CI/CD
```

## Logo
Sumber desain: `brand/mailnest.figcraft` (dibuat dengan `figcraft-cli`; generator: `brand/gen-logo.mjs`). Hasil ekspor: `logo-icon.svg`, `logo-horizontal.svg`, dan PNG 192/512/1024.
