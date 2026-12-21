# ConsentUI

[Free consent checker and debugger](https://consentui-beta.loiu92.workers.dev/checker/) · [11 integration guides](https://consentui-beta.loiu92.workers.dev/docs/integrations/) · [Regional setup](https://consentui-beta.loiu92.workers.dev/docs/markets/) · [Compare](https://consentui-beta.loiu92.workers.dev/docs/compare/)

[Search the detection directory](https://consentui-beta.loiu92.workers.dev/docs/detectors.html) · [Verify consent and server delivery](SCANNING.md#verification-in-18)

[Try the interactive playground](https://consentui-beta.loiu92.workers.dev/docs/) · [Try the Fold Press shop](https://consent-demo.loiu92.com/)

A small, self-hosted consent banner for the web. TypeScript, optional React bindings, 35 interface locales. No runtime dependencies in the core. The standalone SDK sends no telemetry.

[Try interactive banners](https://consentui-beta.loiu92.workers.dev/banners) · [Markets and analytics](INSIGHTS.md) · [Client handoff](OPERATIONS.md) · [Integrations](INTEGRATIONS.md)

[Visual builder](BUILDER.md) · [International QA](INTERNATIONAL.md) · [Monitoring](MONITORING.md) · [Tracker coverage and gaps](COVERAGE.md) · [Release checks](PRODUCTION.md)

**2.0.0-alpha.10** · [Alpha guide](V2.md) · [AI guidance](AI.md) · [Try alpha.10](https://consentui-alpha.loiu92.workers.dev/home/) · MIT · [L92 Labs](https://github.com/L92-Labs)
[Compare editions](https://consentui-beta.loiu92.workers.dev/editions) · [Use an existing CMP](TCF.md#using-a-clients-existing-cmp-in-15) · [Agency setup](AGENCY.md)

[Agent setup and MCP](AGENT-SETUP.md) · [Template gallery and API search](docs/product.html) · [Upgrade notes](PLATFORM.md#upgrading-to-19)

[Market coverage and limits](MARKETS.md) · [Integrations and CLI](DEVELOPERS.md) · [Team permissions](GOVERNANCE.md) · [Scanner and alerts](SCANNING.md) · [Public checker beta](CHECKER.md)

[Version 1.2](V1.2.md) adds a single-script install, a visitor privacy center, vendor and transfer permissions, 29 market templates, multi-page monitoring, team approvals and developer tooling. Review your actual tags, local language and legal requirements before rollout.

## Choose your setup

[Monitoring runs](https://github.com/L92-Labs/consentui/actions/workflows/monitor.yml) · [Configure checks](PLATFORM.md#monitoring) · [Readiness](https://consentui-beta.loiu92.workers.dev/api/health)


[Start here](https://consentui-beta.loiu92.workers.dev/docs/guide.html) · [Recover access](PLATFORM.md#accounts-and-domain-changes) · [Upgrade to 1.5](PLATFORM.md#15-client-workspaces-and-editions) · [Try TCF 2.3](https://consentui-beta.loiu92.workers.dev/tcf-lab.html)

- **SDK only** — Serve the banner from your site. Choices stay in the browser.
- **Hosted** — Create a workspace with a passkey and save the private recovery key. Owner sign-ins survive a same-tab refresh for up to eight hours. Manage devices in **Passkeys**. Use the recovery key to enroll again when the dashboard changes domains.
- **Self-hosted** — Run the same dashboard with SQLite or Cloudflare D1. Public signups are opt-in.

[Open the workspace](https://consentui-beta.loiu92.workers.dev/) or select **Explore a sample project** without a key. The [operator guide](PLATFORM.md) covers Docker, the SQLite API, Cloudflare, versioned notices, HMAC receipts, regional rules, tracker audits and MCP.

The previous SDK is available from the [1.2 GitHub release](https://github.com/L92-Labs/consentui/releases/tag/v1.2.0). The full source checkout also includes the dashboard and scanner.

## Install without a build tool

Open the [configuration playground](https://consentui-beta.loiu92.workers.dev/docs/), select your purposes and language, then download the JS and CSS files and copy the HTML. Serve all three from the same directory on your site. Replace the vendor disclosure, link your privacy policy and connect the callback to your services. The snippet alone does not block existing tags.

## Install from source

For the stable release, download the [1.9.0 SDK and CLI archive](https://consentui-beta.loiu92.workers.dev/downloads/consentui-1.9.0.tgz) or build it locally.

Use Node 24.10+ and npm. Run `npm ci`, then `npm run build` and `npm pack`. Install the resulting tarball in the consuming app with `npm install /path/to/consentui-2.0.0-alpha.10.tgz`. No npm release or hosted service required.

### React and Next.js

Mount one instance inside a client component near the root. Import the stylesheet once. Keep the callback stable across renders. The following example expects your own GA4 startup and cleanup functions.

```tsx
'use client'
import 'consentui/style.css'
import { ConsentUI } from 'consentui/react'
import { analyticsConsent } from 'consentui/analytics'
import { startGA4, clearGA4 } from './analytics'

const onChange = analyticsConsent({
  posthog: async () => {
    const { default: ph } = await import('posthog-js')
    return () => {
      ph.init('YOUR_PUBLIC_PROJECT_TOKEN', {
        api_host: 'https://eu.i.posthog.com',
        disable_session_recording: true,
        autocapture: false,
        capture_pageview: false,
        session_recording: { maskAllInputs: true, maskTextSelector: '*' }
      })
      return ph
    }
  },
  ga4: { measurementId: 'G-EXAMPLE', start: startGA4, clear: clearGA4 },
  onError: console.error
})

export function Privacy() {
  return <ConsentUI policyVersion="1" locale="en" privacyUrl="/privacy"
    vendors="Google Analytics and PostHog measure usage. PostHog replay also requires analytics."
    onChange={onChange} />
}
```

The adapter starts PostHog only after analytics consent. Its loader returns an initialization function so withdrawal during import cancels startup. Replay starts only when both options are selected. Revocation stops recording, opts out of capture, sets the GA disable flag and calls your GA cleanup. Use the same measurement ID in your GA loader. GA cleanup also runs on initial denial. Make startup and cleanup idempotent, stop event producers and clear cookies at the exact domains and paths you set. Verify provider behavior separately, including existing identifiers from earlier deployments.

### Plain JavaScript

```js
import { mountConsent, integrations } from 'consentui'
import 'consentui/style.css'

const consent = mountConsent({
  policyVersion: '1',
  purposes: ['analytics'],
  vendors: 'Example Analytics measures page visits.',
  privacyUrl: '/privacy',
  onChange: integrations([{
    purpose: 'analytics',
    start(signal) {
      const track = () => fetch('/pageview', { method: 'POST', signal })
      window.addEventListener('popstate', track, { signal })
    }
  }])
})
// consent.open() reopens settings. consent.destroy() stops integrations.
```

## Configuration

| Option | Behavior |
| --- | --- |
| `purposes` | Select and order `analytics`, `replay`, `preferences`, `marketing`. Defaults to analytics and replay. Omitted purposes stay off. |
| `locale` | English by default. Set `auto` for browser language matching, or pass any key from `translations`, including `zh-Hant`, `ko` and `pt-BR`. |
| `messages` | Override any built-in text, e.g. `{ title: 'Privacy choices' }`. Translate your own `vendors` string separately. |
| `position` | `left`, `center` or `right` along the bottom of the viewport. |
| `theme` | `auto`, `light` or `dark`. Override `--cu-bg`, `--cu-fg`, `--cu-line` and `--cu-accent` on `.consentui`. |
| `expiresInDays` | Defaults to 180. Choose a duration appropriate for your deployment. |
| `storageKey` | Per-origin key, default `consentui`. Use distinct keys for independent notices. |

**Global Privacy Control** forces the marketing purpose off when the browser reports the signal. Route relevant vendors through that purpose and review separate obligations for other data processing. Language selection does not select laws or jurisdictions.

### Headless API

Use this in place of the built-in banner when you already have a preference center. Run in the browser after your controls exist.

```js
import { createConsent } from 'consentui/core'

const consent = createConsent({
  policyVersion: '2026-01',
  purposes: ['analytics', 'preferences'],
  onChange(choice) {
    // Called immediately and on changes. Stop services when permission is false.
    document.documentElement.dataset.analytics = String(choice.analytics)
  }
})
document.querySelector('#accept').onclick = consent.acceptAll
document.querySelector('#reject').onclick = consent.rejectAll
```

Use `save({ preferences: true })` to replace the whole selection. Unspecified values become false. `hasChoice()` distinguishes rejection from no decision. `getChoice()` reads the current permissions. `reset()` removes the choice. `destroy()` detaches listeners and sends a final denied state without deleting stored preferences.

### Upgrading from 0.1

The 0.2 storage format records the selected purposes. Older records trigger a fresh prompt. Adding or removing a purpose also reopens the notice. Update `policyVersion` for material changes such as new vendors. TypeScript users constructing a complete `Choice` must now include `marketing` and `preferences`.

## Integration checklist

- Remove unconditional scripts, preload tags, automatic SDK startup and lazy event loaders. ConsentUI cannot intercept independent trackers.
- Start disabled. Drop pre-consent events, including identity, exceptions, replay and queued pageviews. Preserve existing URL sanitization, masking and sensitive-route exclusions.
- Supply translated vendor disclosures and an accessible privacy policy. Review legal requirements for each market. The default embed does not emit IAB signals. See the separate [TCF 2.3 preview and limitations](TCF.md).
- Choices are per origin, stored in localStorage for 180 days. Change `policyVersion` when purposes or vendors change. Unavailable storage limits choices to the current page. No server-side consent record is created.
- Run browser network and storage checks before rollout. Test refusal, partial consent, withdrawal, re-acceptance, reload and multiple tabs.

## Development

```sh
npm ci
npx playwright install --with-deps chromium --only-shell
npm test
```

Tests use intercepted requests and provider doubles. No vendor credentials needed.
Run `npm run platform` after SDK changes to refresh the static files in `docs/` and `public/`. The playground runs entirely in the browser.

## Fold Press storefront

Run `npm run shop` to build the fictional store in `dist/shop`. The shop starts all four Google consent signals denied and updates analytics storage locally. It never loads vendor tags. Open **Inspect consent** to compare blocked and allowed actions, change choices, or reset. Replay counts actions without capturing screens. The cart works regardless of consent.
