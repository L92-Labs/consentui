# Release readiness

For optional [AI guidance](AI.md), apply [assistant.sql](server/assistant.sql) to D1 after agency19.sql before deploying. Without credentials, guidance stays disabled.


Use Node 24, npm and tar from the repository root. Run `npm ci` once on a clean checkout. The release checks below use local files and loopback only. Only the deployment probe contacts a configured service.

## Gate a candidate

```sh
npm run build
npm run restore:drill
npm run release:check
npx --no-install playwright test tests/production17.spec.js --output=.wrangler/production17
```

Before committing SDK changes, regenerate the checked-in public and demo files with `npm run platform` and review the diff. A stale public SDK fails the release check. Run the full test suite before deployment as described in the repository README.

The release check runs `npm pack --offline --ignore-scripts`, extracts the actual archive in a temporary directory, checks declared entry points, imports the browser SDK, core, tags and analytics modules without a source checkout, and runs the packaged CLI to generate a script tag. The React peer and the optional browser runtime are outside this smoke test. No registry upload, package installation or CDN deployment runs.

The gate measures gzip level 9 bytes for each standalone asset. The combined visitor.js and stylesheet budget is **21,500 bytes**. Individual ceilings in [release-sdk.mjs](tools/release-sdk.mjs) include 18,000 bytes for the visitor entry, 22,000 for the backward-compatible index.js including authoring tools, 4,600 for style.css and 4,000 for tags.js. Optional partner and TCF bundles are measured separately. These are transfer-size checks. Validate render timing and interaction latency on representative devices separately.

### Stage immutable files

The default output is `.wrangler/releases/<package version>/`. A repeat with identical files succeeds. A different build cannot replace that version in the same directory. For a different local candidate use `npm run release:check -- --output .wrangler/candidate`. Bump the version before publishing changed files.

1. Take the entire version directory, including licenses and `manifest.json`. Each asset has a raw byte count, gzip byte count and SHA-384 subresource integrity string. Preserve a trusted copy of the manifest in release records.
2. Upload under an immutable version path on the chosen CDN. For public scripts and styles serve the correct MIME type and CORS headers, disable content rewriting and cache versioned paths with `public, max-age=31536000, immutable`.
3. Pin the exact version in your site. Copy the matching manifest value into `integrity` and use `crossorigin="anonymous"` on stylesheet and module preload tags. Verify the delivered bytes against the trusted manifest. Keep the previous path available for rollback.

This directory serves standalone SDK consumers. The hosted `consent.js` loader resolves API and companion files from its own origin. Keep it on the deployment origin or the configured first-party proxy.

## Rehearse recovery

`npm run restore:drill` creates a private temporary directory, random workspace and signing keys, and a temporary SQLite database. It invokes the local server on loopback and restores a synthetic project through the workspace API. It then inserts one signed synthetic receipt, takes a SQLite backup, checks integrity, foreign keys, ownership and project history, restarts on the copy, and verifies that the API can still validate the receipt and return the same normalized configuration. Temporary files are removed on exit through normal success and error paths. The JSON result gives counts and elapsed time.

For an optional configuration rehearsal, use an offline, sanitized copy of **Download workspace configuration** on a trusted host.

```sh
npm run restore:drill -- --export /private/offline-copy.json
```

The input stays unchanged. Use a `consentui-config-1` workspace export with 1–100 projects up to 2 MiB. The drill never accepts production credentials or a live database path. It creates new IDs and initial revisions through the same API as dashboard restore. The reported receipt is always synthetic. The source and temporary databases can contain configuration text, so use encrypted local storage and check for leftover temporary files after forced termination.

**Recovery boundary.** This drill checks the recovery mechanism. It cannot prove an operator's actual backup is current, the production signing key is recoverable or D1 restoration works. Maintain independent encrypted database and signing-key backups, record their timestamps and separately rehearse the provider's database recovery in an isolated environment with outbound delivery disabled. Compare counts and historical signatures before switching traffic. Record elapsed restoration time and backup age against the operator's recovery targets.

## Probe the deployment

```sh
CONSENTUI_BASE=https://consent.example.org CONSENTUI_EXPECT_VERSION=1.9.0 npm run release:health
```

Use an HTTPS origin with no path, query or credentials. The probe requests `/api/health` and six public SDK assets concurrently. It requires a ready versioned API, HTTP 200, expected asset markers, correct MIME types and public CORS. Redirects, timeouts and version mismatches fail the check. Omit `CONSENTUI_EXPECT_VERSION` to accept any reported release version. The default per-request timeout is eight seconds. Override with `CONSENTUI_HEALTH_TIMEOUT_MS` from 100 to 30,000.

Set `CONSENTUI_RELEASE_WEBHOOK` as a secret HTTPS URL for a generic JSON receiver. Each failed run attempts one POST containing status, public origin, failed check names and elapsed milliseconds. The webhook must return a 2xx response. The command exits nonzero on probe failure, including when notification fails. No response bodies or webhook URLs are included in the report. Deduplicate ongoing alerts at the receiver. Keep independent workflow failure notifications enabled.

The [release workflow](.github/workflows/release-readiness.yml) verifies pull requests, main pushes, version tags and manual runs, then retains CDN artifacts for 14 days. Set the repository variable `CONSENTUI_BASE` to enable the separate half-hourly and manual production probe. Configure the optional version variable and webhook secret in GitHub Actions. Pull request jobs do not run that probe. Existing [site monitoring](.github/workflows/monitor.yml) exercises real consent controls separately.

On failure, inspect the named checks, confirm deployment and migration order, and rerun the probe. Restore the previous Worker or image and asset set if the rollout broke serving. Keep additive schemas and preserve newer records. Confirm health and signed choices on a test site before resuming the rollout.

## Beta release files

The Worker serves [the 1.9.0 integrity manifest](https://consentui-beta.loiu92.workers.dev/cdn/1.9.0/manifest.json). Pin files under the same version directory. The release directory is checked in so later dashboard deployments preserve these URLs. Regenerate with `node tools/release-sdk.mjs --output public/cdn` after building. The script refuses to overwrite a version with different bytes.

## 1.9 release checks

The hosted client imports the lean visitor entry. The full index keeps the builder and market exports. The manifest reports both sizes. A weekly synthetic recovery job runs on Monday at 05:09 UTC. It validates migrations, backup, restart and signed receipt verification. Keep operational backups separately and test recovery in an isolated environment before an upgrade.
