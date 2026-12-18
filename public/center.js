import { vendors } from "./index.js";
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
  function render() {
    for (const target of targets) {
      const edit = node("button", "Manage privacy settings");
      edit.type = "button";
      edit.onclick = instance.open;
      const choice = instance.getChoice();
      const granted = notice.purposes.filter((p) => choice[p]);
      target.replaceChildren(
        node("h2", "Privacy center"),
        node(
          "p",
          instance.hasChoice()
            ? "Allowed purposes · " + (granted.join(", ") || "None")
            : "No decision saved",
        ),
        edit,
        node("h3", "Cookies and services"),
        node("p", notice.vendors),
        node(
          "p",
          "Consent preference lifetime · " +
            notice.expiresInDays +
            " days. Cookie names below are examples. See the publisher policy for retention and actual usage.",
        ),
      );
      for (const [id, name] of Object.entries(names)) {
        const s = notice.services?.find((s) => s.id === id);
        if (!s && !tags[id]) continue;
        const v = vendors.find((x) => x.name === name);
        target.append(
          node(
            "p",
            [
              name,
              s?.purpose || v?.purpose,
              s?.basis || "consent",
              s?.destination,
              v?.cookies.join(", "),
              s
                ? instance.getPermissions().permissions?.[id]
                  ? "Allowed"
                  : "Off"
                : "",
            ]
              .filter(Boolean)
              .join(" · "),
          ),
        );
      }
      const policy = node("a", "Publisher privacy policy");
      policy.href = notice.privacyUrl;
      target.append(
        policy,
        node("h3", "Recent signed decisions on this browser"),
      );
      if (!history.length) target.append(node("p", "No receipts saved here."));
      for (const r of history) {
        const d = JSON.parse(r.payload);
        const b = node("button", "Download receipt");
        b.type = "button";
        b.onclick = () => download(r);
        const row = node(
          "p",
          new Date(d.created).toLocaleString() +
            " · " +
            (Object.keys(d.choice)
              .filter((k) => d.choice[k])
              .join(", ") || "Declined") +
            " ",
        );
        row.append(b);
        target.append(row);
      }
      const clear = node("button", "Clear local history");
      clear.type = "button";
      clear.onclick = () => {
        history = [];
        try {
          localStorage.removeItem(key);
        } catch {}
        render();
      };
      target.append(clear);
      if (notice.privacyEmail) {
        const form = node("form", ""),
          select = node("select", "");
        select.setAttribute("aria-label", "Request type");
        for (const label of ["Access my data", "Delete my data"])
          select.add(new Option(label, label));
        const body = node("textarea", "");
        body.setAttribute("aria-label", "Request details");
        body.placeholder = "Optional details";
        form.append(select, body, node("button", "Prepare email"));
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
        target.append(
          node("h3", "Contact the publisher"),
          node(
            "p",
            "Review and send the draft in your email app. Recipient · " +
              notice.privacyEmail,
          ),
          form,
        );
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
