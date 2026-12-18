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
  const node = $("providerIds");
  const revision = project.id + "-" + project.revision;
  if (node.dataset.project !== revision) {
    node.dataset.project = revision;
    $("analyticsContainer").checked = false;
    node.replaceChildren();
    for (const [key, label, example, ...required] of providers) {
      const item = document.createElement("label");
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
      $("code").textContent =
        `<link rel="stylesheet" href="${location.origin}/style.css">
<script type="module">
  import { connect } from "${location.origin}/client.js";
  import { consentTags } from "${location.origin}/tags.js";
  const onChange = consentTags(${JSON.stringify(config, null, 2)});
  const consent = await connect("${project.id}", onChange);
</script>`;
      $("copy").disabled = false;
    } catch (e) {
      $("code").textContent = e.message;
      $("copy").disabled = true;
    }
  }
  $("integration").oninput = update;
  update();
}
