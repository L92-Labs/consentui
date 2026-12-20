import { scanState } from "./overview.js";

let invitation = /^#invite=([a-f0-9]{64})$/.exec(location.hash)?.[1];
if (invitation) history.replaceState(null, "", location.pathname + "#agency");
const number = new Intl.NumberFormat("en");
const day = (t) => new Date(t).toISOString().slice(0, 10);
function add(parent, tag, text, cls) {
  const el = parent.ownerDocument.createElement(tag);
  if (text != null) el.textContent = text;
  if (cls) el.className = cls;
  parent.append(el);
  return el;
}
function action(parent, label, fn) {
  const button = add(parent, "button", label);
  button.type = "button";
  button.onclick = fn;
  return button;
}
function summary(sites, now) {
  const total = sites.reduce((n, s) => n + s.total, 0);
  const count = sites.reduce((n, s) => n + s.granted, 0);
  const review = sites.filter(
    (s) => scanState(s.audit, now).key !== "ok",
  ).length;
  return [
    number.format(total) + " decisions",
    total
      ? Math.round((count * 100) / total) + "% opted in"
      : "No decisions yet",
    review
      ? review + " scans to check"
      : sites.length
        ? "All scans passed"
        : "No sites",
  ];
}
const css = `
*{box-sizing:border-box}body{max-width:960px;margin:0 auto;padding:clamp(16px,5vw,56px);font:16px/1.5 system-ui;color:#182d28;background:white;overflow-wrap:anywhere}header{border-top:5px solid var(--accent);padding-top:20px;display:flex;align-items:center;gap:12px}img{max-width:140px;max-height:54px}h1{font:normal clamp(30px,4vw,46px)/1.1 Georgia;margin:36px 0 8px}article{border-top:1px solid #cad6d1;break-inside:avoid;padding:16px 0}h2,p{margin:4px 0}h2{font-size:20px}small{display:block;color:#435c55}strong{display:block;margin:22px 0}footer{margin-top:26px} @media print{body{padding:0}header{print-color-adjust:exact}}`;
function report({ brand, client, color, logo, sites, start, now }) {
  const doc = document.implementation.createHTMLDocument(
    client + " · Consent report",
  );
  const meta = add(doc.head, "meta");
  meta.name = "viewport";
  meta.content = "width=device-width,initial-scale=1";
  const policy = add(doc.head, "meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content =
    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
  add(doc.head, "style", css);
  doc.body.style.setProperty("--accent", color);
  const head = add(doc.body, "header");
  if (logo) {
    const image = add(head, "img");
    image.src = logo;
    image.alt = "";
  }
  add(head, "b", brand);
  add(doc.body, "h1", client);
  add(
    doc.body,
    "p",
    "Consent report · " + day(start) + " to " + day(now) + " UTC",
  );
  add(doc.body, "strong", summary(sites, now).join("  /  "));
  for (const site of sites) {
    const item = add(doc.body, "article");
    add(item, "h2", site.name);
    add(
      item,
      "small",
      site.origin +
        " · " +
        (site.environment || "production") +
        " · revision " +
        site.revision,
    );
    add(
      item,
      "p",
      number.format(site.total) +
        " decisions · " +
        number.format(site.granted) +
        " opted in · " +
        number.format(site.total - site.granted) +
        " refused all",
    );
    add(
      item,
      "p",
      "Monitoring · " +
        scanState(site.audit, now).text +
        (site.audit ? " · " + new Date(site.audit.created).toISOString() : ""),
    );
  }
  add(
    doc.body,
    "footer",
    "Current notice revisions only. Counts include repeat decisions. Opt-in means at least one optional purpose. Monitoring reflects the latest recorded scan, not a legal assessment.",
  );
  return "<!doctype html>\n" + doc.documentElement.outerHTML;
}
export function setupAgency({ api, switchTo, valid, allowed, checkout }) {
  const panel = document.getElementById("agency");
  const root = document.getElementById("clients");
  panel.hidden = false;
  panel.open = false;
  root.replaceChildren();
  panel.ontoggle = () => {
    if (!panel.open || !valid()) return;
    if (invitation) {
      acceptInvitation();
      return;
    }
    if (!allowed) {
      root.replaceChildren();
      add(
        root,
        "p",
        "Agency includes the cross-workspace portfolio and client-branded exports. Ordinary workspace switching stays available.",
      );
      if (checkout) action(root, "Choose Agency ↗", checkout);
      else add(root, "p", "Contact your operator to change your subscription.");
      return;
    }
    load();
  };
  let sequence = 0;
  async function acceptInvitation() {
    const token = invitation;
    root.replaceChildren();
    try {
      const info = await api("agency/invitation", "POST", { token });
      if (!valid() || token !== invitation) return;
      add(root, "h3", "Workspace invitation from " + info.brand);
      add(
        root,
        "p",
        "Verify this agency account ID with your contact before granting access.",
      );
      add(root, "code", info.issuer);
      add(
        root,
        "p",
        info.client +
          " · " +
          info.role +
          " access to your entire personal workspace, including receipts and future sites. " +
          (info.role === "editor"
            ? "Editors can change drafts and publish on sites without approval controls. "
            : "") +
          "Revoke access under Organization and publishing controls.",
      );
      const accept = action(
        root,
        "Grant " + info.role + " access",
        async () => {
          accept.disabled = true;
          try {
            await api("agency/invitation", "POST", { token, accept: true });
            if (!valid()) return;
            invitation = null;
            root.replaceChildren();
            add(
              root,
              "p",
              "Agency connected. Access can be revoked under Organization and publishing controls.",
            );
          } catch {
            if (valid())
              add(
                root,
                "p",
                "Could not connect. Check existing grants or request a new invitation.",
              );
          }
        },
      );
      action(root, "Dismiss", () => {
        invitation = null;
        panel.open = false;
        root.replaceChildren();
      });
    } catch {
      if (valid())
        add(
          root,
          "p",
          "Invitation unavailable. Sign in as the client owner with a current link.",
        );
    }
  }
  async function load() {
    const request = ++sequence;
    root.replaceChildren();
    add(root, "p", "Loading client workspaces…");
    try {
      const result = await api("account/portfolio");
      if (!valid() || request !== sequence) return;
      root.replaceChildren();
      const line = add(root, "div", null, "client-tools");
      const search = add(line, "input");
      search.type = "search";
      search.placeholder = "Search clients or sites";
      search.setAttribute("aria-label", search.placeholder);
      action(line, "Refresh", load);
      const me = result.workspaces[0];
      const help = add(root, "details");
      add(help, "summary", "Connect a client workspace");
      add(
        help,
        "p",
        "Send your account ID to the client. Their owner can grant Viewer or Editor access under Team and account settings → Organization and publishing controls. Never request their recovery key.",
      );
      add(help, "code", me.id);
      const tools = add(root, "div");
      workflows(tools, result.workspaces, api, valid);
      const list = add(root, "div"),
        editor = add(root, "div");
      function render() {
        list.replaceChildren();
        editor.replaceChildren();
        const term = search.value.toLowerCase().trim();
        for (const group of result.workspaces) {
          if (
            ![
              group.label,
              ...group.sites.flatMap((s) => [s.name, s.origin]),
            ].some((v) => v.toLowerCase().includes(term))
          )
            continue;
          const item = add(list, "article", null, "client-row"),
            title = add(item, "div");
          add(title, "b", group.label);
          add(
            title,
            "small",
            group.role +
              " · " +
              group.sites.length +
              (group.sites.length === 1 ? " site" : " sites"),
          );
          add(item, "span", summary(group.sites, result.now).join(" · "));
          const buttons = add(item, "div", null, "client-actions");
          if (group.role !== "owner")
            action(buttons, "Open", () => switchTo(group.id));
          if (group.sites.length)
            action(buttons, "Create report", () => compose(group));
        }
        if (!list.children.length)
          add(list, "p", "No matching clients or sites.");
      }
      function compose(group) {
        editor.replaceChildren();
        editor.className = "client-editor";
        const h = add(editor, "h3", "Report for " + group.label);
        h.tabIndex = -1;
        const fields = add(editor, "div", null, "client-fields");
        function input(name, value, type = "text") {
          const field = add(add(fields, "label", name), "input");
          field.type = type;
          field.maxLength = 100;
          field.value = value;
          return field;
        }
        const client = input(
          "Client name",
          group.role === "owner" ? group.sites[0].name : group.label,
        );
        const brand = input("Agency name", ""),
          color = input("Accent", "#176349", "color"),
          file = input("Logo · PNG or JPEG up to 256 KB", "", "file");
        file.accept = "image/png,image/jpeg";
        const pick = add(add(fields, "label", "Sites in report"), "select");
        for (const s of group.sites)
          pick.add(new Option(s.name + " · " + s.origin, s.id));
        if (group.sites.length > 1)
          pick.add(new Option("All sites in this workspace", "all"));
        const note = add(editor, "p", "", "hint");
        note.role = "status";
        let logo = "",
          version = 0;
        file.onchange = async () => {
          const id = ++version,
            f = file.files[0];
          logo = "";
          if (!f) {
            download.disabled = false;
            preview();
            return;
          }
          download.disabled = true;
          try {
            if (
              f.size > 262144 ||
              !["image/png", "image/jpeg"].includes(f.type)
            )
              throw Error();
            const img = await createImageBitmap(f);
            try {
              if (id !== version) return;
              const canvas = document.createElement("canvas"),
                scale = Math.min(1, 420 / img.width, 162 / img.height);
              canvas.width = Math.max(1, img.width * scale);
              canvas.height = Math.max(1, img.height * scale);
              canvas
                .getContext("2d")
                .drawImage(img, 0, 0, canvas.width, canvas.height);
              logo = canvas.toDataURL();
              download.disabled = false;
              preview();
            } finally {
              img.close();
            }
          } catch {
            if (id === version)
              note.textContent =
                "Choose a valid PNG or JPEG up to 256 KB, or clear the file.";
          }
        };
        function selected() {
          return group.sites.filter(
            (s) => pick.value === "all" || s.id === pick.value,
          );
        }
        function preview() {
          if (!download.disabled)
            note.textContent =
              selected()
                .map((s) => s.origin)
                .join(", ") +
              " · " +
              summary(selected(), result.now).join(" · ");
          note.style.borderLeft = "4px solid " + color.value;
        }
        const buttons = add(editor, "div", null, "client-actions");
        const download = action(buttons, "Download HTML report", async () => {
          if (!client.value.trim() || !brand.value.trim()) {
            note.textContent = "Enter a client and agency name.";
            return;
          }
          download.disabled = true;
          fields.inert = true;
          try {
            const fresh = await api("account/portfolio");
            if (!valid() || !editor.contains(download) || request !== sequence)
              return;
            const current = fresh.workspaces.find((w) => w.id === group.id);
            const ids = new Set(selected().map((s) => s.id));
            const sites = current?.sites.filter((s) => ids.has(s.id));
            if (!sites || sites.length !== ids.size || !sites.length)
              throw Error();
            const html = report({
              brand: brand.value.trim(),
              client: client.value.trim(),
              color: color.value,
              logo,
              sites,
              start: fresh.start,
              now: fresh.now,
            });
            const a = document.createElement("a");
            a.download = "consent-report-" + day(fresh.now) + ".html";
            a.href = URL.createObjectURL(
              new Blob([html], { type: "text/html;charset=utf-8" }),
            );
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 30000);
            note.textContent =
              "Report downloaded. Open it offline to print or save as PDF.";
          } catch {
            note.textContent =
              "Could not verify access. Refresh before exporting.";
          } finally {
            download.disabled = false;
            fields.inert = false;
          }
        });
        download.className = "primary";
        action(buttons, "Cancel", () => editor.replaceChildren());
        fields.oninput = preview;
        preview();
        h.focus();
      }
      search.oninput = render;
      render();
    } catch {
      if (valid() && request === sequence) {
        root.replaceChildren();
        add(root, "p", "Client workspaces unavailable.");
        action(root, "Retry", load);
      }
    }
  }
}

