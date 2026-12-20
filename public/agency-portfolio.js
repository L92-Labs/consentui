// Agency 1.9 dashboard section: hierarchy, portfolio health, policy inheritance,
// approvals, white-label branding and expiring client access.
const date = (t) => new Date(t).toISOString().slice(0, 10);
function el(parent, tag, text, cls) {
  const node = parent.ownerDocument.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  parent.append(node);
  return node;
}
function button(parent, text, fn) {
  const b = el(parent, "button", text);
  b.type = "button";
  b.onclick = async () => {
    b.disabled = true;
    try {
      await fn();
    } finally {
      b.disabled = false;
    }
  };
  return b;
}
function select(parent, label, options, value) {
  const s = el(parent, "select");
  s.setAttribute("aria-label", label);
  for (const [v, t] of options) {
    const o = el(s, "option", t);
    o.value = v;
  }
  if (value != null) s.value = value;
  return s;
}
function input(parent, label, type = "text") {
  const i = el(parent, "input");
  i.type = type;
  i.placeholder = label;
  i.setAttribute("aria-label", label);
  return i;
}
const themes = [
  ["auto", "Auto theme"],
  ["light", "Light"],
  ["dark", "Dark"],
];
const positions = [
  ["left", "Left"],
  ["center", "Center"],
  ["right", "Right"],
];
const statusText = {
  healthy: "Healthy",
  review: "Review",
  attention: "Attention",
};

