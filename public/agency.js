import { scanState } from "./overview.js";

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
