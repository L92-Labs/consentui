# ConsentUI integrations

Replace `YOUR_PROJECT_UUID` with your project ID. Configure the website origin in ConsentUI. Install exactly one loader per page:

```html
<script defer src="https://consentui-beta.loiu92.workers.dev/consent.js" data-project="YOUR_PROJECT_UUID"></script>
```

The loader fetches `/center.js`, `/client.js`, `/style.css`, `/index.js` and `/tags.js` from its own origin. `window.ConsentUI.ready` resolves to an instance with `open()` and `destroy()`. The `consentui:change` event contains the choice directly in `event.detail` (`analytics`, `marketing`, `replay`, `preferences`). Listen before loading the script to avoid missing an initial event. Gate optional tags until their purpose is granted; a consent banner alone does not stop tags.

## Site builders

- **WordPress:** copy `integrations/wordpress` to `wp-content/plugins/consentui`, define `CONSENTUI_PROJECT` in `wp-config.php`, then activate ConsentUI in Plugins.
- **Shopify:** copy `integrations/shopify/consentui.liquid` into a theme snippet, set the UUID, and add `{% render 'consentui' %}` inside the head of `layout/theme.liquid`. Publish the theme after testing. Coordinate with Shopify's own privacy settings and pixel sandbox.
- **Webflow:** paste `integrations/webflow/snippet.html` into site-wide head custom code, replace the UUID, and publish.
- **Framer:** paste `integrations/framer/snippet.html` into site custom code in the head, replace the UUID, and publish.
- **Cloudflare Zaraz:** add `integrations/zaraz/snippet.html` as a custom HTML tool triggered on page load, replacing the UUID. Verify custom HTML execution and timing in your Zaraz configuration. For earliest consent defaults, place the bridge and loader directly in the head.
- **Google Tag Manager:** put `integrations/gtm/consent-bridge.html` in the page head before the GTM container and the ConsentUI loader. It defaults Google consent to denied and updates it on choices; `consentui_change` and four boolean variables are also pushed to the data layer. Set consent requirements on your tags. Replay has its own data-layer variable and must be gated separately. Do not place the default after tags fire.

## Frameworks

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
