# Device QA

Use `/device/` on a real phone to check the ConsentUI SDK. Static files live in `public/device/` (`index.html`, `device.js`, `device.css`). `tools/worker-assets.mjs` copies `public/` into the Worker's static assets, so the page is served at `<PUBLIC_URL>/device/` with no Worker change. It loads the real SDK bundle from `/index.js`. Run `npm run platform` first so that file matches the current source.

## What it does

- **Real SDK, synthetic choices.** `createConsent` runs with storage key `consentui-device-qa` and policy `device-qa-1`, so a site's own `consentui` record is never read or changed.
- **Checks.**
  1. *Save + read back*: saves analytics+preferences, then confirms the choice and the stored record.
  2. *Survive reload*: saves replay+marketing, reloads the page, and confirms that a fresh SDK instance restores the choice.
  3. *Revoke*: calls `reset()`, then confirms that every purpose is denied, no choice remains and the storage record is gone.
- **Evidence.** *Download evidence JSON* writes a local file containing the OS family (`ios`/`android`/`other`), browser family, touch and standalone flags, check results, the synthetic choice, vendor ticks and times rounded to the minute. It contains no user agent string, IP, cookies, storage contents from other keys or identifiers. Nothing is uploaded.
- **No network.** The page makes no request beyond its own files and loads no vendor script.

## Physical device run

1. Open `<PUBLIC_URL>/device/` in each target browser: iOS Safari, iOS Chrome, Android Chrome and Samsung Internet. Also test a home-screen install if you support one.
2. Tap **Run all**. The page reloads once. Expect three PASS lines.
3. Close the tab, reopen the page and confirm that *Current stored state* still shows the saved choice (persistence across a cold start). Tap **3 · Revoke** again to finish.
4. Tap **Download evidence JSON** and attach the file to the QA ticket.
5. Optional: test private browsing and iOS "Block All Cookies". When storage is blocked, the SDK falls back to memory: check 1 fails on the storage assertion and check 2 fails. Record that as the expected result for that mode.

## Vendor installation validation (opt-in)

Off by default. The device page never loads vendor code and never contacts a vendor. **No live vendor validation has been done or is claimed** for these recipes. Validation needs the site owner's real credentials on their own staging property. Without those credentials, the vendor section is a checklist only, and a tick in the evidence file means "a person checked it on staging", nothing more.

For each recipe you enable (see `INTEGRATIONS.md` → Recipes), on a staging build with real IDs:

| Recipe | Before choice | Grant | Withdrawal (revoke) |
| --- | --- | --- | --- |
| `ga4` | No `collect` requests; `ga-disable-<id>` is true | `consent update analytics_storage: granted`; hits start | `analytics_storage: denied`, `ga-disable-<id>` is true, no further hits |
| `gtm` | `consent default` with all six signals denied before any tag | `consent update` plus a `consentui_change` data-layer event | All six signals denied plus a final event; tags stop firing |
| `posthog` | No `/e/` or `/s/` requests | `opt_in_capturing`; recording only with replay | `stopSessionRecording`, `opt_out_capturing`; no further requests |
| `datadog` | `trackingConsent: not-granted` at init | `setTrackingConsent("granted")`; replay only with replay | Replay stops, then `not-granted`; no further intake requests |
| `sentry` | Automatic replay off | `replay.start()` only with replay | `replay.stop({ flush: false })` sends no buffered replay, then `close()` |
| `meta` | Pixel not loaded | `fbq("consent","grant")` after load | `fbq("consent","revoke")`; no further `tr` requests |
| `clarity` | Not loaded | `consentv2` with analytics/ad signals (ads follow marketing) | Both denied, then `clarity("consent", false)` |
| `segment` | Not loaded | Loads with purpose categories; changes go to `onCategories` | `reset()`; destinations disabled through `clear` |
| `matomo` | `requireConsent` / `requireCookieConsent` pushed before the tracker | `setConsentGiven` (or the cookie variant) | `forgetConsentGiven` (or the cookie variant); no further hits |

Method: open remote DevTools (Safari Web Inspector for iOS, `chrome://inspect` for Android) on the staging site and filter the network panel by the vendor's domain. Grant, then revoke through the site's own banner, and confirm each column. Check each vendor's current consent API documentation before production (links in `INTEGRATIONS.md`). Use test credentials only. Never paste keys into the device page or the evidence file.

## Automated check

`npx playwright test tests/device.spec.js` emulates iPhone 13 and Pixel 7 viewports in Chromium against the files in `public/`. It runs all three checks, the reload, the nine-recipe list and the evidence download. It also asserts that the evidence has no user agent string and that no external request is made. The emulation is not a substitute for the physical run above.
