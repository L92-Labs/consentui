# ConsentUI integrations

[Browse 11 installation guides](https://consentui-beta.loiu92.workers.dev/docs/integrations/) · [Example files](examples/integrations19/)

| Platform | Install and check |
| --- | --- |
| [WordPress](docs/integrations/wordpress.html) | Plugin settings or a configuration constant |
| [WooCommerce](docs/integrations/woocommerce.html) | WordPress plugin plus an opt-in Blocks cart event |
| [Google Tag Manager](docs/integrations/gtm.html) | Template, denied defaults and event mapping |
| [Next.js](docs/integrations/nextjs.html) | App Router root layout |
| [Nuxt](docs/integrations/nuxt.html) | Client plugin and public runtime config |
| [Shopify](docs/integrations/shopify.html) | Liquid storefront snippet |
| [Webflow](docs/integrations/webflow.html) | Site-wide head code |
| [Magento](docs/integrations/magento.html) | Magento 2 layout XML and PHTML |
| [PrestaShop](docs/integrations/prestashop.html) | Child theme head template |
| [Astro](docs/integrations/astro.html) | Shared layout component |
| [SvelteKit](docs/integrations/sveltekit.html) | Root layout and privacy settings button |

The guide editor replaces the public UUID in the example locally. It never requests workspace credentials. Examples are source files for staging. Test the rendered storefront and separately verify third-party checkout, pixels and tag managers. To update the guides, edit the examples and metadata under `examples/integrations19/`, then run `node examples/integrations19/build.mjs`. Add `--check` to verify the committed pages without changing them.

Replace `YOUR_PROJECT_UUID` with your project ID. Configure the website origin in ConsentUI. Install exactly one loader per page:

```html
<script defer src="https://consentui-beta.loiu92.workers.dev/consent.js" data-project="YOUR_PROJECT_UUID"></script>
```

The loader fetches `/center.js`, `/client.js`, `/style.css`, `/index.js` and `/tags.js` from its own origin. `window.ConsentUI.ready` resolves to an instance with `open()` and `destroy()`. The `consentui:change` event contains the choice directly in `event.detail` (`analytics`, `marketing`, `replay`, `preferences`). Listen before loading the script to avoid missing an initial event. Gate optional tags until their purpose is granted; a consent banner alone does not stop tags.

## Site builders

- **WordPress:** copy `integrations/wordpress` to `wp-content/plugins/consentui`, activate ConsentUI in Plugins and enter the UUID in **Settings → ConsentUI**. A `CONSENTUI_PROJECT` constant in `wp-config.php` overrides the setting. For self-hosting define `CONSENTUI_SRC` as an HTTPS URL ending in `/consent.js` at the origin root. Clear the page cache after changes.
- **Shopify:** copy `integrations/shopify/consentui.liquid` into a theme snippet, and add `{% render 'consentui', project: 'YOUR_PROJECT_UUID' %}` inside the head of `layout/theme.liquid`. For an existing theme app extension, you can instead copy `integrations/shopify/blocks/consentui.liquid` into its blocks directory, deploy the extension, enable the ConsentUI app embed and enter the UUID. Publish the theme after testing. Coordinate with Shopify's own privacy settings and pixel sandbox.
- **Webflow:** paste `integrations/webflow/snippet.html` into site-wide head custom code, replace the UUID, and publish.
- **Framer:** paste `integrations/framer/snippet.html` into site custom code in the head, replace the UUID, and publish.
- **Cloudflare Zaraz:** add `integrations/zaraz/snippet.html` as a custom HTML tool triggered on page load, replacing the UUID. Verify custom HTML execution and timing in your Zaraz configuration. For earliest consent defaults, place the bridge and loader directly in the head.
- **Google Tag Manager:** put `integrations/gtm/consent-bridge.html` in the page head before the GTM container and the ConsentUI loader. It defaults Google consent to denied and updates it on choices; `consentui_change` and four boolean variables are also pushed to the data layer. Set consent requirements on your tags. Replay has its own data-layer variable and must be gated separately. Do not place the default after tags fire.

### Google Tag Manager custom template

Choose this route **instead of** the consent-bridge snippet if GTM manages consent defaults. Keep tags outside GTM disabled independently.

1. Install `integrations/gtm/events.html` before the container and the ConsentUI loader. The event listener sends boolean choices only.
2. In a web container, open Templates → Tag Templates → New → Import. Import `integrations/gtm/template.tpl`. Review the write permissions for the five storage and advertising signals.
3. Create one tag with the default action on **Consent Initialization – All Pages**. This sets all five signals to denied.
4. Create three Data Layer Variables named for the keys `consentui_analytics`, `consentui_marketing` and `consentui_preferences`. Make a second tag with **Update from data layer** and bind each input directly to its corresponding variable. Fire on the custom event `consentui_change`. Strings such as `"true"` are denied. Gate replay separately with `consentui_replay`.
5. In Preview, check first visit, stored choice, refusal and withdrawal before publishing. Configure consent checks for every tag. If you require zero requests before consent, also gate loading of the vendor scripts.

## Frameworks

These are source examples. Copy the component into your app and mount once in a persistent layout. Use a public project UUID only. Optional tags must remain off during hydration and when the loader fails.

- **Next.js** — copy `integrations/next/ConsentUI.tsx`, import the default component in the root layout and render `<ConsentUI project="YOUR_PROJECT_UUID" />` in the body. It uses Next Script after hydration. Pass `nonce` and `src` as needed.
- **Astro** — copy `integrations/astro/ConsentUI.astro`, import it in the shared layout and use `<ConsentUI project="YOUR_PROJECT_UUID" />` in the head. Pass `nonce` and `src` as needed. For client routing keep one project across transitions.
- **SvelteKit** — install the local `integrations/svelte` package, copy `integrations/sveltekit/ConsentUI.svelte`, import and render `<ConsentUI project="YOUR_PROJECT_UUID" label="Privacy settings" />` in the root `+layout.svelte`. The button reopens the notice after initialization.
- **Nuxt** — install the local `integrations/nuxt` package and copy `integrations/nuxt/consentui.client.js` into the app's plugins directory. Add `runtimeConfig: { public: { consentuiProject: "YOUR_PROJECT_UUID", consentuiSrc: "" } }` in Nuxt config. In a client component capture `const { $consentui } = useNuxtApp()` during setup. In the settings button handler call `(await $consentui).open()` and handle errors. The composable below also works without this plugin.


Install the desired local package from this repository (or publish it to your registry), for example `npm install ./integrations/vue`. Each package has its own peer dependencies. Set a UUID and optionally a loader URL as the second argument. Do not install another snippet on the same page with a different project or URL. The composables remove their listeners on unmount but leave the shared page-level consent instance alive.

**Vue 3 / Nuxt 3+** (call from component setup; Nuxt runs the lifecycle on the client):

```js
import { useConsentUI } from '@consentui/vue'; // use @consentui/nuxt in Nuxt
const { choice, instance, error, open } = useConsentUI('YOUR_PROJECT_UUID');
```

**Svelte 4+:**

```js
import { useConsentUI } from '@consentui/svelte';
const { choice, instance, error, open } = useConsentUI('YOUR_PROJECT_UUID');
```

The Svelte values are stores. Call from component initialization. Vue values are refs. Errors contain script-load or initialization failures.

**Angular 16+:**

```js
import { provideConsentUI, ConsentUIService } from '@consentui/angular';
// Add provideConsentUI({ project: 'YOUR_PROJECT_UUID' }) to application providers.
// Inject ConsentUIService; subscribe to choice, await ready, or call open().
```

## First-party proxy

Deploy `integrations/proxy/worker.js` on a dedicated first-party hostname such as `consent.example.com` and point the snippet or framework loader URL at `https://consent.example.com/consent.js`. The proxy forwards the public API and asset paths at the hostname root, preserving request method, body, and Origin. Configure the actual website origin in ConsentUI; the proxy hostname is not the website origin. Allow the hostname in your CSP, including script, style, and connect directives. Test CORS, receipt submission, caching, and upstream availability in your deployment. The upstream remains responsible for policy and receipts.

## Server-side event forwarding

Copy `integrations/server/forward.mjs` into a server with web-standard fetch and AbortSignal.timeout. For a best-effort notification, send the unmodified `event.detail` from `consentui:receipt` to a rate-limited same-origin endpoint. Limit request sizes. Keep all configuration server-side and restrict the endpoint to your own application. Use a project grant scoped to `receipts:read`.

```js
import { forwardReceipt } from "./forward.mjs";

await forwardReceipt({
  origin: process.env.CONSENTUI_ORIGIN,
  project: process.env.CONSENTUI_PROJECT,
  token: process.env.CONSENTUI_READ_TOKEN,
  webhook: process.env.PRIVATE_WEBHOOK_URL,
  receipt: await request.json(),
});
```

The helper matches both payload and signature to a verified receipt among the latest 100 for that project, up to five minutes old. It posts project, revision, timestamp, outcome and withdrawal flag over HTTPS. The receiver must deduplicate by `Idempotency-Key`. Keep the destination private and trusted. The helper rejects redirects and throws on failure. No retries or durable queue are included. For high volume or guaranteed delivery, poll the receipts API with its `before` cursor and store a checkpoint instead.

A receipt can be replayed. It does not prove visitor identity, current permissions or permission to send analytics. Use these notifications for operational reporting only. Never put a grant in client code.

## Integration SDK (`src/integrations.ts`)

The registry starts vendor integrations after opt-in and tears them down on revocation. It makes no network requests itself. Host callbacks and vendor methods can send requests or write cookies. Initialize vendors with tracking and replay disabled. Check `signal.aborted` after each asynchronous step in `load`, before initializing or enabling a vendor.

```ts
import { createConsent } from "consentui";
import { createIntegrations, posthog, ga4 } from "consentui/integrations"; // export path wired by the package

const sdk = createIntegrations({
  onError: (error, id) => console.warn(id, error),
  onState: ({ id, state }) => console.debug(id, state),
});
sdk.register(
  ga4({
    measurementId: "G-XXXXXXX",
    gtag: () => window.gtag,
    load: () => loadGtagScript(), // your code; runs only after analytics opt-in
  }),
);
sdk.register(
  posthog({
    load: async ({ signal }) => {
      const { default: ph } = await import("posthog-js");
      if (signal.aborted) throw signal.reason; // consent withdrawn while importing
      ph.init(KEY, { opt_out_capturing_by_default: true, disable_session_recording: true });
      return ph;
    },
  }),
);
const consent = createConsent({
  policyVersion: "2026-12",
  purposes: ["analytics", "replay", "marketing"],
  onChange: (choice, grants) => void sdk.apply(choice, grants),
});
```

### Registry

| Member | Behaviour |
| --- | --- |
| `register(integration)` | Validates the id (unique, 1–64 characters, starts with a letter or digit, allows `A-Z a-z 0-9 . _ -`) and returns an unregister function. Starts immediately if the current choice already allows it. |
| `apply(choice, grants?)` | Starts, updates or tears down every integration. Resolves when the transitions settle. Signature matches `createConsent({ onChange })`. |
| `unregister(id)` | Tears down with reason `"unregistered"` and removes the integration. |
| `state(id)` / `states()` | `idle`, `starting`, `active`, `stopping` or `failed`. |
| `subscribe(listener)` | State events `{ id, state, error? }`. Returns an unsubscribe function. |
| `settled()` | Resolves after all queued transitions. |
| `destroy()` | Tears everything down with reason `"destroyed"` and refuses later registrations. |

An `Integration` is `{ id, purposes, match?, vendor?, start(ctx), update?(ctx) }`:

- **Purpose-aware opt-in.** `purposes` lists the purposes the integration needs. With `match: "all"` (the default) every purpose must be granted; with `"any"`, one is enough. An empty list never starts.
- **Vendor grants.** `grants[vendor ?? id] === false` blocks that integration alone, even when its purposes are granted.
- **Start and teardown.** `start(ctx)` may be async and can return a teardown `(reason) => void | Promise<void>`. `ctx` holds `{ id, choice, grants, signal }`.
- **Revocation.** Withdrawal aborts `signal` immediately. If any purpose is withdrawn during startup, the registry discards that pending choice, runs teardown when startup settles and retries if the remaining choice permits it. Recipes check the signal before granting consent or starting replay. Custom integrations must check the signal themselves.
- **Async state changes.** Transitions are serialized per integration, so a grant, revoke and grant in quick succession ends in exactly one active instance. `update(ctx)` runs while active whenever the choice or grants change, for example when replay is toggled.
- **Failures.** A failed start or update reports `onError` and sets the state to `failed`. A failed update also triggers teardown. Recipes attempt vendor cleanup and `clear("failed")` after a failed load, grant or update. The next eligible `apply()` retries. Custom starts must clean up partial work before throwing. Cleanup can fail, so monitor `onError` and handle any vendor state the SDK cannot reset.

### Recipes

Each recipe returns an `Integration`. They accept `id`, `vendor`, `purposes`, `match`, and `clear(reason)` for extra host cleanup such as deleting first-party cookies. Every vendor function is a host getter or a host `load` result, so the recipe cannot fetch anything on its own.

| Recipe | Default purposes | On opt-in / update | On revocation |
| --- | --- | --- | --- |
| `ga4({ measurementId, gtag, load?, flags? })` | analytics | `ga-disable-<id> = true` during `load`, then `false` and `gtag("consent","update",{analytics_storage:"granted"})` | `analytics_storage: "denied"`, `ga-disable-<id> = true` |
| `gtm({ gtag, dataLayer?, load?, event? })` | analytics, marketing or preferences (`any`) | `gtag("consent","update", googleConsentState(choice))` and a `consentui_change` data-layer event with four booleans | All six signals denied, plus a final event |
| `posthog({ load })` | analytics | `opt_in_capturing()`. Recording runs only while replay is also granted | `stopSessionRecording()`, `opt_out_capturing()` |
| `datadog({ load })` (RUM) | analytics | `setTrackingConsent("granted")`. Replay recording follows the replay purpose | Replay stops, then `setTrackingConsent("not-granted")` |
| `sentry({ load })` | analytics (override as needed) | Optional `replay.start()` / `replay.stop({ flush: false })` follow replay | Replay stops, then `close()` |
| `meta({ fbq, load? })` | marketing | `load`, then `fbq("consent","grant")` | `fbq("consent","revoke")` |
| `clarity({ clarity, load? })` | analytics | `clarity("consentv2",{analytics_Storage, ad_Storage})`, where the ads signal follows marketing | Both denied, then `clarity("consent", false)` |
| `segment({ load(ctx, categories), onCategories? })` | analytics or marketing (`any`) | The host loads with the purpose categories, for example to filter destinations. Later changes go to `onCategories` | `reset()` |
| `matomo({ paq, load?, mode? })` | analytics | `load`, then `setConsentGiven` (or `rememberCookieConsentGiven` in `mode: "cookies"`) | `forgetConsentGiven` / `forgetCookieConsentGiven` |

Helpers: `googleConsentDefaults()` returns all six Google signals denied; push them with `gtag("consent","default", …)` before any Google tag. `matomoDefaults(mode)` returns the `requireConsent` or `requireCookieConsent` command to push before the tracker. `allows(integration, choice, grants)` exposes the eligibility rule.

Use a fresh recipe for each registry. Await `unregister()` before replacing it. A recipe cannot undo requests or stop a script loaded separately. For Segment, configure destination filtering in `load` and `onCategories`, and use `clear` to disable destinations on withdrawal. Keep vendor scripts out of the page until `load` runs, and check each vendor's consent API against its current documentation before production. Tests: `npx playwright test tests/integrations20.spec.js` runs the whole lifecycle against mock callbacks and asserts that the browser makes zero requests.

### Check the vendor configuration before enabling a recipe

- [Sentry Replay session controls](https://docs.sentry.io/platforms/javascript/session-replay/understanding-sessions/) document how to stop without sending buffered events. Use a version supporting `flush: false` and keep automatic replay off. The host wrapper must forward the options to the SDK.
- [Datadog RUM tracking consent](https://docs.datadoghq.com/real_user_monitoring/application_monitoring/browser/advanced_configuration/?tab=npm) covers the initial tracking state. Keep automatic replay off when analytics and replay have separate grants.
- [Clarity Consent V2](https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-consent-api-v2) describes the analytics and advertising signals. Test both when marketing permission changes independently.
- [Matomo consent controls](https://developer.matomo.org/guides/tracking-consent) distinguish tracking and cookie consent. Choose the appropriate mode before loading the tracker.
