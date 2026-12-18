# ConsentUI 0.8 operator guide

[Dashboard](https://consentui-beta.loiu92.workers.dev/) · [Builder](https://l92-labs.github.io/consentui/) · [Demo store](https://consent-demo.loiu92.com/)

Choose **Explore a sample project** for a local preview without credentials. A workspace key enables persistent configuration, installation snippets, revision history and receipt export. Treat it like a password. Never paste it into a website or client SDK. Sign out clears dashboard memory. The generated public installation uses the project ID only.

## First project

1. Enter a name, exact HTTPS origin, privacy URL and a vendor disclosure. Use separate projects for distinct origins. HTTP localhost is available for development.
2. Enable only applicable purposes. Preview the notice and regional overrides. Publishing a revision asks returning visitors again on their next load.
3. Paste the Install snippet on the configured origin. Replace the logging callback with actual grant and withdrawal logic. Keep optional SDKs disabled until the callback enables them. If the client cannot load, no callback can protect independent tags.
4. Test denial, acceptance, partial selection and withdrawal. Open Records to view a batch of 100 signed submissions. Load older records before exporting to include them. Export notice history separately.

### Region handling

The Cloudflare Worker uses country and subdivision metadata. No raw visitor location is stored in the receipt. The local server uses the default policy. The browser SDK also accepts explicit country or subdivision codes via `resolvePolicy`. A specific code wins over a country match. The first matching rule of the same specificity wins.

```json
[{"regions":["US-CA"],"purposes":["analytics"],"expiresInDays":90}]
```

This is an example configuration. All purposes still start disabled. Operators are responsible for reviewing disclosures, legal bases, transfer requirements and retention. The rules do not implement a complete GDPR, PIPA, PDPA or US state-law program.

## Self-hosting

Use Node 24.10+ or Docker and the full source checkout. The SDK tarball contains browser modules only. The checked-in public assets allow the server to run without npm dependencies.

```sh
umask 077
# Generate once on a new installation. Back up this file separately.
test ! -e .env.local && printf 'WORKSPACE_KEY=%s\nSIGNING_KEY=%s\n' \
  "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env.local
node --env-file=.env.local server/local.mjs
```

Open http://127.0.0.1:8787 and use the workspace key from the private file. Keep the key stable. A different key provisions a separate workspace and does not revoke the prior key. SQLite defaults to `consentui.sqlite`. Set `DB_PATH` for another path.

```sh
docker build -t consentui:0.8.0 .
docker run --rm --env-file .env.local -p 127.0.0.1:8787:8787 \
  -v consentui-data:/data consentui:0.8.0
```

Before exposing the Node service, add TLS, rate limits, backups and access controls. Preserve the signing key. Changing it invalidates verification of older signatures. Workspace keys are stored as SHA-256 digests. To revoke one, remove its workspace row or replace its digest while preserving its ID. A workspace has one shared key and no user roles.

### Cloudflare

Use your own Worker name, D1 database and rate limit namespace in a private copy of the beta Wrangler configuration. Never run the sample against an unrelated production database. Bind the new database as DB. Apply `server/schema.sql`, set the SIGNING_KEY Worker secret to a separate high-entropy key, and deploy the Worker with the matching configuration. Its scheduled handler purges old receipts daily. Use this command to generate an additional invite and apply only the resulting SQL to your own database.

```sh
umask 077
node server/invite.mjs /secure/path/workspace.key > /secure/path/invite.sql
```

The script creates the key file exclusively. The SQL contains only a digest and a random workspace ID. Deliver the key privately. The hosted beta uses a rate limit of 60 requests per minute per source IP, including configuration and receipt requests.

## Receipts and limitations

The connected client submits on deliberate saves, including rejection and withdrawal. Loading stored choices, reset, expiry and component teardown do not produce a new receipt. Browser choices remain local even if receipt delivery fails. The optional third argument to `connect` handles delivery errors. Subscribe to the `consentui:receipt` window event to retain an acknowledgment. There is no durable retry queue.

The server signs the exact UTF-8 payload string with HMAC-SHA256. Records include server time, a random receipt ID, choices, GPC, policy version, project, locale and the SHA-256 digest of the project configuration. Match the digest and revision with exported history. Verification establishes payload integrity for the operator. Anyone can imitate a browser submission. An origin check does not authenticate a person. Anonymous receipts cannot reconstruct an individual visitor's complete history.

The database purges receipts after 180 days on the next daily sweep. Config history persists separately. Hosting and network providers may process operational metadata. The service does not put IP addresses or browsing URLs in receipt payloads.

## API

Authenticated endpoints require `Authorization: Bearer <workspace-key>`. Write requests use JSON.

| Route | Method | Purpose |
|---|---|---|
| /api/projects | GET, POST | List or create projects |
| /api/projects/{id} | PUT | Publish complete configuration with current revision, 409 on conflict |
| /api/projects/{id}/history | GET | Export immutable revision snapshots |
| /api/projects/{id}/receipts | GET | Read newest first, use ?before=seq for older rows |
| /api/billing | GET, POST | Check sandbox subscription or start checkout |
| /api/public/{id} | GET, POST | Fetch effective policy or submit a choice from the configured origin |

Sandbox billing is optional. Set POLAR_PRODUCT_ID and POLAR_TOKEN for a Polar sandbox subscription product. The adapter uses [checkout sessions](https://polar.sh/docs/api-reference/checkouts/create-session) and [customer state](https://polar.sh/docs/api-reference/customers/state-external). Reloading the dashboard refreshes plan status. No live charge path or enforcement paywall exists.

## Tracker scanner and MCP

From the checkout, run `npm ci`, `npm run build` and `npx playwright install --with-deps chromium --only-shell`.

```sh
npm run audit:site -- https://consent-demo.loiu92.com/
```

Use only sites you operate or have permission to audit. The scanner opens fresh Chromium contexts, loads real resources, clicks ConsentUI controls and observes short windows after actions. It reports hostnames, cookie names and storage keys. Treat those names as potentially sensitive. Unknown third parties still need review. Known signatures before consent, after rejection or after withdrawal, and missing controls cause a review exit code of 1. The scanner cannot establish compliance, identify every first-party proxy or discover delayed behavior reliably.

For MCP, launch `node /absolute/path/to/consentui/tools/mcp.mjs` over stdio. Set CONSENTUI_SITE in the operator environment to the approved URL. Tools cannot change it. Set CONSENTUI_POLICY to a JSON object containing purposes and optional rules to test a region. No hosted browser execution is exposed.

| Tool | Result |
|---|---|
| list_trackers | Known signatures and likely purposes |
| scan_site | Four-scenario browser report |
| audit_consent | Fresh report filtered to findings |
| get_violations | Findings from this process's last scan |
| generate_policy | Suggested purposes from the last scan for human review |
| test_region | Effective policy for the supplied region |
