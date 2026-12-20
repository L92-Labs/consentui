// Keep the visitor path independent of the scanner and editor bundles.
const vendors = [
  ["Google Analytics","analytics",["_ga","_gid","_gat"]],
  ["Google Tag Manager","review",[]],
  ["PostHog","analytics",["ph_"]],
  ["Meta Pixel","marketing",["_fbp","_fbc"]],
  ["Microsoft Clarity","replay",["_clck","_clsk"]],
  ["Plausible","analytics",[]],
].map(([name,purpose,cookies])=>({name,purpose,cookies}));
function node(tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}
function download(data) {
  const link = node("a", "Download signed receipt");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  link.download = "consentui-receipt.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
export function center(project, instance, notice, tags) {
  const key = "consentui-history-" + project;
  const targets = [...document.querySelectorAll("[data-consentui-center]")];
  const names = {
    ga4: "Google Analytics",
    gtm: "Google Tag Manager",
    posthog: "PostHog",
    meta: "Meta Pixel",
    clarity: "Microsoft Clarity",
    plausible: "Plausible",
  };
  let history = [];
  try {
    history = JSON.parse(localStorage.getItem(key) || "[]")
      .filter((r) => JSON.parse(r.payload).project === project)
      .slice(0, 20);
  } catch {}
  // Keep the form and settings button mounted as signed receipts arrive.
  const panels = targets.map((target) => {
    const panel = node("div", "");
    panel.className = "cu-center";
    panel.dataset.theme = notice.theme || "auto";
    const b = notice.brand;
    if (b?.centerStyle === "plain") {
      panel.style.padding = "0";
      panel.style.borderRadius = "0";
    } else if (b?.centerStyle === "branded") {
      panel.style.borderRadius = b.radius + "px";
      panel.style.fontFamily = {
        serif: "Georgia,serif",
        system: "system-ui,sans-serif",
        mono: "monospace",
      }[b.font];
      if (b.fontSize) panel.style.fontSize = b.fontSize + "px";
      if (b.surface && b.ink) {
        for (const prop of ["ink", "muted", "accent"])
          panel.style.setProperty("--center-" + prop, b.ink);
        panel.style.setProperty("--center-bg", b.surface);
      }
    }
    const summary = node("div", "");
    summary.className = "cu-center-summary";
    const description = node("div", "");
    const preference = node("p", "");
    preference.setAttribute("role", "status");
    description.append(node("h2", "Privacy center"), preference);
    const edit = node("button", "Manage privacy settings");
    edit.type = "button";
    edit.onclick = instance.open;
    summary.append(description, edit);
    const services = node("div", "");
    const policy = node("a", "Publisher privacy policy");
    policy.href = notice.privacyUrl;
    const receipts = node("div", "");
    const clear = node("button", "Clear local history");
    clear.type = "button";
    clear.className = "cu-clear";
    clear.onclick = () => {
      history = [];
      try {
        localStorage.removeItem(key);
      } catch {}
      render();
      receipts.focus();
    };
    receipts.tabIndex = -1;
    panel.append(
      summary,
      node("h3", "Cookies and services"),
      node("p", notice.vendors),
      services,
      node(
        "p",
        "Your preferences last " +
          notice.expiresInDays +
          " days. Cookie names are examples. Check the publisher’s policy for actual usage and retention.",
      ),
      policy,
      node("h3", "Recent signed decisions on this browser"),
      receipts,
      clear,
    );
    if (notice.privacyEmail) {
      const form = node("form", "");
      const typeLabel = node("label", "Request type");
      const select = node("select", "");
      for (const label of ["Access my data", "Delete my data"])
        select.add(new Option(label, label));
      typeLabel.append(select);
      const details = node("label", "Request details");
      const body = node("textarea", "");
      body.placeholder = "Optional details";
      body.rows = 3;
      details.append(body);
      const submit = node("button", "Prepare email");
      submit.type = "submit";
      form.append(typeLabel, details, submit);
      form.onsubmit = (e) => {
        e.preventDefault();
        location.href =
          "mailto:" +
          notice.privacyEmail +
          "?subject=" +
          encodeURIComponent(select.value) +
          "&body=" +
          encodeURIComponent(body.value);
      };
      panel.append(
        node("h3", "Contact the publisher"),
        node(
          "p",
          "Review and send the draft to " +
            notice.privacyEmail +
            " in your email app.",
        ),
        form,
      );
    }
    target.replaceChildren(panel);
    return { preference, services, receipts, clear };
  });
  function row(title, detail) {
    const entry = node("div", "");
    entry.className = "cu-entry";
    const text = node("div", "");
    text.append(node("strong", title), node("p", detail));
    entry.append(text);
    return entry;
  }
  function render() {
    for (const { preference, services, receipts, clear } of panels) {
      const choice = instance.getChoice();
      const granted = notice.purposes.filter((p) => choice[p]);
      preference.textContent = instance.hasChoice()
        ? "Allowed purposes · " + (granted.join(", ") || "None")
        : "No decision saved";
      services.replaceChildren();
      for (const [id, name] of Object.entries(names)) {
        const service = notice.services?.find((s) => s.id === id);
        if (!service && !tags[id]) continue;
        const vendor = vendors.find((v) => v.name === name);
        const entry = row(
          name,
          [
            service?.purpose || vendor?.purpose,
            service?.basis || "consent",
            service?.destination,
            vendor?.cookies.join(", "),
          ]
            .filter(Boolean)
            .join(" · "),
        );
        if (service) {
          const allowed = instance.getPermissions().permissions?.[id];
          const badge = node("span", allowed ? "Allowed" : "Off");
          badge.className = allowed ? "cu-allowed" : "cu-off";
          entry.append(badge);
        }
        services.append(entry);
      }
      receipts.replaceChildren();
      clear.hidden = !history.length;
      if (!history.length)
        receipts.append(node("p", "No receipts saved here."));
      for (const receipt of history) {
        const data = JSON.parse(receipt.payload);
        const timestamp = new Date(data.created).toLocaleString();
        const entry = row(
          timestamp,
          Object.keys(data.choice)
            .filter((k) => data.choice[k])
            .join(", ") || "Declined",
        );
        const button = node("button", "Download receipt");
        button.type = "button";
        button.setAttribute("aria-label", "Download receipt · " + timestamp);
        button.onclick = () => download(receipt);
        entry.append(button);
        receipts.append(entry);
      }
    }
  }
  const receive = (e) => {
    const r = e.detail;
    if (JSON.parse(r.payload).project !== project) return;
    history = [r, ...history].slice(0, 20);
    try {
      localStorage.setItem(key, JSON.stringify(history));
    } catch {}
    render();
  };
  window.addEventListener("consentui:receipt", receive);
  const destroy = instance.destroy;
  instance.destroy = () => {
    window.removeEventListener("consentui:receipt", receive);
    for (const t of targets) t.replaceChildren();
    destroy();
  };
  instance.subscribe(render);
  render();
}
