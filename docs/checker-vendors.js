// Read the report's observed service rows so replay, storage attribution and
// incomplete journeys always follow the same rules as the evidence table.
(() => {
  const google = ["Google consent setup", "https://developers.google.com/tag-platform/security/guides/consent"];
  const modes = ["Basic and advanced modes", "https://support.google.com/tagmanager/answer/10000067?hl=en"];
  const matomo = ["Matomo consent guide", "https://developer.matomo.org/guides/tracking-consent"];
  const piwik = ["Piwik PRO Consent Manager", "https://help.piwik.pro/support/privacy/consent-manager/"];
  const rum = ["Datadog RUM API", "https://datadoghq.dev/browser-sdk/interfaces/_datadog_browser-rum.DatadogRum.html"];
  const posthog = ["PostHog data collection", "https://posthog.com/docs/privacy/data-collection"];
  const guides = new Map([
    ["Google Analytics", [
      "For GA4, set analytics_storage before the first measurement event and update it on each choice. Check for new _ga cookies after refusal. Advanced mode can send cookieless pings. Use basic mode if all requests must wait for consent.",
      google, modes,
    ]],
    ["Google Ads", [
      "Check ad_storage, ad_user_data and ad_personalization in Tag Assistant before tags run and after each choice. For analytics only, keep all three denied. Check for new ad cookies separately from cookieless pings.",
      google, modes,
    ]],
    ["Google Tag Manager", [
      "A container request alone cannot identify which tags fired. Set defaults on Consent Initialization. In Consent Overview, check built-in controls and add consent requirements for tags that must wait.",
      ["Tag Manager consent settings", "https://support.google.com/tagmanager/answer/10718549?hl=en"],
    ]],
    ["Google Fonts", [
      "A font request alone does not establish tracking. To avoid external requests, host licensed font files locally, replace the stylesheet link and remove Google Fonts preconnects. Reload with cache disabled and check Network.",
      ["Google Fonts self-hosting", "https://github.com/google/fonts/blob/main/README.md#self-host-fonts-available-from-google-fonts"],
    ]],
    ["Matomo or Piwik PRO", [
      "Shared _pk_ storage cannot identify the product. Trace the script and collection host first. For Matomo, check requireConsent before tracking. For Piwik PRO, check the analytics tag’s consent requirement.",
      matomo, piwik,
    ]],
    ["Matomo Cloud", [
      "To hold all tracking requests, queue requireConsent before trackPageView. If you remembered consent, call forgetConsentGiven on withdrawal and verify that requests stop.",
      matomo,
    ]],
    ["Piwik PRO", [
      "In Tag Manager, check which tags require analytics consent and which can fire without it. If using Consent Manager, refuse analytics and verify that restricted tags stay idle.",
      piwik,
    ]],
    ["PostHog", [
      "For opt-in analytics, wait for consent before initializing capture. Call opt_out_capturing() on withdrawal and opt_in_capturing() on renewed consent. Check the next page view for events.",
      posthog,
    ]],
    ["PostHog Session Replay", [
      "If replay needs separate permission, keep recording off for analytics-only visits. Check for replay uploads after withdrawal as well as ordinary capture events.",
      ["PostHog replay controls", "https://posthog.com/docs/session-replay/how-to-control-which-sessions-you-record"],
    ]],
    ["Meta Pixel", [
      "If marketing requires opt-in, hold the pixel loader and PageView event until grant. Check for duplicate pixel tags in the page and tag manager. Refuse marketing and verify no new pixel events leave the browser.",
      ["Meta Pixel overview", "https://developers.facebook.com/docs/meta-pixel/"],
    ]],
    ["Microsoft Clarity", [
      "Check the project’s cookie consent setting. Send analytics_Storage and ad_Storage separately via consentv2, including on withdrawal. For analytics only, verify that ad_Storage stays denied.",
      ["Clarity ConsentV2", "https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-consent-api-v2"],
    ]],
    ["Datadog Browser SDK", [
      "Identify which modules the loader starts. A script request alone cannot confirm replay. If RUM is enabled, restore trackingConsent on every page and test withdrawal.",
      rum,
    ]],
    ["Datadog RUM", [
      "Restore trackingConsent at initialization on every page. Call setTrackingConsent('not-granted') on withdrawal and check for new RUM uploads after navigating.",
      rum,
    ]],
    ["Datadog Session Replay", [
      "If replay needs separate consent, delay recording until grant and call stopSessionReplayRecording() on withdrawal. Verify replay uploads separately from RUM events.",
      rum,
    ]],
    ["Datadog Logs", [
      "Inspect automatic error forwarding and the fields sent to Logs. Test logging separately after refusal and remove personal data from forwarded errors.",
      ["Datadog browser logs", "https://docs.datadoghq.com/logs/log_collection/javascript/"],
    ]],
  ]);

  function append(parent, tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    parent.append(node);
    return node;
  }

  window.renderCheckerVendors = ({ root, data }) => {
    const section = root.querySelector("#scan-evidence");
    if (!section || !data) return;
    section.querySelector("#scan-vendors")?.remove();
    const services = new Map();
    for (const row of section.querySelectorAll(".is-services tr[data-service]")) {
      const name = row.dataset.service;
      const device = row.closest("[data-device]").dataset.device === "phone" ? "Phone" : "Desktop";
      const headers = row.closest("table").tHead.rows[0].cells;
      const steps = [...row.cells].filter(cell => cell.querySelector(".cr-evb"))
        .map(cell => headers[cell.cellIndex].textContent);
      if (!steps.length) continue;
      if (!services.has(name)) services.set(name, []);
      services.get(name).push(device + " · " + steps.join(", "));
    }
    if (!services.size) return;

    const panel = append(section, "div", "", "cr-gaps");
    panel.id = "scan-vendors";
    append(panel, "h5", "Service checks");
    append(panel, "p", "Open a service for setup checks. A request or storage match cannot verify your configuration. These checks do not affect the score.", "cr-sub");
    for (const [name, evidence] of services) {
      const details = append(panel, "details", "", "cr-rubric");
      const guide = guides.get(name);
      append(details, "summary", "› " + name + (guide ? "" : " · Manual review"));
      append(details, "p", evidence.join(" / "), "cr-sub");
      if (!guide) {
        append(details, "p", "Vendor guidance unverified. Trace the initiating script and compare requests and storage before and after refusal.");
        const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        append(details, "a", "Detection directory").href = (document.querySelector('a[href$="detectors.html"]')?.getAttribute("href") || "detectors.html") + "#" + slug;
        continue;
      }
      const [check, ...sources] = guide;
      append(details, "p", check);
      const links = append(details, "p", "Vendor sources · ", "cr-sub");
      for (const [label, href] of sources) {
        if (links.childElementCount) links.append(" · ");
        const link = append(links, "a", label);
        link.href = href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
      }
    }
  };
})();
