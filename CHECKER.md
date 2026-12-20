# Public checker beta

Operator guide for the public site checker and the independent scanner image (`Dockerfile.scanner`). Results are observations of one page load, not a compliance verdict.

## Reading the report

The checker opens with a synthetic Fold Press report. The waveform illustrates a timing example. The scanner does not measure those timestamps. The example makes no scan request and cannot be imported into a workspace.

Enter a hostname or HTTPS URL and confirm permission. The browser removes the query and fragment before submitting the page. A completed scan replaces the example with ten scenarios, five on each device. Select a scenario to compare attempted requests, matched storage and Google consent signals. Acceptance, analytics-only and rejection use the first visit on the same device as a baseline. Withdrawal uses the accepted state. The acceptance flow runs in a separate browser context, so differences between visits can also reflect page variability. An incomplete action means the checker could not confirm that step. Review it manually. Screenshots show the initial desktop and mobile visits.

With a dashboard configured, the handoff opens an unsaved project using the reported origin and service names. Otherwise the checker offers a suggestions file. Local evidence and the Consent Mode playground remain separate from the hosted scan.

## What it checks

- Public **HTTPS** sites only, on the default port (443). No credentials in the URL, no IP literals, no single-label or local/internal hostnames (`.local`, `.internal`, `.lan`, `.onion`, …).
- One home-page fetch, following up to four redirects within the same host (a `www.` prefix may differ). Redirects elsewhere fail.
- Fresh browser contexts for reject, accept (then withdraw) and analytics-only on both desktop and an emulated phone. It records which known vendors were **attempted** (requests) and which known cookie/storage keys appeared. Attempts are not delivery: a blocked or replayed request is not proof that data left the page.

## Browser profiles and partial choices

Select one region per run. The profile sets the browser language, time zone and HTTP Accept-Language. Optional GPC sets both the Sec-GPC header and navigator.globalPrivacyControl. Profiles come from [the shared catalog](docs/check-profiles.js). They do not change IP geolocation. Repeat checks from an appropriate network for IP-based rules.

The analytics-only flow selects analytics and refuses the remaining optional purposes. It supports recognizable ConsentUI and Cookiebot controls. Missing or ambiguous controls, an age gate or an unconfirmed save produce an incomplete action. A storage match identifies a service by key pattern. Inspect the site by hand to confirm purpose and delivery.

## Limits of `server/check-browser.mjs`

- **Static GET replay.** The browser has no network access. The server fetches the page and each script, stylesheet, image, font, XHR/fetch GET and replays it into Chromium. The page is not live.
- Replay is bounded: 100 requests, 3 MB per resource, about 16 MB total, then extra assets are skipped. Same-origin XHR/fetch only.
- Non-GET requests, other resource types and tracker-looking paths (`/collect`, `/beacon`, `/track`, `/tr`, `/event(s)`) are aborted and counted in `skipped`. Vendors are still recorded by hostname before the abort.
- Chromium processes Set-Cookie headers on the replayed document and assets in each isolated context. No browser cookies are forwarded by the fetch adapter.
- Consent controls are matched by a fixed selector list (ConsentUI, OneTrust, Didomi, Cookiebot, Complianz, CookieConsent). Other banners report "not observed", not "absent". Buttons inside links or forms are never clicked.
- Not covered: login or geo-gated pages, other pages, bot walls, server-side tagging, timers beyond about 1.4 s plus 0.8 s after each click, redirects across hosts, non-HTML responses.
- Google Consent Mode is read from `dataLayer` and recognized Google request parameters.
- No per-site authorization is verified. The user ticks `approved` in the UI. Treat the beta as a self-attested tool.

## Endpoints

| Path | Use |
| --- | --- |
| `GET /checker.html` | UI |
| `GET /health` | liveness |
| `GET /api/check` | public config (Turnstile site key, dashboard link) |
| `POST /api/check` | `{"url":"https://example.com","approved":true,"token":"…","journey":true,"region":"fr","gpc":false}` |

The UI sends `journey:true`. API clients omitting it retain the legacy five scenarios. Region defaults to `default` and GPC to false. `POST` is same-origin only. `token` is the Turnstile response when Turnstile is on.

