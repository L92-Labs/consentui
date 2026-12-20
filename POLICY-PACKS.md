# Regional policy packs

A policy pack is a versioned, deterministic snapshot of the regional market catalogue (`src/regions.ts`, built to `dist/regions.js`) and the source links already listed in [MARKETS.md](MARKETS.md). Packs let a team see exactly what changed between catalogue revisions, record that a named person reviewed the change, and let CI flag any unreviewed change.

**Scope.** This is a technical review aid for regional notice routing. It is not legal advice, it does not decide whether a law applies, and an approval records no legal status. Review each market with qualified counsel and native speakers before publishing. A source link is a starting point for that review, not a summary of the law.

## What the tool does and does not do

| Does | Does not |
|---|---|
| Builds a canonical JSON pack with sorted markets, regions and sources and a `sha256` content digest | Publish, deploy or change any notice, rule or dashboard setting |
| Writes immutable, append-only pack files under `policies/packs/` | Send email, webhooks or any other message |
| Diffs two packs into a stable list of changes | Fetch source links or make any network request |
| Records a human approval bound to one pack version and digest | Approve anything from CI or without the typed confirmation phrase |
| Prints text, JSON or GitHub Actions annotations with fixed exit codes | Interpret a law or rate a market |

Sources come only from links already in `MARKETS.md`. Table rows map to markets by the region codes in the **Routing** column. Catalogue list items map by market name. Only `https` links without credentials are accepted. A market without a link is reported as a source gap.

## Workflow

```sh
npm run build                                   # refresh dist/regions.js from src/regions.ts
node tools/policy-packs.mjs check               # what changed since the last approved pack?
node tools/policy-packs.mjs snapshot --version 2026.12.2
node tools/policy-packs.mjs diff approved 2026.12.2
node tools/policy-packs.mjs approve 2026.12.2 --reviewer "Your name" \
  --confirm "approve 2026.12.2 <first 12 hex characters of the digest>"
```

1. **Change the catalogue** in `src/regions.ts` or a link in `MARKETS.md`, then build.
2. **Snapshot.** Versions are `<catalogVersion>.<n>`, for example `2026.12.2`. Each version must be newer than every existing pack. An existing version is never rewritten. If the content matches the newest pack, no file is written.
3. **Review the diff** against the last approved pack. Each change is a checklist item: added or removed markets and regions, changed names, locales or review prompts, added or removed sources, and source hosts not seen in the baseline.
4. **Approve.** A person runs `approve` locally. The command refuses to run when `CI` or `GITHUB_ACTIONS` is set, requires a reviewer name, and requires the exact phrase `approve <version> <digest12>` (the error message prints it). It writes `policies/approvals/<version>.json` with the version, content digest, reviewer, time and a fixed statement that the record is not legal advice. An approval cannot be overwritten.
5. **Publish separately.** Approval changes nothing that visitors see. Publish notices through the usual dashboard draft, staging and publish steps in [MARKETS.md](MARKETS.md).

Commit the pack and approval files with the catalogue change so the review history stays in version control.

## Checking in CI

```yaml
- run: npm run build
- run: node tools/policy-packs.mjs check --format github --summary "$GITHUB_STEP_SUMMARY"
```

| Exit | Status | Meaning |
|---|---|---|
| 0 | `approved` | The current catalogue matches the latest approved pack |
| 2 | `review-required` | The catalogue differs from the latest approved pack, or nothing is approved yet |
| 1 | `invalid` | A pack or approval file fails its digest, name or schema check, or input is malformed |

`--format github` prints one `::warning` per changed market, `::error` for invalid files and a final `::notice` with the next step. `--format json` prints a `consentui.policy-check/1` object (`status`, `approvedVersion`, `snapshotVersion`, `currentDigest`, `changes`, `errors`, `warnings`, `next`). `--summary FILE` appends the Markdown checklist to a file you name; nothing else is written by `check`.

To treat a pending review as a non-blocking signal, allow exit code 2 in the step and fail only on 1.