async function workflows(root, groups, api, valid) {
  const active = () => valid() && root.isConnected;
  const sites = groups
    .filter((g) => g.role !== "viewer")
    .flatMap((g) =>
      g.sites.map((s) => ({
        ...s,
        label: g.label + " · " + s.name + " · " + s.origin,
      })),
    );
  function section(title) {
    const box = add(root, "details", null, "agency-box");
    add(box, "summary", title);
    return box;
  }
  function field(parent, name, value, options) {
    const label = add(parent, "label", name);
    const el = add(label, options ? "select" : "input");
    if (options) for (const [v, title] of options) el.add(new Option(title, v));
    else el.maxLength = 80;
    el.value = value;
    return el;
  }
  const share = section("Client portal and invitations");
  const fields = add(share, "div", null, "client-fields");
  const kind = field(fields, "Workflow", sites.length ? "report" : "invite", [
    ["invite", "Invite client workspace"],
    ...(sites.length
      ? [
          ["report", "Private report"],
          ["review", "Proposal approval"],
          ["schedule", "Scheduled email report"],
        ]
      : []),
  ]);
  const site = field(
    fields,
    "Client site",
    sites[0]?.id || "",
    sites.map((s) => [s.id, s.label]),
  );
  const role = field(fields, "Requested access", "viewer", [
    ["viewer", "Viewer"],
    ["editor", "Editor"],
  ]);
  const brand = field(fields, "Portal brand", ""),
    client = field(fields, "Client label", "");
  const color = field(fields, "Brand color", "#176349");
  color.type = "color";
  const days = field(fields, "Link lifetime", "7", [
    ["1", "1 day"],
    ["7", "7 days"],
    ["30", "30 days"],
  ]);
  const period = field(fields, "Send every", "7", [
    ["7", "7 days"],
    ["30", "30 days"],
  ]);
  const email = field(fields, "Recipient email", "");
  email.type = "email";
  email.maxLength = 254;
  const hint = add(share, "p", "", "hint");
  const create = action(share, "Create private link", issue);
  const output = add(share, "div");
  output.role = "status";
  const manage = section("Manage links and deliveries");
  let mail = false;
  function update() {
    const invite = kind.value === "invite",
      scheduled = kind.value === "schedule";
    site.parentElement.hidden = invite;
    role.parentElement.hidden = !invite;
    days.parentElement.hidden = scheduled;
    period.parentElement.hidden = !scheduled;
    email.parentElement.hidden = !mail;
    create.disabled = scheduled && !mail;
    create.textContent = scheduled
      ? "Schedule report"
      : email.value && mail
        ? "Create and email link"
        : "Create private link";
    hint.textContent =
      {
        invite:
          "The client owner signs in and explicitly grants workspace access.",
        review:
          "Share the current submitted proposal. Client sign-off leaves publication to a separate workspace owner.",
        report:
          "Anyone with this link can view the site’s current 30-day totals.",
        schedule:
          "Send the site’s 30-day totals by email. First delivery follows one full interval.",
      }[kind.value] +
      (mail
        ? scheduled
          ? ""
          : " Leave email blank to share manually."
        : " Email delivery is disabled by the operator.");
  }
  kind.onchange = update;
  email.oninput = update;
  update();
  async function issue() {
    const recipient = mail ? email.value.trim() : "";
    output.replaceChildren();
    if (
      !brand.value.trim() ||
      !client.value.trim() ||
      !email.checkValidity() ||
      (kind.value === "schedule" && !recipient)
    ) {
      add(
        output,
        "p",
        "Enter the brand, client label and a valid email if sending.",
      );
      return;
    }
    create.disabled = true;
    fields.inert = true;
    try {
      const result = await api("agency", "POST", {
        kind: kind.value,
        project: site.value,
        brand: brand.value,
        client: client.value,
        color: color.value,
        role: role.value,
        days: Number(days.value),
        intervalDays: Number(period.value),
        recipient,
      });
      if (!active()) return;
      if (result.link) {
        add(
          output,
          "p",
          (result.delivery === "accepted"
            ? "Email accepted. "
            : result.delivery
              ? "Email not confirmed. "
              : "") + "Save this private link now. It is shown only once.",
        );
        const link = field(
          output,
          "Private link",
          new URL(result.link, location.origin).href,
        );
        link.readOnly = true;
        link.select();
      } else add(output, "p", "Report scheduled.");
      await refresh();
    } catch (e) {
      if (active())
        add(
          output,
          "p",
          e.status === 409
            ? "Check site access and submit a current proposal before sharing for approval."
            : "Could not create. Check the fields and your access.",
        );
    } finally {
      fields.inert = false;
      update();
    }
  }
  async function refresh() {
    try {
      const state = await api("agency");
      if (!active()) return;
      mail = state.mail;
      update();
      manage.replaceChildren(manage.firstElementChild);
      if (!state.links.length) add(manage, "p", "No links or deliveries yet.");
      for (const item of state.links) {
        const line = add(manage, "div", null, "agency-links"),
          title = add(line, "div");
        const linked = item.kind === "invite" && item.used;
        add(title, "b", item.client + " · " + item.kind);
        const s = sites.find((s) => s.id === item.project);
        add(
          title,
          "small",
          [
            s?.origin,
            item.role,
            item.recipient,
            item.delivery,
            item.used
              ? (linked ? "Connected" : "Signed off") +
                " " +
                new Date(item.used).toLocaleString()
              : item.due
                ? "Every " +
                  item.interval_days +
                  " days · next " +
                  day(item.due)
                : "Expires " + day(item.expires),
          ]
            .filter(Boolean)
            .join(" · "),
        );
        if (item.review_id) add(title, "small", "Proposal " + item.review_id);
        if (!linked) {
          const revoke = action(
            line,
            item.due ? "Cancel delivery" : "Revoke",
            async () => {
              revoke.disabled = true;
              try {
                await api("agency/" + item.id, "DELETE");
                await refresh();
              } catch {
                revoke.disabled = false;
                add(title, "small", "Refresh and retry.");
              }
            },
          );
        }
      }
    } catch {
      if (active())
        add(manage, "p", "Unable to load links. Refresh and retry.");
    }
  }
  if (sites.length) {
    const bulk = section("Bulk drafts");
    add(
      bulk,
      "p",
      "Select up to 25 sites. A changed revision or existing draft cancels the whole batch. Live settings stay unchanged.",
    );
    const options = add(bulk, "div", null, "client-fields");
    const theme = field(
      options,
      "Draft theme",
      "auto",
      ["auto", "dark", "light"].map((v) => [v, v]),
    );
    const position = field(
      options,
      "Draft position",
      "left",
      ["left", "center", "right"].map((v) => [v, v]),
    );
    const boxes = sites.map((s) => {
      const label = add(bulk, "label", null, "agency-check"),
        box = add(label, "input");
      box.type = "checkbox";
      add(label, "span", s.label + " · r" + s.revision);
      return box;
    });
    const buttons = add(bulk, "div", null, "client-actions");
    const note = add(bulk, "p", "");
    note.role = "status";
    const apply = action(buttons, "Create drafts", async () => {
      const selected = sites
        .filter((_, i) => boxes[i].checked)
        .map(({ id, revision }) => ({ id, revision }));
      if (!selected.length || selected.length > 25) {
        note.textContent = "Select 1–25 sites.";
        return;
      }
      apply.disabled = true;
      try {
        const { created } = await api("agency/drafts", "POST", {
          sites: selected,
          theme: theme.value,
          position: position.value,
        });
        note.textContent = created + " drafts saved. Open each site to review.";
      } catch (e) {
        note.textContent =
          e.status === 409
            ? "No drafts created. Check existing drafts and refresh."
            : "Could not confirm draft creation. Refresh to check.";
      } finally {
        apply.disabled = false;
      }
    });
  }
  await refresh();
}
