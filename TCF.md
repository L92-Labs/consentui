# ConsentUI TCF web preview

[Try the preview](https://consentui-beta.loiu92.workers.dev/tcf-lab.html) or open Projects → Install → Try IAB TCF 2.3. The example uses two fictional partners. To test real disclosures, choose an English [Global Vendor List v3](https://vendor-list.consensu.org/v3/vendor-list.json) JSON file and enter active vendor IDs before starting. The browser reads the file locally. Reload to switch lists.

The public build has no assigned CMP ID. Preview mode installs no CMP API or locator, writes no visitor choices and emits no TC string. The default ConsentUI embed and analytics integrations are unchanged. This is a separate English web implementation under evaluation. No certification, registration, Google approval or legal compliance is claimed.

## Operator evaluation

[IAB Europe requires registration and validation](https://iabeurope.eu/tcf-compliance-programmes/) for a CMP ID. Confirm the operating entity and covered environment with IAB Europe. Complete UI and technical review before live use. Never use another CMP's ID. A numeric build setting alone cannot establish authorization.

1. Cache the current English GVL on your own infrastructure. Keep the source file intact and refresh regularly. Operator builds reject unsupported policies, a source older than 14 days and missing or deleted partners. The age limit is a ConsentUI safeguard.
2. For an authorized operator build, set the environment variable CONSENTUI_IAB_CMP_ID to the assigned ID and run `npm ci && npm run build`. Keep that build separate from the public beta. Serve the four dist/tcf files together, including the Apache license. Use the stub before ad tags and load the module after the body exists. Run only one CMP per page.
3. Select the actual partners and publisher country. Change revision whenever disclosures change. This example expects publisher-supplied settings, an applicable TCF context and a local GVL cache.

```html
<link rel="stylesheet" href="/tcf.css">
<script src="/tcf-stub.js"></script>
<script type="module" src="/privacy.js"></script>
```

```js
import { mountTCF } from "/tcf.js";
const [list, settings] = await Promise.all(
  ["/vendor-list.json", "/publisher-settings.json"].map(async url => {
    const result = await fetch(url);
    if (!result.ok) throw Error("Consent configuration unavailable");
    return result.json();
  })
);
await mountTCF({
  list,
  country: settings.country,
  vendorIds: settings.vendorIds,
  revision: settings.revision,
});
```

The operator module uses the IAB stub, CMP API and core encoder. It narrows the GVL before encoding service-specific Core and [Disclosed Vendors](https://iabeurope.eu/wp-content/uploads/TCF_V-CMP_comms_TheReleaseOfTCFv.2.3-Mandatory%E2%80%98DisclosedVendorsSectionUpdateContactInfo-Reminder_190625_IABEurope.pdf) segments. Disclosed partners remain listed after refusal. Consent, legitimate interests and special features are independent. Legitimate interests start enabled where declared. Reject all also objects to those interests. Privacy settings reopens the choice. Decisions are scoped to the origin, CMP ID, publisher country, revision, vendor set, policy and GVL version for up to 180 days.

Keep tags off on missing data, pending UI and errors. Integrators must evaluate both vendor and purpose signals via the [TCF API](https://github.com/InteractiveAdvertisingBureau/GDPR-Transparency-and-Consent-Framework/blob/master/TCFv2/IAB%20Tech%20Lab%20-%20CMP%20API%20v2.md), enforce withdrawal and verify downstream behavior. The module does not start or stop advertising scripts, select jurisdictions, produce ConsentUI signed receipts, support publisher restrictions or map analytics toggles to IAB permissions.

## Verification

Run `npm run build && npx playwright test tests/tcf.spec.js`. The isolated test compiles its own in-memory fixture. No fixture ID is part of the default build. Before any live rollout, verify the full disclosures, legal bases, translations, device storage, accessibility, cross-frame integrations and consent lifecycle with the intended vendors and IAB validation process.
