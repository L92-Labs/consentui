# ConsentUI for VS Code (alpha)

Commands:

- **ConsentUI: Insert install snippet** — framework-aware loader for the open file (HTML, Next/React, Vue/Nuxt, SvelteKit, Astro, Shopify).
- **ConsentUI: Review consent integration in this file** — offline static review; findings appear as diagnostics.

Settings: `consentui.project`, `consentui.base` (HTTPS origin, alpha by default).

Run from source: open this folder in VS Code and press F5. `lib.mjs` imports the checkout's `tools/`; before `vsce package`, bundle it (`npx esbuild lib.mjs --bundle --format=esm --platform=node --outfile=lib.mjs --allow-overwrite`). Nothing is published automatically. No network calls, no telemetry.
