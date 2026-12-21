# Consent Replay (2.0 alpha.3)

Every **observed** checker result row carries `replay`: a privacy-minimal
timeline of one simulated visit. Unobserved rows carry no replay, like every
other evidence field.

```
replay: { version: 1, mode: "simulation", clock: "relative-ms", truncated, events[] }
```

`t` is milliseconds since the browser context opened, rounded to 100 ms and
monotonic. Each row holds at most 200 events (`truncated: true` past that).

| kind | fields | basis |
|---|---|---|
| `request` | `vendor` (catalog name), `resource` (`script/xhr/fetch/ping/image/other`), `outcome` | `observed` |
| `action` | `action` (`load/accept/reject/partial/reopen/withdraw/reload`), `applied` | `simulated` |
| `signal` | `signal` (`google-default/google-update/google-gcs/gpc`), `states` or `gcs` | `observed`, `gpc` = `simulated` |
| `storage` | `checkpoint`, `stores`, `added`, `removed`, `unrecognized` per `cookie/localStorage/sessionStorage/indexedDB` | `inferred` |

## Meaning

- **Simulation.** The whole visit runs in an isolated browser with no network.
  Actions are the checker's clicks, not a real visitor's.
- **Request outcomes.** An `attempted` request was blocked or did not complete.
  A `delivered` response reached the isolated browser. The checker may fetch
  allowed resources from remote servers, including vendors, or reuse a cached copy.
  Neither outcome confirms whether the vendor recorded an event.
- **Timing.** Action timestamps mark the start of the interaction. Default and
  update timestamps show when commands were sampled at a checkpoint.
- **Observed vs inferred.** Requests and Consent Mode commands are observed.
  Storage vendors are inferred from catalog key prefixes.

## Additional observations

Alpha.7 adds optional `observations` beside `replay`. The [Inspector guide](CHECKER.md#reading-the-evidence-panel) describes the available lifecycle hints, field categories and timing limits. The page clock measures command pushes and selected resource start times. Replay samples consent at checkpoints on a different clock. Never sort the two series together. Location-specific defaults require independent verification.

## Privacy

Kept: catalog vendor names, fixed labels, `G1xx` gcs values, counts.
Never kept: URLs, hosts, paths, query values, cookie or storage values, raw
key names, unknown vendor names. IndexedDB uses only `indexedDB.databases()`
names, matched against the catalog. Databases are never opened. A missing API
or a call slower than 500 ms gives an empty list.

## Report

`docs/checker-report.js` renders the timeline in each scenario panel. Expand any event to inspect the requests, signals and storage changes grouped between simulated actions. Timing alone cannot prove causation. Filter
buttons (`aria-pressed`) toggle each kind, and a polite live region reports
how many events are shown. Basis badges use text as well as style: dashed for
inferred, italic for simulated. Unknown kinds or labels are dropped.

Tests: `tests/check-replay.spec.js` (local fixtures only).
