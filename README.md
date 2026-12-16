<p align="center"><img src="brand/logo-horizontal.png" alt="Mailnest" width="420"></p>

<p align="center">
  <b>English</b> · <a href="README_ID.md">Bahasa Indonesia</a>
</p>

<p align="center">
  A self-hosted email testing inbox — a Mailtrap alternative. Capture every email your apps send (SMTP <i>or</i> HTTP) and inspect it in a fast, modern, real-time UI. Built to run on a small VPS behind NAT with <a href="https://dokploy.com">Dokploy</a>.
</p>

![Preview](docs/screenshots/preview.png)

## Features
- **Multiple inboxes** — each with its own SMTP credentials and API token, like Mailtrap
- **Real-time** (SSE) with toast notifications and unread badges
- **Responsive HTML preview** (desktop / tablet / mobile), sandboxed, with an option to **block remote images** (tracking pixels)
- Text, Raw (`.eml` download), Headers + SMTP envelope and Attachments tabs; inline `cid:` images render automatically
- **Check** tab — static HTML analysis: missing alt text, empty/relative/`http://` links, no text alternative, size over Gmail's ~102 KB clipping limit
- Copy-paste integration snippets: Nodemailer, Laravel, Django, Python, cURL
- **HTTP ingest API** — send email over HTTPS when SMTP ports are not reachable (ideal for NAT)
- Dark / light theme, keyboard shortcuts (`j`/`k`, `d`, `/`), mobile friendly
- Automatic retention, single SQLite file, tiny footprint (runs on Bun, 3 dependencies)

| Check tab | Dark mode | Mobile |
|---|---|---|
| ![](docs/screenshots/check.png) | ![](docs/screenshots/dark.png) | <img src="docs/screenshots/mobile.png" width="180"> |

