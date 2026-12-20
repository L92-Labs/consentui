const token = location.hash.slice(1);
history.replaceState(null, "", location.pathname);
const content = document.querySelector("#content"),
  status = document.querySelector("#status");
function add(tag, text, parent = content) {
  const el = document.createElement(tag);
  el.textContent = text;
  parent.append(el);
  return el;
}
async function request(action = "", review_id) {
  const response = await fetch("/api/portal" + action, {
    method: "POST",
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, review_id }),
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
try {
  const data = await request();
  document.querySelector("#brand").textContent = data.brand;
  document.querySelector("header").style.borderColor = data.color;
  add("h1", data.client);
  const review = data.kind === "review",
    site = review ? data.config : data;
  add(
    "small",
    site.name + " · " + site.origin + " · revision " + data.revision,
  );
  if (review) {
    add("h2", "Proposed notice");
    details({
      Environment: site.environment,
      "Optional purposes": site.purposes.join(", "),
      Vendors: site.vendors,
      "Privacy policy": site.privacyUrl,
      "Consent lifetime": site.expiresInDays + " days",
      "Regional rules": site.rules.length,
    });
    const full = add("details", "");
    full.open = true;
    add("summary", "Full proposed configuration", full);
    add("pre", JSON.stringify(site, null, 2), full);
    add(
      "p",
      "Approval records your sign-off on this proposal. The workspace owner must publish separately.",
    );
    const button = add("button", "Approve this proposal");
    button.onclick = async () => {
      button.disabled = true;
      try {
        await request("/approve", data.review_id);
        button.remove();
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
    add("button", "Print report").onclick = () => window.print();
  }
  content.hidden = false;
  status.textContent =
    "Private link expires " + new Date(data.expires).toLocaleString() + ".";
} catch {
  status.textContent =
    "This link is unavailable. Reopen the original link or request a new one from the sender.";
}
