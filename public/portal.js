import { translations } from "./index.js";

const fragment = location.hash.slice(1);
// 1.9 client access links use #access=<token> and the same POST route.
const clientView = fragment.startsWith("access=");
const token = clientView ? fragment.slice(7) : fragment;
history.replaceState(null, "", location.pathname);
const content = document.querySelector("#content"),
  status = document.querySelector("#status");
function add(tag, text, parent = content) {
  const el = document.createElement(tag);
  el.textContent = text;
  parent.append(el);
  return el;
}
async function request(action = "", review_id, entry) {
  const response = await fetch("/api/portal" + action, {
    method: "POST",
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token,
      review_id,
      ...(clientView ? { view: "client" } : {}),
      ...entry,
    }),
  });
  if (!response.ok) throw Error();
  return response.json();
}
function details(values) {
  const list = add("dl", "");
  for (const [key, value] of Object.entries(values)) {
    add("dt", key, list);
    add("dd", value, list);
  }
}
const date = (t) => new Date(t).toISOString().slice(0, 10);
function preview(site) {
  const lang = site.locale === "auto" ? "en" : site.locale;
  const copy = {
    ...(translations[lang] || translations.en),
    ...site.copy?.[lang],
  };
  const card = add("article", "");
  card.className = "proposal-preview";
  card.lang = lang;
  card.dir = "auto";
  card.classList.toggle("dark", site.theme === "dark");
  for (const key of site.brand?.order || ["heading", "message", "policy"]) {
    if (key === "heading") add("strong", copy.title, card);
    if (key === "message") add("p", copy.intro + " " + site.vendors, card);
    if (key === "policy") add("p", copy.policy + " · " + site.privacyUrl, card);
  }
  add("small", site.purposes.map((p) => copy[p]).join(" · "), card);
  const actions = add("div", "", card);
  const order =
    site.brand?.layout === "concierge"
      ? ["reject", "edit", "accept"]
      : ["reject", "accept", "edit"];
  for (const key of order) add("span", copy[key] || key, actions);
  add(
    "small",
    "Default notice · " + lang + " · " + site.theme + " · " + site.position,
  );
}

function comments(data) {
  const area = add("section", "");
  area.className = "portal-feedback";
  add("h2", "Proposal feedback", area);
  add(
    "small",
    "Proposal " +
      data.review_id +
      " · Comments are shared with the sender, workspace owner and anyone with this link.",
    area,
  );
  const history = add("ol", "", area);
  function show(entry) {
    const item = add("li", "", history);
    add(
      "small",
      entry.section + " · " + new Date(entry.created).toLocaleString(),
      item,
    );
    add("p", entry.message, item);
  }
  data.feedback.forEach(show);
  const fields = add("div", "", area);
  const section = add("select", "", add("label", "Comment on", fields));
  for (const name of [
    "Notice",
    "Purposes",
    "Vendors",
    "Privacy policy",
    "Regional rules",
  ])
    section.add(new Option(name, name));
  const message = add("textarea", "", add("label", "Feedback", fields));
  message.rows = 3;
  message.maxLength = 1000;
  const send = add("button", "Send feedback", fields);
  const note = add("p", "", fields);
  note.role = "status";
  send.onclick = async () => {
    if (!message.value.trim()) {
      note.textContent = "Enter a comment first.";
      message.focus();
      return;
    }
    fields.inert = true;
    try {
      const entry = await request("/feedback", data.review_id, {
        section: section.value,
        message: message.value,
      });
      show(entry);
      message.value = "";
      note.textContent = "Feedback saved. Sign-off is separate.";
    } catch {
      note.textContent =
        "Feedback unavailable. Check the current proposal with the sender. Each link allows 50 comments.";
    } finally {
      fields.inert = false;
    }
  };
  return fields;
}

// White label: the issuer's display name, accent and footer replace link branding.
function brandPage(data) {
  const label = data.whitelabel;
  document.querySelector("#brand").textContent = label?.name || data.brand || "";
  document.querySelector("header").style.borderColor =
    label?.color || data.color || "";
  if (label?.name) document.title = label.name;
  const foot = label?.footer || (label?.hide_vendor ? "" : "Prepared with ConsentUI");
  if (foot) add("footer", foot, document.querySelector("main")).className = "portal-credit";
}
const states = { healthy: "Healthy", review: "Review", attention: "Attention" };
function clientPortal(data) {
  add("h1", data.label);
  add("small", "Portfolio health · last 30 days · current revisions");
  for (const client of data.clients) {
    add("h2", client.name);
    for (const brand of client.brands) {
      const box = add("section", "");
      box.className = "portal-brand";
      add("h3", brand.name, box);
      const list = add("ul", "", box);
      for (const site of brand.sites) {
        const item = add("li", "", list);
        add("span", states[site.status], item).className = "chip " + site.status;
        add("strong", " " + site.name, item);
        add(
          "small",
          site.total +
            " decisions · " +
            (site.total ? Math.round((site.granted * 100) / site.total) + "% opted in" : "no decisions yet") +
            (site.issues.length ? " · " + site.issues.join(" · ") : ""),
          item,
        );
      }
    }
  }
  if (!data.clients.length) add("p", "No sites are shared with this link yet.");
  add("button", "Print or save PDF").onclick = () => window.print();
}

try {
  const data = await request();
  brandPage(data);
  if (clientView) {
    clientPortal(data);
    content.hidden = false;
    status.textContent =
      "Read-only access expires " + new Date(data.expires).toLocaleString() + ".";
    throw "done";
  }
  add("h1", data.client);
  const review = data.kind === "review",
    site = review ? data.config : data;
  add(
    "small",
    site.name + " · " + site.origin + " · revision " + data.revision,
  );
  if (review) {
    add("h2", "Proposed notice");
    preview(site);
    details({
      Environment: site.environment,
      "Optional purposes": site.purposes.join(", "),
      Vendors: site.vendors,
      "Privacy policy": site.privacyUrl,
      "Consent lifetime": site.expiresInDays + " days",
      "Regional rules": site.rules.length,
    });
    const feedback = comments(data);
    const full = add("details", "");
    full.open = true;
    add("summary", "Full proposed configuration", full);
    add("pre", JSON.stringify(site, null, 2), full);
    add(
      "p",
      "Approval records your sign-off on this proposal. The workspace owner must publish separately.",
    );
    add("button", "Print proposal or save PDF").onclick = () => window.print();
    const button = add("button", "Approve this proposal");
    button.onclick = async () => {
      button.disabled = true;
      try {
        await request("/approve", data.review_id);
        button.remove();
        feedback.remove();
        status.textContent = "Approval recorded. The live notice is unchanged.";
      } catch {
        status.textContent =
          "Approval could not be confirmed. Reopen the original link or contact the sender.";
      }
    };
  } else {
    add("h2", "Consent report");
    add("small", date(data.start) + " to " + date(data.now) + " UTC");
    details({
      Decisions: data.total,
      "Opted in": data.granted,
      "Refused all": data.total - data.granted,
    });
    add(
      "p",
      "Includes repeat decisions for the current notice revision. Opt-in means at least one optional purpose.",
    );
    add("button", "Print report or save PDF").onclick = () => window.print();
  }
  content.hidden = false;
  status.textContent =
    "Private link expires " + new Date(data.expires).toLocaleString() + ".";
} catch (error) {
  if (error !== "done")
    status.textContent =
      "This link is unavailable. Reopen the original link or request a new one from the sender.";
}
