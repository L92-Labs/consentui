# ConsentUI


[Try the interactive playground](https://l92-labs.github.io/consentui/) · [Try the Fold Press shop](https://consent-demo.loiu92.com/)

A small, self-hosted consent banner for the web. TypeScript, optional React bindings, English and French. No runtime dependencies in the core. No telemetry.

**Preview 0.1.0** · MIT · [L92 Labs](https://github.com/L92-Labs)

## Try it locally

Use Node 22+ and npm. Run `npm ci`, then `npm run build` and `npm pack`. Install the resulting tarball in the consuming app with `npm install /path/to/consentui-0.1.0.tgz`. No npm release or hosted service required.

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

## Integration checklist

- Remove unconditional scripts, preload tags, automatic SDK startup and lazy event loaders. ConsentUI cannot intercept independent trackers.
- Start disabled. Drop pre-consent events, including identity, exceptions, replay and queued pageviews. Preserve existing URL sanitization, masking and sensitive-route exclusions.
- Supply translated vendor disclosures and an accessible privacy policy. Review legal requirements for each market. This package does not certify compliance or implement IAB TCF.
- Choices are per origin, stored in localStorage for 180 days. Change `policyVersion` when purposes or vendors change. Unavailable storage limits choices to the current page. No server-side consent record is created.
- Run browser network and storage checks before rollout. Test refusal, partial consent, withdrawal, re-acceptance, reload and multiple tabs.

## Development

```sh
npm ci
npx playwright install --with-deps chromium --only-shell
npm test
```

Tests use intercepted requests and provider doubles. No vendor credentials needed.
Run `npm run demo` after SDK changes to refresh the static files in `docs/`. The playground runs entirely in the browser.

## Fold Press storefront

Run `npm run shop` to build the fictional store in `dist/shop`. The shop starts all four Google consent signals denied and updates analytics storage locally. It never loads vendor tags. Open **Inspect consent** to compare blocked and allowed actions, change choices, or reset. Replay counts actions without capturing screens. The cart works regardless of consent.
