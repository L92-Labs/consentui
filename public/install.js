import { validateTags } from "./tags.js";
const $ = (id) => document.getElementById(id);
const providers = [
  ["ga4", "Google Analytics 4", "G-…", "analytics"],
  ["posthog", "PostHog project key", "phc_…", "analytics"],
  ["gtm", "Tag Manager · analytics only", "GTM-…", "analytics"],
  ["meta", "Meta Pixel", "Numeric pixel ID", "marketing"],
  ["clarity", "Microsoft Clarity", "Project ID", "analytics", "replay"],
  ["plausible", "Plausible", "pa-… without .js", "analytics"],
];
export function install(project) {
  const help = {
    HTML: "Paste once inside the shared page head, before optional scripts.",
    "Next.js":
      "In your root layout, translate the script attributes to JSX. Mount once outside route components.",
    "React / Vite":
      "Place the script in index.html before the application entry. Avoid mounting it again in component effects.",
    Astro:
      "Place the script in the shared layout head with is:inline so the data attributes stay on the script.",
    WordPress:
      "Use a site-wide head injection or theme hook. Disable duplicate analytics plugins.",
  };
  $("framework").onchange = () => {
    $("frameworkHelp").textContent = help[$("framework").value];
  };
  $("framework").onchange();
  const node = $("providerIds");
  const revision = project.id + "-" + project.revision;
  if (node.dataset.project !== revision) {
    $("partnerSetup").open = false;
    for (const id of ["partnerVendor", "partnerPurposes", "partnerFeatures"])
      $(id).value = "";
    partnerSnippet();
    node.dataset.project = revision;
    $("analyticsContainer").checked = false;
    node.replaceChildren();
    for (const [key, label, example, ...required] of providers) {
      const item = document.createElement("label");
      item.className = "provider";
      item.textContent = label;
      const input = document.createElement("input");
      input.autocomplete = "off";
      input.id = "tag-" + key;
      input.placeholder = example;
      input.disabled = !required.every((p) =>
        project.config.purposes.includes(p),
      );
      if (input.disabled)
        input.placeholder = "Enable " + required.join(" + ") + " first";
      item.append(input);
      node.append(item);
    }
    $("tagRegion").value = "us";
    $("recording").checked = false;
    $("recording").disabled = !project.config.purposes.includes("replay");
  }
  function update() {
    const config = {};
    for (const [k] of providers) {
      const input = $("tag-" + k);
      if (!input.disabled && input.value.trim()) config[k] = input.value.trim();
    }
    if (config.posthog) {
      config.posthogRegion = $("tagRegion").value;
      config.posthogReplay = $("recording").checked;
    }
    try {
      if (config.gtm) {
        if (!$("analyticsContainer").checked)
          throw Error(
            "Confirm this is an audited analytics-only container before using Tag Manager.",
          );
        config.gtmAnalyticsOnly = true;
      }
      validateTags(config);
      if (project.config.awaitingReview)
        throw Error(
          "Open the notice editor, load your agent’s draft and review it before publishing.",
        );
      $("code").textContent =
        `<script defer src="${location.origin}/consent.js" data-project="${project.id}"${Object.keys(config).length ? ' data-tags="' + encodeURIComponent(JSON.stringify(config)) + '"' : ""}></script>`;
      $("sitePreview").href =
        project.config.origin + "/#consentui-preview=" + project.id;
      $("copy").disabled = false;
    } catch (e) {
      $("code").textContent = e.message;
      $("copy").disabled = true;
    }
  }
  $("integration").oninput = update;
  update();
}

function partnerSnippet() {
  const vendor = $("partnerVendor").value.trim();
  const ids = (v) =>
    v
      .trim()
      .split(",")
      .map((x) => x.trim());
  const purposes = ids($("partnerPurposes").value);
  const features = $("partnerFeatures").value.trim()
    ? ids($("partnerFeatures").value)
    : [];
  const out = $("partnerCode");
  $("partnerCopy").disabled = true;
  $("partnerFeedback").textContent = "";
  if (
    !/^[1-9]\d{0,4}$/.test(vendor) ||
    Number(vendor) > 65535 ||
    !purposes.every((x) => /^(?:[1-9]|10|11)$/.test(x)) ||
    !features.every((x) => /^[12]$/.test(x))
  ) {
    out.textContent =
      "Use a vendor ID, purposes 1–11 and optional special features 1–2.";
    return;
  }
  $("partnerCopy").disabled = false;
  out.textContent = `import {watchVendor} from "${location.origin}/partner.js";
const disconnect = watchVendor({
  vendorId: ${vendor},
  purposes: [${purposes.join(", ")}],
  specialFeatures: [${features.join(", ")}],
  onChange: allowed => allowed ? startVendor() : stopVendor()
});`;
}
document.getElementById("partnerSetup").oninput = partnerSnippet;

$("partnerCopy").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("partnerCode").textContent);
    $("partnerFeedback").textContent = "Copied";
  } catch {
    $("partnerFeedback").textContent = "Select and copy the listener above.";
  }
};