// Plain-text, CSP-locked document. Users choose Save as PDF in the print dialog.
export function healthDocument(doc, { clients, brand, now }) {
  const out = doc.implementation.createHTMLDocument(
    brand.name + " · Portfolio health",
  );
  const policy = el(out.head, "meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content =
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
  el(
    out.head,
    "style",
    `body{font:14px/1.5 system-ui;color:#182d28;max-width:900px;margin:0 auto;padding:32px}header{border-top:6px solid var(--accent);padding-top:16px}h1{font:normal 32px/1.1 Georgia;margin:20px 0 4px}h2{margin:24px 0 4px;font-size:18px}h3{margin:12px 0 4px;font-size:15px}table{width:100%;border-collapse:collapse}td,th{text-align:left;border-bottom:1px solid #cad6d1;padding:4px 6px;vertical-align:top}.attention{color:#8a1c1c}.review{color:#7a5300}footer{margin-top:24px;color:#435c55}@media print{body{padding:0}header{print-color-adjust:exact;-webkit-print-color-adjust:exact}tr{break-inside:avoid}}`,
  );
  out.body.style.setProperty("--accent", brand.color);
  el(el(out.body, "header"), "b", brand.name);
  el(out.body, "h1", "Portfolio health");
  el(out.body, "p", "Generated " + date(now) + " · last 30 days, current revisions");
  for (const client of clients) {
    el(
      out.body,
      "h2",
      `${client.name} · ${client.healthy} healthy · ${client.review} to review · ${client.attention} need attention`,
    );
    for (const b of client.brands) {
      el(out.body, "h3", b.name);
      const table = el(out.body, "table");
      const head = el(el(table, "thead"), "tr");
      for (const h of ["Site", "Status", "Decisions", "Opted in", "Notes"])
        el(head, "th", h);
      const body = el(table, "tbody");
      for (const s of b.sites) {
        const row = el(body, "tr");
        el(row, "td", s.name + (s.origin ? " · " + s.origin : ""));
        el(row, "td", statusText[s.status], s.status);
        el(row, "td", String(s.total));
        el(
          row,
          "td",
          s.total ? Math.round((s.granted * 100) / s.total) + "%" : "—",
        );
        el(row, "td", s.issues.join(" · ") || "No issues");
      }
    }
  }
  if (brand.footer) el(out.body, "footer", brand.footer);
  else if (!brand.hide_vendor) el(out.body, "footer", "Prepared with ConsentUI");
  return out;
}
export function printDocument(out) {
  const frame = document.createElement("iframe");
  frame.title = "Print preview";
  frame.style.cssText = "position:fixed;width:0;height:0;border:0";
  frame.setAttribute("sandbox", "allow-modals allow-same-origin");
  frame.srcdoc = "<!doctype html>" + out.documentElement.outerHTML;
  frame.onload = () => {
    frame.contentWindow.print();
    setTimeout(() => frame.remove(), 60000);
  };
  document.body.append(frame);
}

export function setupAgency19(root, api) {
  let state;
  const say = el(root, "p", null, "agency19-status");
  say.setAttribute("role", "status");
  const body = el(root, "div", null, "agency19");
  async function run(fn, done) {
    try {
      const result = await fn();
      say.textContent = done ? done(result) : "Saved.";
      await load();
      return result;
    } catch {
      say.textContent = "Not saved. Check access, current grants and inputs.";
    }
  }
  async function load() {
    let folders;
    try {
      [state, { folders }] = await Promise.all([
        api("agency/v19"),
        api("agency"),
      ]);
    } catch {
      body.replaceChildren();
      el(body, "p", "Agency 1.9 tools are unavailable on this server.");
      return;
    }
    body.replaceChildren();
    render(folders);
  }
  function render(folders) {
    const brandOptions = state.brands.map((b) => [
      b.id,
      (folders.find((f) => f.id === b.folder)?.name || "Client") + " › " + b.name,
    ]);
    // Portfolio health
    const health = el(body, "section", null, "agency19-health");
    el(health, "h3", "Portfolio health");
    const totals = state.sites.reduce(
      (n, s) => ({ ...n, [s.status]: (n[s.status] || 0) + 1 }),
      {},
    );
    el(
      health,
      "p",
      `${state.sites.length} sites · ${totals.healthy || 0} healthy · ${totals.review || 0} to review · ${totals.attention || 0} need attention`,
    );
    button(health, "Print or save health PDF", () =>
      printDocument(
        healthDocument(document, {
          clients: state.clients,
          now: state.now,
          brand: state.whitelabel || {
            name: "Portfolio",
            color: "#225533",
          },
        }),
      ),
    );
    for (const client of state.clients) {
      const c = el(health, "details", null, "agency19-client");
      c.open = client.attention > 0;
      el(
        c,
        "summary",
        `${client.name} · ${client.healthy}/${client.healthy + client.review + client.attention} healthy`,
      );
      for (const b of client.brands) {
        const brand = state.brands.find((x) => x.id === b.id);
        const box = el(c, "div", null, "agency19-brand");
        el(box, "h4", b.name);
        const policy = el(box, "div", null, "client-tools");
        const theme = select(policy, "Brand theme", themes, brand?.theme);
        const position = select(policy, "Brand position", positions, brand?.position);
        button(policy, "Save policy", () =>
          run(() =>
            api("agency/v19/policy", "POST", {
              brand: b.id,
              theme: theme.value,
              position: position.value,
            }),
          ),
        );
        button(policy, "Apply to brand sites", () =>
          run(
            () => api("agency/v19/inherit", "POST", { brand: b.id }),
            (r) =>
              `Drafts staged for ${r.applied} sites.` +
              (r.skipped.length
                ? " Skipped with existing drafts: " +
                  r.skipped.map((s) => s.name).join(", ")
                : ""),
          ),
        );
        const list = el(box, "ul", null, "agency19-sites");
        for (const s of b.sites) {
          const li = el(list, "li");
          el(li, "span", statusText[s.status], "chip " + s.status);
          el(li, "span", ` ${s.name} · ${s.total} decisions`);
          if (s.issues.length) el(li, "small", s.issues.join(" · "));
          if (s.draft)
            button(li, "Roll back draft", () =>
              run(
                () => api("agency/v19/rollback", "POST", { project: s.id }),
                () => "Draft removed. Live settings unchanged.",
              ),
            );
          button(li, "Remove from brand", () =>
            run(() =>
              api("agency/v19/sites", "POST", { project: s.id, brand: null }),
            ),
          );
        }
      }
    }
    // Hierarchy setup
    const setup = el(body, "details", null, "agency19-setup");
    el(setup, "summary", "Clients, brands and sites");
    const make = el(setup, "div", null, "client-tools");
    const folder = select(
      make,
      "Client",
      folders.map((f) => [f.id, f.name]),
    );
    const name = input(make, "Brand name");
    button(make, "Add brand", () =>
      run(() =>
        api("agency/v19/brands", "POST", {
          folder: folder.value,
          name: name.value,
          theme: "auto",
          position: "right",
        }),
      ),
    );
    if (!folders.length)
      el(setup, "p", "Create a client folder and move a workspace into it first.");
    for (const b of state.brands)
      button(setup, "Remove brand " + b.name, () =>
        run(() => api("agency/v19/brands/" + b.id, "DELETE")),
      );
    if (state.unassigned.length && brandOptions.length) {
      el(setup, "h4", "Unassigned sites");
      for (const s of state.unassigned) {
        const row = el(setup, "div", null, "client-tools");
        el(row, "span", s.name);
        const pick = select(row, "Brand for " + s.name, brandOptions);
        button(row, "Assign", () =>
          run(() =>
            api("agency/v19/sites", "POST", { project: s.id, brand: pick.value }),
          ),
        );
      }
    }
    // Approvals
    const approvals = el(body, "details", null, "agency19-approvals");
    el(approvals, "summary", `Approvals (${state.approvals.filter((a) => a.status === "pending").length} pending)`);
    for (const a of state.approvals) {
      const row = el(approvals, "div", null, "agency19-approval");
      el(row, "strong", `${a.site} · ${a.client} · ${a.status}`);
      el(
        row,
        "small",
        `${a.comments} comments · expires ${date(a.expires)}` +
          (a.every_days ? ` · reminder every ${a.every_days} days (${a.reminders}/3 sent)` : ""),
      );
      if (a.status !== "pending") continue;
      const reply = el(row, "textarea");
      reply.maxLength = 1000;
      reply.setAttribute("aria-label", "Reply to client comments");
      button(row, "Send reply", () =>
        run(() => api("agency/v19/reply", "POST", { link: a.id, message: reply.value })),
      );
      if (a.recipient && state.mail) {
        const every = select(row, "Reminder interval", [
          ["2", "Remind every 2 days"],
          ["3", "Remind every 3 days"],
          ["7", "Remind weekly"],
        ]);
        button(row, "Set reminder", () =>
          run(() =>
            api("agency/v19/reminders", "POST", { link: a.id, everyDays: +every.value }),
          ),
        );
        if (a.every_days)
          button(row, "Stop reminders", () =>
            run(() => api("agency/v19/reminders/" + a.id, "DELETE")),
          );
      }
    }
    // White label
    const white = el(body, "details", null, "agency19-white");
    el(white, "summary", "White label");
    const wl = state.whitelabel || {};
    const form = el(white, "div", null, "client-tools");
    const wname = input(form, "Display name");
    wname.value = wl.name || "";
    const wcolor = input(form, "Accent", "color");
    wcolor.value = wl.color || "#225533";
    const wfoot = input(form, "Footer line");
    wfoot.value = wl.footer || "";
    const hide = el(form, "label", " Hide ConsentUI credit");
    const hideBox = el(hide, "input");
    hideBox.type = "checkbox";
    hideBox.checked = !!wl.hide_vendor;
    hide.prepend(hideBox);
    button(form, "Save white label", () =>
      run(() =>
        api("agency/v19/whitelabel", "POST", {
          name: wname.value,
          color: wcolor.value,
          footer: wfoot.value,
          hideVendor: hideBox.checked,
        }),
      ),
    );
    if (state.whitelabel)
      button(form, "Remove", () => run(() => api("agency/v19/whitelabel", "DELETE")));
    // Client access
    const acc = el(body, "details", null, "agency19-access");
    el(acc, "summary", "Expiring client access");
    el(
      acc,
      "p",
      "Read-only portfolio health for one client. Links expire after 1–90 days and can be revoked at any time.",
    );
    const grant = el(acc, "div", null, "client-tools");
    const gfolder = select(grant, "Client", folders.map((f) => [f.id, f.name]));
    const glabel = input(grant, "Label");
    const days = select(grant, "Lifetime", [
      ["7", "7 days"],
      ["30", "30 days"],
      ["90", "90 days"],
    ]);
    const domain = state.domain?.verified ? state.domain.host : null;
    const useHost = domain
      ? select(grant, "Host", [
          ["", location.host],
          [domain, domain],
        ])
      : null;
    button(grant, "Create access link", () =>
      run(
        () =>
          api("agency/v19/access", "POST", {
            folder: gfolder.value,
            label: glabel.value,
            days: +days.value,
            ...(useHost?.value ? { host: useHost.value } : {}),
          }),
        (r) =>
          "Copy this link now. It is shown once: " +
          (r.link.startsWith("/") ? location.origin : "") +
          r.link,
      ),
    );
    for (const a of state.access) {
      const row = el(acc, "div", null, "client-tools");
      el(
        row,
        "span",
        `${a.label} · ${a.expires > state.now ? "expires " + date(a.expires) : "expired"}` +
          (a.host ? " · " + a.host : "") +
          (a.last_used ? " · last opened " + date(a.last_used) : ""),
      );
      button(row, "Revoke", () => run(() => api("agency/v19/access/" + a.id, "DELETE")));
    }
  }
  load();
}