## Environment

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT` | `8080` | Cloud Run also injects it. |
| `CHECK_PUBLIC_URL` | none | Exact public origin, e.g. `https://check.example.org`. **Required** on any remote deployment. Requests from another origin are refused. |
| `CHECK_DASHBOARD_URL` | none | Optional. Enables a "continue in dashboard" project handoff link. |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | none | Optional pair. Set both or neither. Keep the secret in a secret store. |
| `CHECK_DAILY_LIMIT` | `40` | Scans per day. On the Node image the counter is **per process** and resets on restart or a new instance, so it is only a soft cap. The Cloudflare beta uses a shared D1 counter. |

Each container runs **one scan at a time**. Set concurrency to 1 so Chromium instances never share a container.

## Independent scanner (Node, no Cloudflare)

`Dockerfile.scanner` builds `node:24-bookworm-slim` with Playwright Chromium (headless shell), runs as `node`, and starts `server/check-node.mjs`. It needs no Cloudflare account or binding.

```sh
docker build -f Dockerfile.scanner -t consentui-checker .
docker run --rm -p 8080:8080 -e CHECK_PUBLIC_URL=http://localhost:8080 consentui-checker
```

Local-origin runs are for development. Scans fetch real third-party sites, so only scan sites you may test. Confirm `/health` before exposing the service.

## Cloudflare Worker

Apply `server/checker.sql` to the dashboard D1 database before deploying. Bind Browser Run as `BROWSER`, add the `CHECK_LIMIT` rate limiter and set `PUBLIC_URL` to the Worker origin. See `wrangler.beta.jsonc`. The same Worker serves the [checker](https://consentui-beta.loiu92.workers.dev/checker/), [documentation](https://consentui-beta.loiu92.workers.dev/docs/), dashboard and API. The Wrangler build runs `node tools/worker-assets.mjs` to assemble static assets. Use `/api/health` for health. A missing browser or limiter disables the endpoint.

## Google Cloud Run (image, private by default)

Push the image to Artifact Registry (build for `linux/amd64`), then deploy. `--no-allow-unauthenticated` keeps it private and avoids the interactive prompt.

```sh
gcloud run deploy consentui-checker \
  --image REGION-docker.pkg.dev/PROJECT/REPO/consentui-checker:TAG \
  --region REGION \
  --no-allow-unauthenticated \
  --concurrency 1 --cpu 2 --memory 2Gi --timeout 120 \
  --max-instances 3 \
  --set-env-vars CHECK_PUBLIC_URL=https://SERVICE_URL
```

- Private means callers need Cloud Run IAM `run.invoker` and an identity token, so a browser cannot open it directly. Use the authenticated proxy (`gcloud run services proxy`) or put an authenticating front end in front. Making it public (`--allow-unauthenticated`) is a separate, deliberate step. Enable Turnstile and a low `CHECK_DAILY_LIMIT` first.
- `CHECK_PUBLIC_URL` must equal the origin users load. Deploy once to learn the service URL, then update the variable (`gcloud run services update --update-env-vars`). A custom domain changes the origin, so set that instead.
- `PORT` is set by Cloud Run. Do not set it manually.
- Memory above 512 MiB needs at least 0.5 vCPU and above 1 GiB needs at least 1 vCPU. 2 vCPU / 2 GiB is a conservative start for Chromium. Tune after measuring.
- Pass the Turnstile secret from Secret Manager (`--set-secrets TURNSTILE_SECRET=NAME:latest`), not as a literal.
- With `--max-instances N` and the in-memory limit, the effective daily cap is up to `N × CHECK_DAILY_LIMIT`, plus restarts.

Docs: [gcloud run deploy](https://docs.cloud.google.com/sdk/gcloud/reference/run/deploy) · [Deploy container images](https://docs.cloud.google.com/run/docs/deploying) · [CPU and memory limits](https://docs.cloud.google.com/run/docs/configuring/services/cpu) · [Quotas](https://docs.cloud.google.com/run/quotas) · [Turnstile server-side validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)

## Pre-launch checklist

- [ ] `/health` returns OK from the deployed origin.
- [ ] Cross-origin `POST /api/check` is refused.
- [ ] `approved:false` and non-HTTPS, port, IP and `.internal` URLs are rejected.
- [ ] Turnstile on, daily limit set, concurrency 1, secrets not in env literals.
- [ ] Results are described as attempts, not delivery.
