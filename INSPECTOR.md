# Multi-page consent inspector (operator only)

`tools/inspect-pages.mjs` checks consent across pages of a site **you own and operate**.
It runs locally. It reuses the hosted checker's safeguards, and it scans nothing
until you approve the host by name.

```sh
node tools/inspect-pages.mjs --site https://example.com --approve example.com \
  [--limit 10|50|100] [--sitemap https://example.com/sitemap.xml] \
  [--pages pages.txt] [--out report.json] [--dry-run]
```

- `--approve` must match the site hostname exactly. If it is missing or does not match, the tool exits with code 64.
- `--limit` accepts only 10, 50 or 100. The default is 10.
- `--dry-run` lists the pages it found and their templates without opening a browser.
- `--pages` takes a newline list instead of the sitemap. The same-origin filter still applies.
- `--out` refuses to overwrite a file and writes it with mode 0600.

Exit codes: 0 no findings, 2 findings or unavailable pages, 64 usage error.

## Safeguards (reused, unchanged)

- All reads go through `server/check-node.mjs` `read`. It accepts public unicast addresses only, connects to one resolved address, keeps TLS verification and never follows redirects.
- Each page URL passes `target()`: HTTPS only, no port, no credentials, no internal TLDs. Discovery keeps same-origin pages only. Other hosts in a sitemap or sitemap index are dropped and never fetched.
- The sitemap is capped at 5 MB, and at most 5 child sitemaps are read from one index level.
- Pages run one at a time through `inspectSite`, with its request and byte budgets and its isolated browser that has no network access. Each page has a 90 s timeout, and the whole run stops after 30 minutes.

## What it reports (`consentui-inspect-pages/1`)

| Field | Meaning |
|---|---|
| `pages[].google` | Signals consistent with `basic` (first load observed, pings only after acceptance) or `advanced` (all captured first-load or refusal pings read G100). Legacy `leak` flags an indicated ad or analytics grant for verification. `missing` means insufficient evidence. `none` means no relevant signals detected. |
| `pages[].preConsentVendors` | Vendors seen in requests or storage before any choice, after the scroll. |
| `pages[].afterScroll` | The first desktop visit records request matches, attempts to scroll to the bottom, then watches for 900 ms. Only vendors first seen after confirmed movement appear here. |
| `pages[].choices` | Whether the reject and accept journeys were observed. |
| `pages[].drift` | How this page differs from the most common consent fingerprint of its template. |
| `templates[]` | Template key (`/blog/:slug`, `/p/:id`), page count and the URLs that drift from it. |
| `pages[].remediation[]` | Follow-up checks for unexpected signals, other service matches, missing controls and template differences. Denied pings alone generate an informational note. |

## Limits

- Pages that share their first path segment are grouped as one template. This is a heuristic.
- The before-consent evidence includes the scroll. A new match after scrolling may also be caused by a timer. No movement means no scroll-specific evidence.
- `advanced` versus `basic` is inferred from observed request timing and decoded storage hints. A request does not prove identity, delivery or tag configuration. See [evidence rules and references](CHECKER.md#google-evidence-and-verification).

Tests: `npx playwright test tests/inspect-pages.spec.js`. They use fixtures only and make no network calls. One test proves the scroll evidence: the same fixture without the scroll wrapper is not flagged.
