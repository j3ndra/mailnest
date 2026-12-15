<p align="center"><img src="brand/logo-horizontal.png" alt="Mailnest" width="420"></p>

# Mailnest 🪺

Alternatif Mailtrap self-hosted: tangkap semua email dari aplikasi kamu (SMTP **atau** HTTP) dan lihat di UI modern, realtime.

## Fitur
- **Multi-inbox** — tiap inbox punya kredensial SMTP + API token sendiri (seperti Mailtrap)
- **Realtime** (SSE) + notifikasi toast + badge unread
- Preview HTML responsif (desktop/tablet/mobile), sandboxed, opsi **block remote images** (tracking pixel)
- Tab Text, Raw (.eml download), Headers + SMTP envelope, Attachments (inline `cid:` otomatis tampil)
- **Check**: analisis HTML (alt text, link kosong/relatif/http, ukuran >102 KB Gmail clipping, tidak ada versi teks, dll)
- Snippet integrasi siap-copy: Nodemailer, Laravel, Django, Python, cURL
- **HTTP Ingest API** — kirim email lewat HTTPS saat port SMTP tidak bisa dibuka (cocok untuk VPS NAT)
- Dark/light mode, shortcut keyboard (`j`/`k`, `d`, `/`), mobile friendly
- Retensi otomatis (jumlah per inbox + umur), SQLite single file, ~0 dependency berat

## Deploy di Dokploy (VPS NAT)
1. Push folder ini ke repo Git (atau pakai *Raw* compose + build dari Git).
2. Dokploy → **Create Service → Compose** → pilih repo → `docker-compose.yml`.
3. Tab **Environment**, isi (lihat `.env.example`):
   ```
   ADMIN_PASSWORD=password-kuat
   SMTP_PUBLIC_PORT=20123      # port yang di-forward NAT ke VPS kamu
   PUBLIC_SMTP_HOST=ip-atau-host-nat-kamu
   ```
4. Tab **Domains** → Add: host `mail.domainkamu.com`, **Service Name** `mailnest`, **Port** `3000`, HTTPS on (Let's Encrypt).
5. Deploy. Login ke `https://mail.domainkamu.com` dengan `ADMIN_PASSWORD`.

### Catatan khusus VPS NAT
| Situasi | Solusi |
|---|---|
| Hanya 80/443 yang bisa diakses dari luar | Web UI lewat Traefik sudah cukup. Untuk kirim email dari luar, pakai **HTTP ingest** (`POST /api/inboxes/:id/ingest`, snippet ada di modal *Integration → HTTP*). |
| Provider memberi range port (mis. 20100–20120) | Set `SMTP_PUBLIC_PORT` ke salah satu port itu. Mapping `host:2525` dibuat otomatis oleh compose. |
| Aplikasi lain juga di Dokploy yang sama | Tidak perlu port publik: pakai host `mailnest` port `2525` lewat network `dokploy-network` (kedua service harus di network itu). |
| Pakai Cloudflare proxy untuk domain | Boleh untuk web UI (SSE didukung). **SMTP tidak bisa lewat proxy Cloudflare** — gunakan IP/host langsung di `PUBLIC_SMTP_HOST`. |

Keamanan: SMTP default **wajib auth** (`SMTP_REQUIRE_AUTH=true`) dan Mailnest **tidak pernah meneruskan** email ke luar, jadi bukan open relay. Tetap pakai password admin yang kuat; cookie sesi `HttpOnly` + `Secure` saat lewat HTTPS.

## CI/CD: build otomatis & pull ke Dokploy
Setiap push ke `main` menjalankan `.github/workflows/docker.yml`: smoke test end-to-end (SMTP, auth, HTTP ingest) → build image multi-arch (`amd64` + `arm64`) → push ke **GitHub Container Registry**:

| Tag | Kapan |
|---|---|
| `ghcr.io/<owner>/<repo>:latest` | setiap push ke `main` |
| `ghcr.io/<owner>/<repo>:sha-<7 char>` | setiap push (untuk pin/rollback) |
| `:1.2.3`, `:1.2` | saat push tag `v1.2.3` |

Pull request hanya menjalankan test + build (tanpa push). Tidak perlu secret tambahan — memakai `GITHUB_TOKEN`.

**Pakai di Dokploy (tanpa build di VPS):**
1. Jika repo/package **private**: Dokploy → *Settings → Registry* → tambah `ghcr.io`, username GitHub kamu, password = Personal Access Token dengan scope `read:packages`. (Atau ubah package jadi *Public* di GitHub → Packages → Package settings.)
2. Pilih salah satu:
   - **Compose**: pakai `docker-compose.image.yml`, lalu di Environment isi `MAILNEST_IMAGE=ghcr.io/<owner>/<repo>:latest` (huruf kecil semua) + variabel lain dari `.env.example`.
   - **Application → Docker**: image `ghcr.io/<owner>/<repo>:latest`, port container `3000` (domain), publish `2525` ke port NAT kamu, mount volume ke `/data`.
3. Setelah CI hijau, klik **Redeploy** di Dokploy untuk menarik `latest` terbaru (compose memakai `pull_policy: always`). Untuk rollback, ganti tag ke `sha-xxxxxxx`.

## HTTP Ingest API
```bash
# JSON
curl -X POST https://mail.domainkamu.com/api/inboxes/<INBOX_ID>/ingest \
  -H "Authorization: Bearer <API_TOKEN>" -H "Content-Type: application/json" \
  -d '{"from":"app@x.com","to":"u@y.com","subject":"Hi","html":"<b>Hello</b>","text":"Hello"}'
# Raw .eml
curl -X POST .../ingest -H "Authorization: Bearer <API_TOKEN>" -H "Content-Type: message/rfc822" --data-binary @mail.eml
```
API token juga bisa dipakai untuk `GET /api/inboxes/:id/messages` dan `GET /api/messages/:id` (berguna untuk E2E test: tunggu email lalu ambil link verifikasi).

## Konfigurasi (env)
| Variabel | Default | Keterangan |
|---|---|---|
| `ADMIN_PASSWORD` | *(acak, dicetak di log)* | Password UI |
| `SESSION_SECRET` | *(otomatis, disimpan di /data)* | Penanda tangan cookie |
| `SMTP_REQUIRE_AUTH` | `true` | `false` → tanpa auth, masuk ke inbox pertama |
| `SMTP_PUBLIC_PORT` / `PUBLIC_SMTP_HOST` | `2525` / domain UI | Ditampilkan di snippet; `SMTP_PUBLIC_PORT` juga port host di compose |
| `MAX_MESSAGES_PER_INBOX` | `500` | Pesan terlama dihapus otomatis |
| `RETENTION_DAYS` | `14` | `0` = nonaktif |
| `MAX_MESSAGE_MB` | `25` | Batas ukuran email |
| `SMTP_TLS_KEY` / `SMTP_TLS_CERT` | – | Aktifkan STARTTLS jika diisi |

## Lokal
```bash
npm install
ADMIN_PASSWORD=dev npm start      # UI :3000, SMTP :2525
SMTP_USER=... SMTP_PASS=... npm run seed
```
Butuh Node ≥ 22.13 (memakai `node:sqlite` bawaan, tanpa native build).

## Logo
Sumber desain ada di `brand/mailnest.figcraft` (dibuat dengan `figcraft-cli`; script generator: `brand/gen-logo.mjs`). Hasil ekspor: `logo-icon.svg`, `logo-horizontal.svg`, serta PNG 192/512/1024.