## Files and formats

- `tools/policy-packs.mjs` — CLI and importable functions (`buildPack`, `diffPacks`, `snapshot`, `approve`, `check`, `format`).
- `policies/packs/<version>.json` — `consentui.policy-pack/1`. The `contentDigest` covers `schema`, `catalogVersion` and `markets`, so identical content keeps the same digest across versions.
- `policies/approvals/<version>.json` — `consentui.policy-approval/1`, valid only while its digest matches the pack file.

Options: `--packs DIR`, `--approvals DIR`, `--markets FILE.json` (a `{ catalogVersion, markets }` file in place of `dist/regions.js`), `--sources FILE.md`, `--format text|json|github`, `--summary FILE`, `--at ISO` for `approve`.

`policies/packs/2026.12.1.json` is the first snapshot of catalogue 2026.12. It has no approval yet, so `check` exits 2 until a person reviews and approves it.

Tests: `npx playwright test tests/policy20.spec.js`.

## Watching official sources

`tools/policy-watch.mjs` monitors a curated allowlist of official source pages (EUR-Lex GDPR and ePrivacy, EDPB consent guidelines, CNIL, legislation.gov.uk PECR reg. 6, California CPPA, Canada OPC, Brazil ANPD) and reports when a page's text changes. It is a separate tool from policy packs and approves nothing in them. A detected change means the normalized page text differs; it says nothing about what the law requires. Review records are not legal advice and state no legal status.

```sh
node tools/policy-watch.mjs sources              # list the allowlist
node tools/policy-watch.mjs verify               # confirm each source is online on its official host (writes nothing)
node tools/policy-watch.mjs check                # compare against the last human-reviewed text
node tools/policy-watch.mjs review fr-cnil-cookies --reviewer "Your name" \
  --confirm "review fr-cnil-cookies <first 12 hex characters of the digest>"
```

- **Allowlist only.** Ids and hosts are fixed in the tool. A redirect that leaves the allowlisted hosts, a non-200 response or a page too short to monitor (for example a bot challenge) is reported as `unreachable`, never as a change.
- **Normalization.** Scripts, styles, comments and markup are dropped and whitespace collapsed before hashing, so build ids and inline timestamps do not trigger changes. Pages with other dynamic text can still need a human to dismiss noise.
- **Review is explicit.** `check` records the newest observation as pending but never moves the reviewed baseline. `review` refuses to run when `CI` or `GITHUB_ACTIONS` is set, handles one source at a time, needs a reviewer name and the exact phrase `review <id> <digest12>`, and keeps a history entry per review.
- **State.** `policies/watch/state.json` (`consentui.policy-watch/1`, override with `--state`) holds the reviewed text, digest, pending observation and history. A reviewed text that does not match its digest is rejected.

| Exit | Status | Meaning |
|---|---|---|
| 0 | `unchanged` / `online` / `reviewed` | Every checked source matches its reviewed text, or is reachable |
| 2 | `review-required` | At least one source changed or has never been reviewed |
| 3 | `unreachable` | A source could not be confirmed online on its official host |
| 1 | invalid | Unknown id, bad phrase, CI refusal or tampered state |

Options: `--format text|json|github`, `--fixtures DIR` (offline fetcher for tests), `--no-write`, `--at ISO`. Tests: `npx playwright test tests/policywatch.spec.js` (fixtures in `tests/fixtures/policy-watch/`).

Live `verify` on 2026-12-20: EDPB, CNIL, legislation.gov.uk, CPPA and OPC online. EUR-Lex answered HTTP 202 (a bot challenge) to Node `fetch`, and gov.br failed to connect from this box, so both report `unreachable` until a person confirms them by hand. The tool does not work around bot challenges.

The weekly workflow runs on the default branch once merged. It uses `check --no-write` and emits warnings for missing approvals or unavailable pages. It cannot approve a baseline. Without a reviewed state file, every reachable source is flagged as unreviewed. Keep any full-text snapshots private when redistribution rights are uncertain.
