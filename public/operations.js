const maxBytes = 2 * 1024 * 1024;
function add(parent, tag, text = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}
function button(parent, label, action) {
  const node = add(parent, "button", label);
  node.type = "button";
  node.onclick = action;
  return node;
}
function section(root, title, hint) {
  const panel = add(root, "details");
  add(panel, "summary", title);
  add(panel, "p", hint);
  return panel;
}
async function checksum(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
function canonical(value) {
  return JSON.stringify(value, (_, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((k) => [k, item[k]]),
        )
      : item,
  );
}

function exporter(root, api, projects) {
  const panel = section(
    root,
    "Export a client notice",
    "Select one published notice. Share the file privately and its SHA-256 checksum over a separate trusted channel. For a full configuration backup, use Team and account settings → Configuration backup.",
  );
  if (!projects.length) return add(panel, "p", "Publish a project first.");
  const label = add(panel, "label", "Project to export");
  const select = add(label, "select");
  for (const { config, id } of projects)
    add(
      select,
      "option",
      config.name +
        " · " +
        config.origin +
        " · " +
        (config.environment || "production") +
        " · " +
        id,
    ).value = id;
  const result = add(panel, "p");
  result.role = "status";
  select.onchange = () => result.replaceChildren();
  const download = button(panel, "Download selected notice", async () => {
    download.disabled = select.disabled = true;
    result.textContent = "Checking published configuration…";
    try {
      const project = projects.find((p) => p.id === select.value);
      const backup = await api("workspace/backup");
      const config = backup.projects.find(
        (p) => canonical(p) === canonical(project.config),
      );
      if (!config) throw Error();
      const blob = new Blob(
        [JSON.stringify({ format: backup.format, projects: [config] })],
        { type: "application/json" },
      );
      if (blob.size > maxBytes) throw Error();
      const hash = await checksum(await blob.arrayBuffer());
      if (!root.isConnected) return;
      const link = document.createElement("a");
      link.download = "consentui-" + project.id + ".json";
      link.href = URL.createObjectURL(blob);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      result.textContent = "SHA-256 ";
      add(result, "code", hash);
    } catch {
      result.textContent =
        "Export unavailable. Refresh projects and retry over HTTPS.";
    } finally {
      download.disabled = select.disabled = false;
    }
  });
}

function importer(root, api) {
  const panel = section(
    root,
    "Verify and import a backup",
    "Use a trusted configuration file (1–100 projects, 2 MiB maximum). Verify locally before importing. A matching checksum confirms file integrity only. Review disclosures, links and vendors before use.",
  );
  const file = add(add(panel, "label", "Configuration file"), "input");
  file.type = "file";
  file.accept = ".json,application/json";
  const hash = add(add(panel, "label", "Expected SHA-256"), "input");
  hash.type = "text";
  hash.autocomplete = "off";
  const result = add(panel, "div");
  result.role = "status";
  let pending;
  function reset() {
    pending = null;
    result.replaceChildren();
    restore.hidden = true;
  }
  file.onchange = hash.oninput = reset;
  function busy(value) {
    for (const node of [file, hash, verify, restore]) node.disabled = value;
  }
  const verify = button(panel, "Verify file", async () => {
    reset();
    const selected = file.files[0];
    if (
      !selected ||
      selected.size > maxBytes ||
      !/^[a-f0-9]{64}$/i.test(hash.value.trim())
    ) {
      result.textContent =
        "Choose a file up to 2 MiB and enter its 64-digit hexadecimal checksum.";
      return;
    }
    busy(true);
    try {
      const bytes = await selected.arrayBuffer();
      if ((await checksum(bytes)) !== hash.value.trim().toLowerCase()) {
        result.textContent = "Checksum mismatch. Request a trusted copy.";
        return;
      }
      const data = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      );
      if (
        data?.format !== "consentui-config-1" ||
        !Array.isArray(data.projects) ||
        !data.projects.length ||
        data.projects.length > 100 ||
        data.projects.some(
          (p) =>
            typeof p?.name !== "string" ||
            typeof p.origin !== "string" ||
            new URL(p.origin).origin !== p.origin,
        )
      )
        throw Error();
      add(
        result,
        "p",
        "Checksum matches. The server validates each notice on import. Check every destination below.",
      );
      const list = add(result, "ul");
      for (const p of data.projects)
        add(
          list,
          "li",
          p.name + " · " + p.origin + " · " + (p.environment || "production"),
        );
      pending = { format: data.format, projects: data.projects };
      restore.hidden = false;
    } catch {
      result.textContent =
        "Cannot verify this backup. Use HTTPS and a valid ConsentUI configuration file.";
    } finally {
      busy(false);
    }
  });
  const restore = button(panel, "Import as new projects", async () => {
    if (!pending || !root.isConnected) return;
    const data = pending;
    busy(true);
    let created = false,
      submitted = false;
    try {
      const usage = await api("operations");
      if (!root.isConnected) return;
      if (
        usage.projectLimit !== null &&
        usage.projects + data.projects.length > usage.projectLimit
      ) {
        result.textContent = "Project limit exceeded. No copies requested.";
        return;
      }
      submitted = true;
      const { ids } = await api("workspace/restore", "POST", data);
      created = true;
      if (!root.isConnected) return;
      const current = await api("projects");
      const copies = new Map(
        current
          .filter((p) => ids.includes(p.id))
          .map((p) => [p.id, canonical(p.config)]),
      );
      if (
        ids.length !== data.projects.length ||
        copies.size !== ids.length ||
        ids.some((id, i) => copies.get(id) !== canonical(data.projects[i]))
      )
        throw Error();
      result.textContent =
        (ids.length === 1 ? "1 new project" : ids.length + " new projects") +
        " verified. Refresh the dashboard to view the copies. Update each installation with its new ID and test consent delivery.";
      const list = add(result, "ul");
      ids.forEach((id, i) =>
        add(list, "li", data.projects[i].name + " · " + id),
      );
    } catch {
      result.textContent = created
        ? "Copies created but verification failed. Compare the saved notices before installing. Do not retry blindly."
        : submitted
          ? "Import unconfirmed. Refresh and check projects before retrying."
          : "Could not check capacity. No copies requested.";
    } finally {
      pending = null;
      restore.hidden = true;
      busy(false);
      if (submitted) {
        file.value = "";
        hash.value = "";
      }
    }
  });
  restore.hidden = true;
}

