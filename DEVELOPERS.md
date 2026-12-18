# Developer integration

Run `npm run setup -- --project PROJECT_ID` to print a connected HTML snippet. Add `--base https://your-consentui-host` for a different deployment or `--output consentui-snippet.html` to create a new file. Existing files are never overwritten. Without `--project`, an interactive terminal prompts for it. Load optional integrations only when the callback grants their purposes, and stop them when consent is withdrawn.

Recipes for React, Next.js, Astro and HTML are in `examples/frameworks/`. Replace the project ID and service URL with your own. The universal loader needs consent.js, client.js, tags.js, index.js, center.js and style.css. [Setup and permission details](V1.2.md).

Use the composite action in a workflow after checkout:

```yaml
- uses: L92-Labs/consentui@v1.2.0
  with:
    site: https://example.com
    project: ${{ vars.CONSENTUI_PROJECT }}
    monitor-key: ${{ secrets.CONSENTUI_MONITOR_KEY }}
```

The action installs locked dependencies and Chromium, then runs the monitor. It suppresses upload credentials on pull request events. Do not use `pull_request_target` to run untrusted code with secrets.

The MCP server exposes `list_markets` and `cookie_declaration` in addition to its audit tools. Declarations are known vendor signatures, not a complete inventory; verify them against the site.

## Connected tags

Use **Install** in the workspace. Public IDs are embedded in the generated snippet. Never enter account secrets. Remove existing scripts, preloads, automatic tracking and competing consent handlers before testing.

| Integration | Required choices | Configuration |
|---|---|---|
| GA4 | Analytics | Measurement ID. Google ad signals stay denied. |
| PostHog | Analytics, plus replay for recordings | Project token, US or EU, optional recording switch. |
| Google Tag Manager | All four by default in the SDK | The wizard requires confirmation of a dedicated, audited analytics-only container. A container can run arbitrary tags. Verify each trigger. |
| Meta Pixel | Marketing | Pixel ID. Map sale and sharing flows carefully. |
| Microsoft Clarity | Analytics and replay | Project ID. Advertising storage remains denied. |
| Plausible | Analytics | Use the pa- identifier from your site script without the .js suffix. |

Use `consentTags` from `consentui/tags` or the hosted `/tags.js` as the connected callback. For custom scripts, replace each executable tag with an inert one before loading the page.

```html
<script type="text/plain" data-consent="analytics replay" data-src="/record.js"></script>
```

All listed purposes must be granted. The helper processes matching scripts in the document on each change. Integrate dynamically injected scripts separately. Normal scripts cannot be retroactively blocked. Permit only approved origins under your content security policy. Use your own stylesheet scoped to `.consentui` for extra styling. Never accept untrusted CSS or script tags.

When a required permission is withdrawn, the helper calls available vendor stop methods and reloads the page to unload scripts. Plan for unsaved form state. Already transmitted information cannot be recalled. Check provider-side suppression, cookie paths, downstream sharing and storage cleanup in your own deployment. The browser tests intercept SDK requests and do not certify vendor behavior.
