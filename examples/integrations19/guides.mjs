// Each entry references the exact source shipped with its installation page.
export const guides = [
  {
    slug: "wordpress",
    name: "WordPress",
    group: "Commerce & CMS",
    overview:
      "Use one plugin for the whole site, with the project set in Settings or managed in wp-config.php.",
    files: ["wordpress/wp-config.inc.php"],
    adapters: ["wordpress/consentui.php"],
    steps: [
      "Copy the linked plugin file into wp-content/plugins/consentui/consentui.php. Activate ConsentUI under Plugins.",
      "In Settings → ConsentUI, save the public project UUID. To manage it in code instead, merge the two definitions below into wp-config.php before loading wp-settings.php. Keep only one PHP opening tag.",
      "The constants override the saved setting. Make sure your theme calls wp_head(), then clear any page and CDN caches.",
    ],
    check:
      "Open a cached post while signed out. Check for one consent.js script and the right data-project value. Disable duplicate tag plugins.",
    reference: "https://developer.wordpress.org/plugins/plugin-basics/",
  },
  {
    slug: "woocommerce",
    name: "WooCommerce",
    group: "Commerce & CMS",
    overview:
      "Keep the cart functional while gating optional analytics on the WooCommerce Blocks add-to-cart event.",
    files: ["woocommerce/functions.inc.php", "woocommerce/cart.js"],
    adapters: ["wordpress/consentui.php"],
    steps: [
      "Follow the WordPress guide to activate the plugin and set the project in Settings → ConsentUI. Use one loader for the entire store.",
      "Put cart.js in the child theme root. Merge the hook below into its functions.php without repeating the opening PHP tag. Keep the listener ahead of the deferred ConsentUI script.",
      "Connect your consent-aware analytics handler to the window event store:cart-analytics. The example forwards no cart data and sends no network events. Disable independent pixel plugins or configure them separately.",
    ],
    check:
      "On a Blocks storefront, watch store:cart-analytics in a test session. Reject, add a product, grant analytics and add again, then withdraw and repeat. Only the middle action should emit the event. Classic cart implementations need their own event binding.",
    reference:
      "https://developer.woocommerce.com/docs/block-development/extensible-blocks/cart-and-checkout-blocks/dom-events/",
  },
  {
    slug: "gtm",
    name: "Google Tag Manager",
    group: "Tag management",
    overview:
      "Import the web tag template to set denied defaults and update consent from explicit boolean choices.",
    files: ["gtm/head.html"],
    adapters: ["gtm/events.html", "gtm/template.tpl"],
    steps: [
      "Paste events.html in the document head before the web container. Insert the loader below after the container. Remove duplicate consent bridges and loaders.",
      "Import template.tpl under Templates → Tag Templates → New → Import. Review permissions. Create a default-action tag on Consent Initialization – All Pages.",
      "Create data layer variables for consentui_analytics, consentui_marketing and consentui_preferences. Bind them to the corresponding inputs of a second tag using Update from data layer. Trigger on the custom event consentui_change.",
      "Configure consent checks on every tag. Gate session recording separately with consentui_replay. If no third-party requests are allowed before a decision, withhold the container itself and use a site-level listener instead.",
    ],
    check:
      "In Preview, verify denied defaults and subsequent updates for refusal, analytics only and withdrawal. Strings such as “true” do not count as boolean grants. Test a return visit before publishing.",
    reference:
      "https://developers.google.com/tag-platform/tag-manager/templates/consent-apis",
  },
  {
    slug: "nextjs",
    name: "Next.js",
    group: "Frameworks",
    overview:
      "Install the App Router component once in the root layout and keep optional tags off throughout hydration.",
    files: ["nextjs/layout.tsx"],
    adapters: ["next/ConsentUI.tsx"],
    steps: [
      "Copy the linked component into app/ConsentUI.tsx. Use src/app if that is where your routes live.",
      "Merge the import and component below into app/layout.tsx. Keep your existing language, providers, metadata and children.",
      "The adapter uses next/script afterInteractive. Pass src for a self-hosted loader or nonce for a CSP nonce. Keep the component outside route-specific pages.",
    ],
    check:
      "Navigate between routes without refreshing. Verify one loader remains and test a fresh direct visit to a nested route. Analytics must stay off while hydration is pending.",
    reference: "https://nextjs.org/docs/app/api-reference/components/script",
  },
  {
    slug: "nuxt",
    name: "Nuxt",
    group: "Frameworks",
    overview:
      "Provide one shared consent instance with the Nuxt client plugin and public runtime configuration.",
    files: ["nuxt/nuxt.config.ts"],
    adapters: ["nuxt/consentui.client.js", "nuxt/package.json"],
    steps: [
      "From your Nuxt project run npm install /absolute/path/to/consentui/integrations/nuxt using your local checkout. Keep that dependency available during builds.",
      "Copy consentui.client.js into the plugins/ directory under your Nuxt source directory. Merge the public values below into nuxt.config.ts.",
      "For a custom button, capture const { $consentui } = useNuxtApp() in client setup. Await $consentui before calling the instance’s open() method. Show an error and keep optional tags disabled on failure.",
    ],
    check:
      "Check the HTML response for accidental tracker scripts. After hydration, verify one consent.js request across several client navigations.",
    reference: "https://nuxt.com/docs/3.x/migration/plugins-and-middleware",
  },
  {
    slug: "shopify",
    name: "Shopify",
    group: "Commerce & CMS",
    overview:
      "Render a storefront notice from a Liquid snippet in your theme layout.",
    files: ["shopify/theme-head.liquid"],
    adapters: ["shopify/consentui.liquid"],
    steps: [
      "Duplicate the theme for testing. Copy the linked Liquid file into snippets/consentui.liquid.",
      "Insert the render call inside the head of layout/theme.liquid. Keep any ConsentUI app embed disabled when using the snippet.",
      "Check the storefront origin registered in ConsentUI. The snippet alone does not control Shopify customer privacy APIs, sandboxed pixels or hosted checkout. Configure those separately.",
    ],
    check:
      "Preview product and cart pages on the configured storefront origin. Confirm refusal persists across both pages before publishing the theme.",
    reference:
      "https://shopify.dev/docs/storefronts/themes/architecture/layouts",
  },
  {
    slug: "webflow",
    name: "Webflow",
    group: "Commerce & CMS",
    overview:
      "Add a single hosted consent notice to every published page using site-wide custom code.",
    files: ["webflow/head.html"],
    adapters: ["webflow/snippet.html"],
    steps: [
      "Open Site settings → Custom code for a project that supports head code.",
      "Paste the snippet below into Head code and save. Remove duplicate page-level snippets and disable integrations that load optional tags automatically.",
      "Publish to a configured staging origin. Use a separate ConsentUI project when the live hostname differs.",
    ],
    check:
      "Visit the published URL outside the Designer. Check one notice on the home page and a CMS detail page. Verify an analytics-only choice leaves marketing disabled.",
    reference:
      "https://help.webflow.com/hc/en-us/articles/33961357265299-Custom-code-in-head-and-body-tags",
  },
  {
    slug: "magento",
    name: "Magento",
    group: "Commerce & CMS",
    overview:
      "Add a storefront block to an Adobe Commerce or Magento Open Source theme using layout XML and a PHTML template.",
    files: [
      "magento/Magento_Theme/layout/default.xml",
      "magento/Magento_Theme/templates/consentui.phtml",
    ],
    steps: [
      "Start in app/design/frontend/Vendor/Theme for a storefront using Magento layout XML. Use the Magento_Theme paths below relative to that directory.",
      "Merge the referenceContainer into the body of an existing default.xml or create the file as shown. Save the PHTML template separately. Confirm the theme defines after.body.start.",
      "Allow the loader origin in script-src, style-src and connect-src through your store CSP configuration. Keep optional tracking disabled in the head. Run your normal theme deployment and clear layout and full-page caches.",
    ],
    check:
      "Visit a cached product page, cart and checkout. Inspect the console for CSP blocks. Handle payment pages and headless storefronts separately if they use a different layout.",
    reference:
      "https://developer.adobe.com/commerce/frontend-core/guide/layouts/practice",
    extra:
      "https://developer.adobe.com/commerce/php/development/security/content-security-policies",
  },
  {
    slug: "prestashop",
    name: "PrestaShop",
    group: "Commerce & CMS",
    overview:
      "Place the loader in a shared Smarty head template while keeping your parent theme untouched.",
    files: ["prestashop/head-fragment.tpl"],
    steps: [
      "In a staging shop identify the active theme’s shared head template. In Classic-based shops look for templates/_partials/head.tpl.",
      "Use the corresponding child theme override. Insert the snippet once inside a rendered head block while preserving existing parent content and hooks. Do not replace the entire template with the snippet.",
      "Clear the Smarty cache and check any script combining or deferral settings. For multistore setups use the public project for each storefront origin.",
    ],
    check:
      "Inspect the rendered page source across product, cart and order pages. Confirm the loader appears once and refusal prevents optional modules from sending data.",
    reference:
      "https://devdocs.prestashop-project.org/9/themes/reference/template-inheritance/parent-child-feature/",
  },
  {
    slug: "astro",
    name: "Astro",
    group: "Frameworks",
    overview:
      "Use a shared Astro layout to emit a deferred script without bundling the hosted loader.",
    files: ["astro/Layout.astro"],
    adapters: ["astro/ConsentUI.astro"],
    steps: [
      "Copy ConsentUI.astro into src/layouts next to your shared layout.",
      "Merge the import and component into the layout below. Retain your existing head and slot content. The component uses is:inline to preserve the loader URL.",
      "Use the same layout across the routes sharing this project. Pass src or nonce to the adapter if needed.",
    ],
    check:
      "Inspect a production build. Visit two routes and verify one active notice after navigation. If using client routing, check that a saved refusal survives transitions.",
    reference: "https://docs.astro.build/en/reference/directives-reference/",
  },
  {
    slug: "sveltekit",
    name: "SvelteKit",
    group: "Frameworks",
    overview:
      "Mount the Svelte consent component in a persistent root layout with a built-in privacy settings button.",
    files: ["sveltekit/+layout.svelte"],
    adapters: ["sveltekit/ConsentUI.svelte", "svelte/package.json"],
    steps: [
      "Run npm install /absolute/path/to/consentui/integrations/svelte from your app using a local checkout. Keep that dependency available during builds.",
      "Copy ConsentUI.svelte into src/lib. Merge the example into src/routes/+layout.svelte for Svelte 5. For Svelte 4 keep your slot in place of children and omit the $props line.",
      "The adapter initializes in the browser. Leave the button reachable across routes so visitors can withdraw permission.",
    ],
    check:
      "Verify the button stays disabled until initialization and opens preferences on click. Block consent.js in staging and confirm the unavailable message appears without optional tags starting.",
    reference: "https://svelte.dev/docs/kit/routing",
  },
];