export async function operations(root, { api, billing, projects }) {
  const data = await api("operations");
  if (!root.isConnected) return;
  root.className = "ops";
  const metrics = add(root, "dl");
  for (const [name, value] of [
    ["Current plan", billing?.plan || "Unavailable"],
    ["Projects", data.projects + " / " + (data.projectLimit ?? "Unlimited")],
    ["Stored receipts", data.receipts],
    ["Stored audits", data.audits],
    ["Access grants", data.grants],
  ]) {
    const group = add(metrics, "div");
    add(group, "dt", name);
    add(group, "dd", String(value));
  }
  if (data.projectLimit !== null && data.projects >= data.projectLimit)
    add(
      root,
      "p",
      "Project limit reached. Ask your operator about capacity. Existing projects remain editable.",
    );
  const setup = section(
    root,
    "Set up your workspace",
    "Keep the recovery key offline. Confirm access in a separate session before relying on a passkey.",
  );
  setup.open = !data.projects;
  const steps = add(setup, "ol");
  for (const [text, id, label] of [
    [
      data.passkeys +
        " passkeys registered. Add a trusted device if available.",
      "passkeyNav",
      "Manage passkeys",
    ],
    [
      "Publish a notice for the exact site origin. Review privacy links, vendors and purposes.",
      "projectsNav",
      "Open projects",
    ],
    [
      "Install the snippet, test denial and acceptance, then check Records for signed decisions. Review grants before inviting a client. Account access can expose other projects.",
      "accessPanel",
      "Review team settings",
    ],
  ]) {
    const step = add(steps, "li", text + " ");
    button(step, label, () => {
      const target = document.getElementById(id);
      if (target.tagName === "DETAILS") {
        target.open = true;
        target.querySelector("summary").focus();
      } else target.click();
    });
  }
  section(
    root,
    "Move to a custom domain",
    "Route your HTTPS host to the existing service and set PUBLIC_URL to its exact origin. Preserve the database and signing key. Check /api/health for ready. Confirm recovery access, enroll a new host-bound passkey, update snippet and monitoring URLs, then verify receipts before retiring the old endpoint.",
  );
  add(
    root,
    "p",
    "Handoff copies published settings to new project IDs. Source projects and access stay intact. No ownership, history, drafts, approvals, receipts, credentials or grants transfer. Never share workspace keys.",
  );
  exporter(root, api, projects);
  importer(root, api);
}
