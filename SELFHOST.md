# Self-hosting with Compose

`compose.yaml` runs ConsentUI on one machine with Docker Compose. It has no Cloudflare dependency.

| Service | Image | State | Purpose |
| --- | --- | --- | --- |
| `dashboard` | `Dockerfile` | `consentui-data` volume (`/data/consentui.sqlite`) | Node dashboard, API, public notices, receipts |
| `checker` | `Dockerfile.scanner` | none | Standalone browser checker (Playwright Chromium) |
| `backup`, `verify`, `restore` | dashboard image | profile `ops`, no network | Operator jobs in `tools/selfhost.mjs` |

Tested with Docker Engine 29 and Compose v5.8. The `env_file` `required:` key needs Compose 2.24 or later. Podman is untested. The stack does not provide TLS, rate limits or access control. Read [PLATFORM.md](PLATFORM.md#self-hosting) and [CHECKER.md](CHECKER.md) before exposing either port.

## 1. Secrets and settings

Keep both files outside version control. `.gitignore` already covers `.env*`.

```sh
umask 077
# Dashboard only. Generate once and keep an offline copy: losing SIGNING_KEY
# breaks verification of every stored receipt.
test ! -e .env.selfhost && printf 'WORKSPACE_KEY=%s\nSIGNING_KEY=%s\nPUBLIC_URL=%s\n' \
  "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" "http://localhost:8787" > .env.selfhost
# Optional, checker only: set both Turnstile values or neither.
# printf 'TURNSTILE_SITE_KEY=...\nTURNSTILE_SECRET=...\n' > .env.checker
```

Set `PUBLIC_URL` to the exact HTTPS origin users load, without a trailing slash. Leave `PUBLIC_SIGNUP` unset unless you want self-service workspaces. Never give the dashboard file to the checker. `docker compose config` prints the values from env files, so do not paste its output into tickets or CI logs.

Compose reads these variables from the shell or a project `.env` file.

| Variable | Default | Effect |
| --- | --- | --- |
| `CONSENTUI_PROJECT` | `consentui` | Compose project name. It prefixes the volume (`consentui_consentui-data`). |
| `CONSENTUI_TAG` | `local` | Tag for both images. Pin one per release to allow rollback. |
| `CONSENTUI_ENV_FILE` | `.env.selfhost` | Dashboard secrets. Required by `dashboard` only. |
| `CONSENTUI_BIND` / `CONSENTUI_PORT` | `127.0.0.1` / `8787` | Published dashboard address |
| `CONSENTUI_MEMORY` / `CONSENTUI_CPUS` | `512m` / `1` | Dashboard limits |
| `CHECKER_ENV_FILE` | `.env.checker` | Optional Turnstile pair |
| `CHECKER_BIND` / `CHECKER_PORT` | `127.0.0.1` / `8080` | Published checker address |
| `CHECK_PUBLIC_URL` | `http://localhost:8080` | Exact origin users load. Must match your proxy origin. |
| `CHECK_DASHBOARD_URL` | empty | Optional dashboard link for the checker handoff |
| `CHECK_DAILY_LIMIT` | `40` | Scans per day per checker process |
| `CHECKER_MEMORY` / `CHECKER_CPUS` | `2g` / `2` | Checker limits. The `/tmp` tmpfs (768 MiB) counts toward memory. |
| `CONSENTUI_BACKUP_TMPFS` | `1g` | Scratch space for `backup` and `verify`. Must exceed the database size. |

## 2. Start and check readiness

```sh
docker compose build
docker compose up -d
docker compose ps          # both services should show "healthy"
curl -fsS http://127.0.0.1:8787/api/health   # {"status":"ready",...}
curl -fsS http://127.0.0.1:8080/health       # ok
```

Health checks run inside each container every 30 s after a 20 s start period:

- **dashboard**: `GET /api/health` must return 200 with `status: "ready"`. This confirms that the SQLite schema objects and the signing key work. A missing or invalid `WORKSPACE_KEY` / `SIGNING_KEY` stops the process at startup, and the container restart loop shows in `docker compose logs dashboard`.
- **checker**: `GET /health` must answer, `GET /api/check` must return its public config, and a Chromium build must be present under `PLAYWRIGHT_BROWSERS_PATH`. If only one Turnstile value is set, `/api/check` returns 503 and the checker is marked unhealthy. The probe does not launch a browser or scan anything.

Gate deployments and reverse-proxy routing on `healthy`, not just `running`. Open the dashboard at `http://localhost:8787` and sign in with the `WORKSPACE_KEY`. Open the checker at the exact `CHECK_PUBLIC_URL` origin. With the default, `http://127.0.0.1:8080` is refused as a different origin.

## 3. Independent checker runner

The checker shares no network, volume, secret or `depends_on` link with the dashboard. `CHECK_DASHBOARD_URL` is only a link in the browser. Run it alone in either of two ways:

```sh
# Same host, without the dashboard. No .env.selfhost is needed for this.
docker compose up -d checker

# Separate host or VM, from a checkout of the same release:
CHECK_PUBLIC_URL=https://check.example.org \
CHECK_DASHBOARD_URL=https://consent.example.org \
CHECK_DAILY_LIMIT=20 \
docker compose up -d --build checker
```

Prefer a separate host or VM for any public checker. It fetches arbitrary third-party sites. The server accepts only public HTTPS addresses, and Chromium can reach the network only through a proxy at `127.0.0.1:1` (see [CHECKER.md](CHECKER.md#limits-of-servercheck-browsermjs)). A separate host still limits damage from a browser compromise. Each container runs one scan at a time, so do not use `--scale checker=N` behind one origin. The daily limit lives in process memory. Restarts reset it, so with `restart: unless-stopped` a crash loop can exceed it. Enable Turnstile before exposing the checker publicly.

## 4. Least privilege

| Control | dashboard | checker | ops jobs |
| --- | --- | --- | --- |
| Non-root user `node` (uid 1000) | yes | yes | yes |
| `read_only` root filesystem, `noexec` tmpfs `/tmp` | yes | yes | yes |
| `cap_drop: [ALL]`, `no-new-privileges` | yes | yes | yes |
| `init` (signals, zombie reaping) | yes | yes (Chromium children) | yes |
| Network | own bridge `dashboard` | own bridge `checker` | `network_mode: none` |
| Published ports | loopback only | loopback only | none |
| Writable state | `/data` volume | none | `restore` only. `backup` mounts `/data` read-only. |
| Memory / CPU / PID limits | 512m / 1 / 128 | 2g / 2 / 512 | defaults |
| Logs | `json-file`, 3 × 10 MB | same | same |

Some trade-offs were made on purpose:

- Chromium runs with Playwright's default `--no-sandbox`. The container is the sandbox, which is why it needs no `SYS_ADMIN`, unconfined seccomp or user namespaces. The default Docker seccomp and AppArmor profiles stay in place.
- The server reads secrets only from environment variables and has no `*_FILE` support. Anyone with Docker access can read them with `docker inspect`. Treat Docker access as root on the host.
- Both bridges allow egress. The dashboard needs it only for optional Polar or agency mail settings, so you can block its outbound traffic with a host firewall. The checker needs outbound HTTPS.
- Ops jobs mount `tools/selfhost.mjs` from the checkout read-only and use `pull_policy: never`. Docker never pulls a same-named image from a registry.

## 5. Persistence

The only state is the `consentui-data` volume. It holds the SQLite database, plus any `*.pre-restore-*` copies that a restore leaves behind. `docker compose down` keeps the volume. `docker compose down -v` **deletes it**. The checker keeps nothing between restarts. Keep the env files with your secrets backup. A database without its `SIGNING_KEY` cannot verify receipts. Without a `WORKSPACE_KEY` or passkey, nobody can sign in as owner.

The server runs its schema migrations on every start, and they are safe to run again. Upgrades work like this:

1. Back up the database.
2. Build with a new `CONSENTUI_TAG`.
3. Run `docker compose up -d`.
4. Wait for `healthy`.

To roll back, use the previous tag and that release's backup.

## 6. Backup

```sh
mkdir -p -m 700 backups
f=backups/consentui-$(date -u +%Y%m%dT%H%M%SZ).sqlite
docker compose --profile ops run --rm -T backup > "$f" || { rm -f "$f"; false; }  # report on stderr
sha256sum "$f" > "$f.sha256"                              # matches the report's sha256
docker compose --profile ops run --rm -T verify --sha256 "$(cut -c1-64 "$f.sha256")" < "$f"
```

- `backup` opens the live database read-only and copies it with the SQLite online backup API. You get a consistent snapshot without stopping the dashboard. A write that lands during the copy can briefly fail with a locked database, so run backups at quiet times. For a guaranteed cold copy, run `docker compose stop dashboard`, back up, then `docker compose start dashboard`.
- Each job checks `PRAGMA integrity_check`, foreign keys and the core tables (`workspaces`, `projects`, `history`, `receipts`, `audits`). It reports the byte count, SHA-256 and row counts only. No keys, origins or payloads are printed.
- The snapshot contains receipts and configuration. Encrypt it before it leaves the host, for example `age -r RECIPIENT -o "$f.age" "$f" && rm "$f"`. Keep dated copies on a schedule that matches your receipt retention and deletion duties. A cron or systemd timer can run the same three commands from the checkout directory.

## 7. Restore

```sh
docker compose build dashboard                 # the ops jobs reuse this image
docker compose stop dashboard                  # never restore under a running server
docker compose --profile ops run --rm -T restore --replace \
  --sha256 "$(cut -c1-64 "$f.sha256")" < "$f"
docker compose up -d dashboard
docker compose ps dashboard                    # wait for "healthy"
```

`restore` streams the file into a staging file inside `/data`, then verifies it the same way `verify` does, including the optional digest. It checks the column order of the five core tables. If SQLite journal, WAL or SHM files remain, complete database recovery and a clean shutdown before retrying. Never delete those files to force a restore. On a filesystem supporting hard links, restore links the previous database to `consentui.sqlite.pre-restore-<UTC stamp>`, then atomically replaces the live path. A failed link or rename leaves the live path intact. A failed check leaves the live database untouched. On an empty volume, for example a new host, omit `--replace`. With an existing database and no `--replace`, it refuses. A restore does not check whether the dashboard is running, so always stop it first.

After it reports `healthy`, check these:

- Owner sign-in works with the original `WORKSPACE_KEY`. A different key creates a separate, empty workspace.
- Project counts and revision history match.
- **Records** shows `valid` signatures on known receipts. This needs the original `SIGNING_KEY`.
- Passkeys work only on the same `PUBLIC_URL` hostname.

To roll back a restore:

```sh
docker compose stop dashboard
docker compose --profile ops run --rm --entrypoint sh restore -c \
  'cd /data && mv consentui.sqlite consentui.sqlite.rejected && mv consentui.sqlite.pre-restore-STAMP consentui.sqlite'
docker compose up -d dashboard
```

Once the restored service is verified, delete old `*.pre-restore-*` and `*.rejected` files the same way. They contain full data.

### Restore drill

Rehearse on a separate project. It gets its own volume and port, so the live installation is never touched:

```sh
export CONSENTUI_PROJECT=consentui-drill CONSENTUI_PORT=18787
docker compose --profile ops run --rm -T restore --sha256 "$(cut -c1-64 "$f.sha256")" < "$f"
docker compose up -d dashboard && docker compose ps dashboard
curl -fsS http://127.0.0.1:18787/api/health
docker compose down -v      # removes only consentui-drill_consentui-data
unset CONSENTUI_PROJECT CONSENTUI_PORT
```

The drill dashboard uses the same env file, so outbound integrations such as Polar or agency mail are live. Point `CONSENTUI_ENV_FILE` at a copy with those settings removed. `npm run restore:drill` separately tests configuration-export restores without Docker (see [OPERATIONS.md](OPERATIONS.md#client-handoff-and-recovery-drill)).

## 8. Verify this setup

```sh
CONSENTUI_ENV_FILE=/path/to/throwaway.env docker compose --profile ops config --quiet
npx playwright test tests/selfhost20.spec.js
```

The tests render the compose model and check:

- hardening, network isolation and secret separation;
- the real health-check commands against live and failing servers;
- an online backup → verify → restore round trip with a restarted dashboard;
- refusal of corrupt, foreign or mismatched snapshots.

They build no images and make no external requests.
