// Optional AI guidance on Monitoring for saved projects owned by the signed-in
// user. Nothing is requested until the owner opens the panel and presses
// "Use AI guidance". The server forwards aggregate audit metrics (and, for
// classify only, one bare public tracker domain the owner typed) to the
// L92 Labs AI Smart Router. Output is advisory: nothing is applied or
// published. Every model string is rendered with textContent.

export const FEATURES = [
  ["explain", "Explain the latest audit"],
  ["classify", "Classify a tracker domain"],
  ["remediate", "Suggest remediation steps"],
  ["compare", "Compare with the previous audit"],
  ["copy", "Draft notice copy"],
  ["executive", "Executive summary"],
  ["developer", "Developer checklist"],
];
export const LOCALES = [
  ["en", "English"],
  ["fr", "Français"],
  ["de", "Deutsch"],
  ["es", "Español"],
  ["zh-TW", "繁體中文"],
  ["ja", "日本語"],
];
const PRIVATE_TLDS = new Set([
  "local",
  "localhost",
  "internal",
  "intranet",
  "lan",
  "home",
  "corp",
  "test",
  "example",
  "invalid",
  "onion",
  "arpa",
  "localdomain",
]);

// Returns the normalised hostname, or "" when the input is not a bare public
// registrable hostname (no scheme, path, port, credentials, IP, token-like or
// identifier-like labels).
export function bareTracker(input) {
  const value = String(input ?? "")
    .trim()
    .toLowerCase()
    .replace(/\.$/, "");
  if (!value || value.length > 253) return "";
  if (!/^[a-z0-9.-]+$/.test(value)) return "";
  const labels = value.split(".");
  if (labels.length < 2) return "";
  for (const label of labels)
    if (
      !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label) ||
      /^[0-9a-f]{16,}$/.test(label) ||
      /\d{6,}/.test(label)
    )
      return "";
  const tld = labels.at(-1);
  if (!/^[a-z]{2,63}$/.test(tld) && !/^xn--[a-z0-9-]{1,59}$/.test(tld))
    return "";
  if (PRIVATE_TLDS.has(tld)) return "";
  return value;
}

const node = (tag, className, text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = String(text);
  return el;
};
const option = (value, label) => new Option(label, value);

function usageText(usage) {
  if (!usage || typeof usage !== "object") return "";
  const calls = Number.isFinite(usage.calls) ? usage.calls : 0;
  const limit = Number.isFinite(usage.limit) ? usage.limit : 0;
  const cost =
    typeof usage.costUsd === "number" && Number.isFinite(usage.costUsd)
      ? " · $" +
        usage.costUsd.toFixed(2) +
        " this period" +
        (usage.estimated ? " (estimated)" : "")
      : "";
  return (
    calls +
    " of " +
    limit +
    " requests used" +
    cost +
    (usage.unpriced ? " · " + usage.unpriced + " pending or unpriced" : "")
  );
}