## Quick start (local)
Requires [Bun](https://bun.sh) ≥ 1.2 (uses the built-in `bun:sqlite`, no native build).
```bash
bun install
ADMIN_PASSWORD=dev bun run start          # UI on :3000, SMTP on :2525
bun run seed                          # optional: send sample emails (see SMTP_USER / SMTP_PASS env)
bun run typecheck                    # type-check server, scripts and UI
```
Open <http://localhost:3000>, sign in with `ADMIN_PASSWORD`, then click **Integration** on an inbox for its SMTP credentials.

## Deploy on Dokploy (VPS behind NAT)
There are two ways; the second one (pull a prebuilt image) is recommended because the VPS doesn't have to build anything.

**A. Build on the VPS** — Create Service → *Compose* → point at this repo → `docker-compose.yml`.

**B. Pull the prebuilt image from GHCR** — use `docker-compose.image.yml` and set `MAILNEST_IMAGE=ghcr.io/<owner>/<repo>:latest` (lowercase). See [CI/CD](#cicd-build-image-and-auto-redeploy).

Then:
1. In **Environment** set (see `.env.example`):
   ```
   ADMIN_PASSWORD=a-strong-password
   SMTP_PUBLIC_PORT=17030        # the PUBLIC port your provider assigned to the SMTP forward
   PUBLIC_SMTP_HOST=your.nat.host.or.ip
   ```
2. In **Domains** add host `mail.yourdomain.com`, **Service Name** `mailnest`, **Port** `3000`, HTTPS on.
3. Deploy and sign in at `https://mail.yourdomain.com`.

### NAT notes
| Situation | What to do |
|---|---|
| Only 80/443 are reachable from outside | The web UI works through Traefik. To send mail from outside, use the **HTTP ingest** API (`POST /api/inboxes/:id/ingest`; snippet under *Integration → HTTP*). |
| Your provider forwards a public port to a VPS port (the public port is often assigned automatically) | `SMTP_HOST_PORT` = the **VPS** port you forward; `SMTP_PUBLIC_PORT` = the **public** port you were given (only used for the snippets in the UI). See [No domain](#no-domain-port-forwarding-only). |
| Your other apps run on the same Dokploy | No public port needed: use host `mailnest`, port `2525` over `dokploy-network`. |
| Domain is proxied by Cloudflare | Fine for the web UI (SSE works). **SMTP cannot go through Cloudflare's proxy** — set `PUBLIC_SMTP_HOST` to the direct IP/host. |

**Security:** SMTP requires authentication by default (`SMTP_REQUIRE_AUTH=true`) and Mailnest never relays mail to the outside, so it is not an open relay. Still use a strong admin password; the session cookie is `HttpOnly` and `Secure` behind HTTPS.

### No domain: port forwarding only
Works with providers that forward a public `IP:port` to a port on your VPS (the public port is assigned automatically). Example with a Dokploy **Application** (Docker provider):

1. **Forward two VPS ports** in the provider panel: `8080` (web UI) and `2525` (SMTP). Don't use `3000` — Dokploy itself listens on it. Note the public ports you get, e.g. `IP:17031` → 8080 and `IP:17032` → 2525.
2. **Dokploy → Application → General → Docker**: image `ghcr.io/<owner>/<repo>:latest` (use `latest`, not a `sha-…` tag, or redeploys never move forward). The package is public, so leave registry credentials empty.
3. **Environment**:
   ```
   ADMIN_PASSWORD=a-strong-unique-password
   PUBLIC_SMTP_HOST=<public IP>
   SMTP_PUBLIC_PORT=17032        # the public port that forwards to VPS port 2525
   ```
4. **Advanced → Ports**: published `8080` → target `3000`, and published `2525` → target `2525` (both TCP).
5. **Advanced → Volumes**: a *Volume* mount, name `mailnest-data`, path `/data` (keeps your inboxes across redeploys).
6. Deploy, then open `http://<public IP>:17031`.

> The web UI and SMTP are plain HTTP/unencrypted here, so the admin password travels in clear text. Use a unique password. If your provider offers free HTTPS "domains" that proxy to a VPS port, you can put the UI behind one later (backend `HTTP`, VPS port `8080`).

**Compose users:** set `WEB_BIND=0.0.0.0`, `WEB_HOST_PORT=8080`, `SMTP_HOST_PORT=2525` and `SMTP_PUBLIC_PORT=<public port>`.

## CI/CD: build image and auto-redeploy
`.github/workflows/docker.yml` runs on every push to `main`:

1. **test** — starts the server and runs an end-to-end smoke test (SMTP with credentials, bad credentials rejected, HTTP ingest, attachment parsing, API requires auth).
2. **docker** — builds a multi-arch image (`amd64` + `arm64`) and pushes it to **GitHub Container Registry**.
3. **deploy** — calls your **Dokploy webhook** so the new image is pulled and the service restarts.

| Image tag | When |
|---|---|
| `ghcr.io/<owner>/<repo>:latest` | every push to `main` |
| `ghcr.io/<owner>/<repo>:sha-<7 chars>` | every push (pin / roll back) |
| `:1.2.3`, `:1.2` | when you push a tag `v1.2.3` |

Pull requests only run the test and a build (nothing is pushed). No extra secrets are needed for the image — it uses `GITHUB_TOKEN`.

### Pull the image in Dokploy
If the repo/package is **private**: Dokploy → *Settings → Registry* → add `ghcr.io`, your GitHub username, and a Personal Access Token with `read:packages` (or make the package *Public* in GitHub → Packages).

### Auto-redeploy webhook
1. In Dokploy, open the service and turn **Auto Deploy** on. Copy its **webhook URL** from the service's *Deployments* tab (labels can differ slightly between Dokploy versions):
   - Application: `https://<dokploy-host>/api/deploy/<token>`
   - Compose: `https://<dokploy-host>/api/deploy/compose/<token>`
2. In GitHub → *Settings → Secrets and variables → Actions → New repository secret*: name **`DOKPLOY_WEBHOOK_URL`**, value the URL above. The URL contains a secret token — keep it as a secret, never commit it.
3. Push to `main`. When the image is published, the `deploy` job triggers the webhook. Without the secret the job is skipped with a notice, so the pipeline still works.

Good to know:
- Your Dokploy panel must be **reachable from GitHub's runners** (public domain, or a forwarded port on your NAT).
- With **Auto Deploy off**, Dokploy answers HTTP 400 and the job fails with a hint. A wrong token gives 404. The script retries only transient errors (network / 5xx).
- For an *Application* using the Docker provider, set the image to `ghcr.io/<owner>/<repo>:latest`. For *Compose*, use `docker-compose.image.yml` (`pull_policy: always` pulls the fresh `latest`).
- Test it by hand: `DOKPLOY_WEBHOOK_URL=... sh scripts/dokploy-deploy.sh`

## HTTP ingest API
```bash
# JSON
curl -X POST https://mail.yourdomain.com/api/inboxes/<INBOX_ID>/ingest \
  -H "Authorization: Bearer <API_TOKEN>" -H "Content-Type: application/json" \
  -d '{"from":"app@x.com","to":"u@y.com","subject":"Hi","html":"<b>Hello</b>","text":"Hello"}'

# Raw .eml
curl -X POST https://mail.yourdomain.com/api/inboxes/<INBOX_ID>/ingest \
  -H "Authorization: Bearer <API_TOKEN>" -H "Content-Type: message/rfc822" --data-binary @mail.eml
```
The inbox API token also works for `GET /api/inboxes/:id/messages` and `GET /api/messages/:id` — handy in E2E tests (wait for an email, then read the verification link).

## Configuration
| Variable | Default | Description |
|---|---|---|
| `ADMIN_PASSWORD` | *(random, printed in the log)* | UI password |
| `SESSION_SECRET` | *(generated, stored in `/data`)* | Cookie signing secret |
| `SMTP_REQUIRE_AUTH` | `true` | `false` → anonymous SMTP lands in the first inbox |
| `SMTP_PUBLIC_PORT` / `PUBLIC_SMTP_HOST` | `2525` / UI domain | Shown in the UI snippets only |
| `MAX_MESSAGES_PER_INBOX` | `500` | Oldest messages are removed automatically |
| `RETENTION_DAYS` | `14` | `0` disables age-based cleanup |
| `MAX_MESSAGE_MB` | `25` | Maximum email size |
| `SMTP_TLS_KEY` / `SMTP_TLS_CERT` | – | Enables STARTTLS when both are set |
| `SMTP_HOST_PORT` / `WEB_HOST_PORT` / `WEB_BIND` | `2525` / `8080` / `127.0.0.1` | Compose only: VPS ports and bind address of the web UI |
| `PORT` / `SMTP_PORT` / `DATA_DIR` | `3000` / `2525` / `./data` | Listen ports and storage path |

## Project layout
```
src/          server (http + api), smtp, sqlite store, mail parsing
public/       UI (TypeScript, transpiled on the fly by Bun — no build step)
scripts/      seed, smoke test, dokploy-deploy.sh
brand/        logo source (.figcraft) and exports
.github/      CI/CD workflow
```

## Logo
The design source is `brand/mailnest.figcraft` (made with `figcraft-cli`; generator: `brand/gen-logo.mjs`). Exports: `logo-icon.svg`, `logo-horizontal.svg` and PNGs at 192/512/1024.