export function mountAssistant({ root, api, locale = () => "en" }) {
  let project = null,
    allowed = false,
    audit = null,
    generation = 0,
    info = null,
    pending = false;

  root.className = "ai-panel";
  root.hidden = true;
  const details = node("details", "ai-fold");
  const summary = node("summary");
  summary.append(
    node("span", "ai-title", "AI guidance"),
    node("span", "ai-badge", "Optional"),
    node("span", "ai-sub", "Advisory help with the latest audit"),
  );
  const intro = node("div", "ai-disclosure");
  intro.append(
    node(
      "p",
      null,
      "Hosted ConsentUI uses the L92 Labs AI Smart Router. Self-hosted providers can differ. Sends audit counts and states, including the previous audit for comparisons, or enabled purposes for copy. No visitor records, receipts or keys.",
    ),
    node(
      "p",
      null,
      "For tracker classification you can add one public tracker domain, such as cdn.vendor.com. Only the registrable domain is sent. Enter a bare hostname only, without URLs, tokens or user IDs.",
    ),
    node(
      "p",
      null,
      "Answers are advisory. Nothing is changed or published. Review every suggestion before acting on it.",
    ),
  );
  const start = node("button", "ai-start", "Use AI guidance");
  start.type = "button";

  const form = node("form", "ai-form");
  form.hidden = true;
  form.noValidate = true;
  const field = (label, control) => {
    const wrap = node("label", "ai-field");
    wrap.append(node("span", null, label), control);
    return wrap;
  };
  const feature = node("select");
  feature.name = "feature";
  for (const [v, l] of FEATURES) feature.add(option(v, l));
  const provider = node("select");
  provider.name = "provider";
  const providerField = field("Provider", provider);
  providerField.hidden = true;
  const model = node("select");
  model.name = "model";
  const language = node("select");
  language.name = "locale";
  for (const [v, l] of LOCALES) language.add(option(v, l));
  const tracker = node("input");
  tracker.name = "tracker";
  tracker.type = "text";
  tracker.inputMode = "url";
  tracker.autocomplete = "off";
  tracker.spellcheck = false;
  tracker.placeholder = "tracker.example.com";
  tracker.maxLength = 253;
  const trackerField = field("Tracker domain", tracker);
  trackerField.hidden = true;
  const trackerHint = node(
    "span",
    "ai-hint",
    "Public hostname only. No scheme, path, port or identifiers.",
  );
  trackerField.append(trackerHint);
  const submit = node("button", "primary", "Ask for guidance");
  submit.type = "submit";
  const fields = node("div", "ai-fields");
  fields.append(
    field("Task", feature),
    providerField,
    field("Model", model),
    field("Language", language),
    trackerField,
  );
  const actions = node("div", "ai-actions");
  const usage = node("p", "ai-usage");
  actions.append(submit, usage);
  form.append(fields, actions);

  const state = node("p", "ai-state");
  state.setAttribute("role", "status");
  state.setAttribute("aria-live", "polite");
  const output = node("div", "ai-output");
  output.hidden = true;
  output.setAttribute("aria-live", "polite");
  details.append(summary, intro, start, form, state, output);
  root.replaceChildren(details);

  const say = (text, tone = "") => {
    state.textContent = text;
    if (tone) state.dataset.tone = tone;
    else delete state.dataset.tone;
  };
  const clearOutput = () => {
    output.replaceChildren();
    output.hidden = true;
  };
  const sync = () => {
    trackerField.hidden = feature.value !== "classify";
    for (const control of [feature, provider, model, language, tracker])
      control.disabled = pending;
    submit.disabled =
      pending ||
      !audit ||
      !info?.available ||
      (!providerField.hidden && !provider.value);
  };
  const inputChanged = () => {
    clearOutput();
    tracker.removeAttribute("aria-invalid");
    if (info?.available && audit) say("");
    sync();
  };
  feature.onchange =
    model.onchange =
    language.onchange =
    tracker.oninput =
      inputChanged;

  const introText = intro.querySelector("p").textContent;
  function showProvider() {
    const selected = info?.providers?.find((p) => p.id === provider.value);
    const label = selected?.name || info?.provider;
    intro.querySelector("p").textContent = label
      ? "Uses " +
        label +
        " for advisory guidance from audit counts, states or enabled purposes. No visitor records, receipts or keys."
      : introText;
    model.replaceChildren(
      option(
        "auto",
        selected && selected.id !== "l92" ? "Provider default" : "Auto",
      ),
    );
    for (const m of selected?.models ?? info?.models ?? [])
      model.add(option(m, m));
    clearOutput();
    sync();
  }
  provider.onchange = () => {
    showProvider();
    inputChanged();
  };
  function reset() {
    provider.replaceChildren();
    providerField.hidden = true;
    generation++;
    intro.querySelector("p").textContent = introText;
    pending = false;
    info = null;
    clearOutput();
    say("");
    details.open = false;
    start.hidden = false;
    start.disabled = false;
    form.hidden = true;
    tracker.value = "";
    feature.value = "explain";
    model.replaceChildren(option("auto", "Auto"));
    usage.textContent = "";
    root.hidden = !(allowed && project);
    sync();
  }

  start.onclick = async () => {
    if (!allowed || !project) return;
    const seq = generation,
      id = project.id;
    start.disabled = true;
    say("Checking AI availability…");
    try {
      const data = await api("projects/" + id + "/assistant");
      if (seq !== generation) return;
      info = {
        available: data?.available === true,
        provider: data?.provider,
        providers: Array.isArray(data?.providers) ? data.providers : [],
        models: Array.isArray(data?.models)
          ? data.models.filter(
              (m) => typeof m === "string" && m && m !== "auto",
            )
          : [],
      };
      provider.replaceChildren();
      const missing =
        info.providers.length &&
        !info.providers.some((p) => p.id === data.defaultProvider);
      if (missing) provider.add(option("", "Choose a provider"));
      for (const p of info.providers) provider.add(option(p.id, p.name));
      providerField.hidden = info.providers.length < 2 && !missing;
      if (!missing && info.providers.length)
        provider.value = data.defaultProvider;
      showProvider();
      usage.textContent = usageText(data?.usage);
      const wanted = locale();
      language.value = LOCALES.some(([v]) => v === wanted) ? wanted : "en";
      start.hidden = true;
      form.hidden = false;
      if (!info.available)
        say(
          "AI guidance is not available for this workspace right now.",
          "warn",
        );
      else if (!audit)
        say(
          "Run a browser check first. Guidance needs a latest audit.",
          "warn",
        );
      else
        say(
          "Ready. Guidance uses the audit from " +
            new Date(audit.created).toLocaleString() +
            ".",
        );
      sync();
    } catch (error) {
      if (seq !== generation) return;
      start.disabled = false;
      say(error?.message || "Could not reach AI guidance.", "error");
    }
  };

  form.onsubmit = async (event) => {
    event.preventDefault();
    if (!allowed || !project || !audit || !info?.available || pending) return;
    const body = {
      ...(provider.value ? { provider: provider.value } : {}),
      feature: feature.value,
      model: model.value || "auto",
      locale: language.value,
    };
    if (!FEATURES.some(([v]) => v === body.feature)) return;
    if (body.feature === "classify") {
      const host = bareTracker(tracker.value);
      if (!host) {
        tracker.setAttribute("aria-invalid", "true");
        say(
          "Enter a bare public hostname, such as cdn.vendor.com. URLs, IP addresses, tokens and user IDs are not accepted.",
          "error",
        );
        tracker.focus();
        return;
      }
      tracker.removeAttribute("aria-invalid");
      tracker.value = host;
      body.tracker = host;
    }
    const seq = generation,
      id = project.id;
    pending = true;
    sync();
    clearOutput();
    say("Preparing guidance…");
    try {
      const data = await api("projects/" + id + "/assistant", "POST", body);
      if (seq !== generation) return;
      render(data);
      usage.textContent = usageText(data?.usage);
      say("Advisory guidance ready. Nothing was changed or published.");
    } catch (error) {
      if (seq !== generation) return;
      say(error?.message || "AI guidance failed. Try again later.", "error");
    } finally {
      if (seq === generation) {
        pending = false;
        sync();
      }
    }
  };

  function render(data) {
    const head = node("div", "ai-out-head");
    head.append(node("span", "ai-out-label", "Advisory"));
    if (typeof data?.category === "string" && data.category)
      head.append(node("span", "ai-category", data.category));
    if (data?.provider) head.append(node("span", "ai-model", data.provider));
    if (typeof data?.model === "string" && data.model)
      head.append(node("span", "ai-model", data.model));
    const text = node(
      "p",
      "ai-summary",
      typeof data?.summary === "string" ? data.summary : "",
    );
    output.append(head, text);
    const steps = Array.isArray(data?.steps)
      ? data.steps.filter((s) => typeof s === "string" && s.trim())
      : [];
    if (steps.length) {
      const list = node("ol", "ai-steps");
      for (const s of steps.slice(0, 12)) list.append(node("li", null, s));
      output.append(list);
    }
    output.append(
      node(
        "p",
        "ai-note",
        "AI output can be wrong. Verify against the audit before changing your notice.",
      ),
    );
    output.hidden = false;
  }

  reset();
  return {
    // Project or auth changed: clear output and drop in-flight responses.
    reset(next, canUse) {
      project = next?.id ? next : null;
      allowed = !!canUse;
      audit = null;
      reset();
    },
    // Latest audit for the current project (from the status response).
    audit(id, latest) {
      if (!project || id !== project.id) return;
      const had = audit?.created;
      audit =
        latest && Number.isFinite(latest.created)
          ? { created: latest.created }
          : null;
      if (had === audit?.created) return;
      // Only inference is audit-specific. Keep in-flight provider discovery.
      if (pending) {
        generation++;
        pending = false;
      }
      clearOutput();
      if (!form.hidden && info?.available)
        say(
          audit
            ? "Ready. Guidance uses the audit from " +
                new Date(audit.created).toLocaleString() +
                "."
            : "Run a browser check first. Guidance needs a latest audit.",
          audit ? "" : "warn",
        );
      sync();
    },
  };
}
