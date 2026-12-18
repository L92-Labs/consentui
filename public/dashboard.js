import { inventory } from "./import.js";
import { studio, report } from "./studio.js";
import { governance } from "./governance.js";
import { editor, overview } from "./editor.js";
import { versions } from "./versions.js";
import { install } from "./install.js";
import { passkey } from "./access.js";
import { renderChecks } from "./monitor.js";
import {
  mountConsent,
  vendors,
  translations,
  purposes,
  resolvePolicy,
  resolveLocale,
} from "./index.js";
const $ = (id) => document.getElementById(id);
const form = $("settings"),
  field = (k) => form.elements.namedItem(k);
let key = "",
  projects = [],
  current,
  preview,
  records = [],
  sample = false;
let workspace = "";
$("night").onclick = () => {
  $("night").textContent = document.body.classList.toggle("night")
    ? "Light mode"
    : "Dark mode";
};
const recordHelp = $("recordHelp").textContent;
let dirty = false,
  requestId = 0,
  snapshot;
function guide() {
  const data = snapshot;
  const item = sample
    ? current?.events?.length
      ? [
          "Sample · 2 of 2",
          "Inspect the choice",
          "Preview events stay in memory. Reload to clear them.",
          "View sample records",
          () => tab("audit"),
        ]
      : [
          "Sample · 1 of 2",
          "Try the visitor experience",
          "Open the notice and save a choice. No live services or receipts are involved.",
          "Preview notice",
          async () => {
            await tab("settings");
            $("preview").click();
          },
        ]
    : !current
      ? [
          "Setup · 1 of 3",
          "Create a notice",
          "Enter the site origin, explain who receives data and choose the purposes you use.",
          "Start setup",
          () => field("name").focus(),
        ]
      : !data?.latest
        ? [
            "Setup · 2 of 3",
            "Connect your site",
            "Install the snippet and save a choice. Return here to check for a signed receipt.",
            "Install and verify",
            () => tab("install"),
          ]
        : !data.granted || !data.denied
          ? [
              "Setup · 3 of 3",
              "Test both consent paths",
              "This revision received a signed choice. Test " +
                (!data.granted ? "granting permission" : "rejecting all") +
                " and check again.",
              "Check receipts",
              async () => {
                await tab("install");
                await refresh();
              },
            ]
          : [
              "Revision " + current.revision,
              "Both choice types received",
              "Signed opt-in and rejection records exist for this revision. Test your site for tracker leaks separately.",
              "View monitoring",
              () => tab("monitor"),
            ];
  for (const [i, id] of ["step", "guideTitle", "guideText", "next"].entries())
    $(id).textContent = item[i];
  $("next").onclick = run(item[4]);
}
async function refresh() {
  const project = current;
  if (!project || sample) return;
  const seq = ++requestId;
  const data = await api("projects/" + project.id + "/status");
  if (current !== project || seq !== requestId) return;
  if (data.revision !== project.revision)
    throw Error("A newer revision exists. Reload to retrieve it.");
  snapshot = data;
  report(data.insights);
  guide();
  renderChecks(data, project);
  $("verification").textContent = data.latest
    ? "Signed receipt received " +
      new Date(data.latest).toLocaleString() +
      ". " +
      (data.granted ? "Opt-in seen. " : "Awaiting opt-in. ") +
      (data.denied ? "Rejection seen." : "Awaiting rejection.")
    : "No signed receipt for this revision yet. Verify the origin and make a new choice.";
}
function status(s) {
  $("status").textContent = s;
}
function run(fn) {
  return async (e) => {
    e.preventDefault();
    status("");
    try {
      await fn(e);
    } catch (error) {
      status(error.message);
      $("status").scrollIntoView({ block: "nearest" });
    }
  };
}
async function api(path, method = "GET", body) {
  const res = await fetch("/api/" + path, {
    signal: AbortSignal.timeout(12000),
    method,
    headers: {
      ...(workspace ? { "X-ConsentUI-Workspace": workspace } : {}),
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok)
    throw Error(
      (await res.json().catch(() => null))?.error ||
        "Request failed. Try again later.",
    );
  return res.json();
}
let role = "owner";
const design = editor({ field, run, status, changed: () => (dirty = true) });
const resetVersions = versions({
  api,
  run,
  status,
  current: () => current,
  read: config,
  load: (c) => {
    populate(c);
    dirty = true;
  },
});
const base = {
  environment: "production",
  retentionDays: 180,
  name: "",
  origin: "",
  vendors: "",
  privacyUrl: "",
  purposes: ["analytics"],
  locale: "auto",
  expiresInDays: 180,
  position: "left",
  theme: "auto",
  rules: [],
};
for (const lang of ["auto", ...Object.keys(translations)])
  field("locale").add(
    new Option(
      lang === "auto"
        ? "Browser preference"
        : new Intl.DisplayNames([lang], { type: "language" }).of(lang) +
            " · " +
            lang,
      lang,
    ),
  );
for (const p of purposes) {
  const label = document.createElement("label"),
    input = document.createElement("input");
  input.type = "checkbox";
  input.name = p;
  label.append(input, " " + p);
  $("purposes").append(label);
}
const extra = studio(() => (dirty = true));
$("template").onchange = () => {
  const templates = {
    ga: [
      "Google Analytics 4 measures page visits and traffic sources.",
      ["analytics"],
    ],
    ph: [
      "PostHog measures product usage and can record sessions with your separate permission.",
      ["analytics", "replay"],
    ],
    both: [
      "Google Analytics 4 and PostHog measure site visits and feature use.",
      ["analytics"],
    ],
  };
  const entry = templates[$("template").value];
  if (!entry) return;
  if (
    field("vendors").value &&
    !confirm("Replace your vendor disclosure and purposes?")
  ) {
    $("template").value = "";
    return;
  }
  field("vendors").value = entry[0];
  for (const p of purposes) field(p).checked = entry[1].includes(p);
  dirty = true;
};
field("origin").onblur = () => {
  try {
    const url = new URL(field("origin").value);
    if (
      !field("privacyUrl").value &&
      ["https:", "http:"].includes(url.protocol)
    )
      field("privacyUrl").placeholder = url.origin + "/privacy";
  } catch {}
};
function config() {
  const c = { ...base };
  for (const k of Object.keys(c))
    if (k !== "purposes") c[k] = field(k).value.trim();
  c.expiresInDays = Number(c.expiresInDays);
  c.retentionDays = Number(c.retentionDays);
  c.brand = design.read();
  Object.assign(c, extra.read());
  if (!c.purposes.length) throw Error("Select at least one purpose.");
  try {
    c.rules = JSON.parse(c.rules);
  } catch {
    throw Error(
      "Regional overrides must contain valid JSON. Use Insert example for a starting point.",
    );
  }
  if (!Array.isArray(c.rules)) throw Error("Rules must be an array.");
  for (const [i, r] of c.rules.entries()) {
    if (
      !Array.isArray(r?.regions) ||
      !r.regions.length ||
      r.regions.some(
        (v) => typeof v !== "string" || !/^[A-Z]{2}(-[A-Z0-9]{1,3})?$/.test(v),
      ) ||
      !Array.isArray(r.purposes) ||
      !r.purposes.length ||
      r.purposes.some((p) => !purposes.includes(p)) ||
      new Set(r.purposes).size !== r.purposes.length ||
      !Number.isInteger(r.expiresInDays) ||
      r.expiresInDays < 1 ||
      r.expiresInDays > 3650
    )
      throw Error(
        "Rule " +
          (i + 1) +
          " needs valid regions, unique purposes and a duration from 1 to 3650 days.",
      );
  }
  const url = new URL(c.origin);
  if (![url.origin, url.origin + "/"].includes(c.origin))
    throw Error("Enter a site origin without a path.");
  if (
    url.protocol !== "https:" &&
    !["127.0.0.1", "localhost"].includes(url.hostname)
  )
    throw Error("Use HTTPS for public sites.");
  c.origin = url.origin;
  return c;
}
function populate(source) {
  const c = { ...base, ...source };
  $("region").value = "";
  for (const k of Object.keys(base))
    if (k !== "purposes")
      field(k).value = k === "rules" ? JSON.stringify(c.rules, null, 2) : c[k];
  for (const p of purposes) field(p).checked = c.purposes.includes(p);
  design.reset(c);
  extra.reset(c);
}
function edit(project) {
  dirty = false;
  current = project;
  $("templates").hidden = !!project;
  $("scanner").value = "";
  $("suggestions").hidden = true;
  $("template").value = "";
  snapshot = null;
  report(null);
  $("verification").textContent = "";
  $("monitorState").textContent = "Checking…";
  $("health").replaceChildren();
  $("runs").replaceChildren();
  $("command").textContent = "";
  $("projectTitle").textContent = project?.config.name || "New project";
  $("subtitle").textContent = project
    ? project.config.origin + " · Revision " + project.revision
    : "Start with the domain where your notice will appear.";
  guide();
  preview?.destroy();
  status("");
  resetVersions();
  $("versions").hidden = sample || !project;
  populate(project?.config || base);
  $("projects").replaceChildren();

  for (const item of projects) {
    const b = document.createElement("button");
    b.textContent =
      item.config.name +
      " · v" +
      item.revision +
      (item.config.environment === "staging" ? " · Staging" : "");
    b.classList.toggle("selected", item === project);
    b.onclick = () => switchProject(item);
    $("projects").append(b);
  }
  $("save").textContent = sample
    ? "Save in memory"
    : project
      ? "Publish revision"
      : "Create project";
  for (const b of $("tabs").children)
    b.disabled =
      b.dataset.tab !== "settings" &&
      (!project || (sample && b.dataset.tab !== "audit"));
  tab("settings");
  if (project && !sample)
    refresh().catch((e) => {
      if (current === project) status(e.message);
    });
}
function switchProject(project) {
  if ($("save").disabled && role !== "viewer") return;
  if (dirty && !confirm("Discard your unsaved changes?")) return;
  edit(project);
}
function open() {
  $("app").hidden = false;
  $("welcome").hidden = true;
  $("logout").hidden = false;
  edit(projects[0]);
}
$("logout").onclick = run(async () => {
  if (dirty && !confirm("Discard unsaved changes and sign out?")) return;
  dirty = false;
  $("app").hidden = true;
  $("governance").replaceChildren();
  $("logout").hidden = true;
  const revoke = key.startsWith("cu_") ? api("auth/logout", "POST", {}) : null;
  key = "";
  workspace = "";
  try {
    sessionStorage.removeItem("consentui-workspace");
  } catch {}
  try {
    await revoke;
  } catch {
    alert(
      "Signed out locally. Server sign-out could not be confirmed. Use the recovery key to revoke all passkeys if needed.",
    );
  } finally {
    location.reload();
  }
});
$("sample").onclick = () => {
  sample = true;
  $("plan").textContent = "SAMPLE · LOCAL CHANGES ONLY";
  projects = [
    {
      id: "sample",
      revision: 1,
      config: {
        ...base,
        name: "Fold Press",
        origin: "https://consent-demo.loiu92.com",
        privacyUrl: "https://consent-demo.loiu92.com/#privacy",
        vendors: "Local shop event simulation. No third-party tracking.",
        purposes: ["analytics", "replay"],
      },
    },
  ];
  open();
};
let supported = false,
  pending;
api("auth/options")
  .then(({ enabled, signup }) => {
    supported =
      enabled &&
      !!window.PublicKeyCredential?.parseCreationOptionsFromJSON &&
      !!window.PublicKeyCredential?.parseRequestOptionsFromJSON;
    $("passkeys").hidden = !supported;
    $("signup").hidden = !signup;
    if (enabled && !supported)
      status(
        "Use a recent browser with passkey support to create a workspace, or sign in with a workspace key.",
      );
  })
  .catch(() => status("Passkey service unavailable. Try your workspace key."));
function backup(start) {
  pending = start;
  $("recovery").value = start?.recovery || "";
  $("backup").hidden = !start;
  $("login").hidden = $("passkeys").hidden = !!start;
  $("sample").disabled = !!start;
}
async function enter(token) {
  key = token;
  projects = await api("projects");
  $("token").value = "";
  const access = await governance({
    api,
    run,
    status,
    key,
    workspace,
    switchWorkspace: async (id) => {
      if (dirty && !confirm("Discard your unsaved changes?")) return;
      const old = workspace;
      workspace = id || "";
      $("app").hidden = true;
      projects = [];
      records = [];
      current = null;
      requestId++;
      for (const id of [
        "overviewRows",
        "rows",
        "code",
        "governance",
        "providerIds",
        "projects",
      ])
        $(id).replaceChildren();
      delete $("providerIds").dataset.project;
      $("overview").open = false;
      try {
        await enter(token);
      } catch (error) {
        workspace = old;
        await enter(token);
        throw error;
      }
    },
  });
  role = access.role;
  $("accessPanel").hidden = $("overview").hidden = false;
  $("overview").ontoggle = run(async () => {
    if ($("overview").open)
      overview(await api("overview"), projects, switchProject);
  });
  for (const id of ["new", "save", "saveDraft", "dropDraft"])
    $(id).disabled = role === "viewer";
  $("setup").hidden = role !== "owner";
  open();
  if (role !== "owner") {
    $("plan").textContent = role.toUpperCase() + " · WORKSPACE";
    return;
  }
  $("attach").hidden = $("revoke").hidden = !supported || key.startsWith("cu_");
  const billing = await api("billing");
  $("plan").textContent = billing.plan.toUpperCase() + " · WORKSPACE";
  $("upgrade").hidden = !billing.configured || billing.plan !== "Free";
  if (billing.sandbox) $("upgrade").textContent = "Try Pro in sandbox ↗";
  $("portal").hidden = !billing.customer;
}
function access(fn) {
  return run(async () => {
    if ($("welcome").inert) return;
    $("welcome").inert = true;
    try {
      await fn();
    } finally {
      $("welcome").inert = false;
      if (pending) $("recovery").select();
    }
  });
}
$("login").onsubmit = access(() => enter($("token").value.trim()));
$("signup").onclick = access(async () =>
  backup(await api("auth/start", "POST", { action: "signup" })),
);
$("cancel").onclick = () => backup();
$("finish").onclick = access(async () => {
  let result;
  try {
    result = await passkey(api, "signup", pending);
  } catch {
    throw Error(
      "Could not confirm signup. Try the saved key first. If it fails, create a new workspace and save the new key.",
    );
  } finally {
    backup();
  }
  await enter(result.session);
});
$("signin").onclick = access(async () =>
  enter((await passkey(api, "login")).session),
);
$("attach").onclick = run(async () => {
  await passkey(api, "attach");
  status("Passkey added. Sign out to test it.");
});
$("revoke").onclick = run(async () => {
  if (
    !confirm(
      "Remove all passkeys and end all passkey sessions? Your workspace key will still work.",
    )
  )
    return;
  await api("auth/revoke", "POST", {});
  status("All passkeys and sessions removed.");
});
$("portal").onclick = run(async () => {
  location.href = (await api("billing/portal", "POST")).url;
});
$("upgrade").onclick = run(async () => {
  location.href = (await api("billing", "POST")).url;
});
$("new").onclick = () => switchProject();
form.addEventListener("input", (e) => {
  if (!["region", "market"].includes(e.target.id)) dirty = true;
});
window.addEventListener("beforeunload", (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = true;
  }
});
$("verify").onclick = $("refresh").onclick = run(refresh);
$("copyKey").onclick = run(async () => {
  const project = current;
  const { key } = await api("projects/" + project.id + "/monitor-key");
  if (current !== project) return;
  await navigator.clipboard.writeText(key);
  status("Upload key copied. Store it as a CI secret.");
});
$("example").onclick = () => {
  dirty = true;
  field("rules").value = JSON.stringify(
    [{ regions: ["US-CA"], purposes: ["analytics"], expiresInDays: 90 }],
    null,
    2,
  );
  $("region").value = "US-CA";
};
$("preview").onclick = run(() => {
  if (!form.reportValidity()) return;
  const c = config();
  preview?.destroy();
  const container = document.createElement("div");
  document.body.append(container);
  if ($("viewport").value) {
    container.className = "screen";
    container.dataset.width = $("viewport").value;
  }
  const policy = resolvePolicy(c, $("region").value);
  preview = mountConsent(
    {
      ...c,
      ...policy,
      volatile: true,
      messages: c.copy?.[resolveLocale(policy.locale || c.locale)],
      storageKey: "preview",
      policyVersion: crypto.randomUUID(),
      onChange() {},
      onDecision: (d) => {
        if (sample && current) {
          current.events = [d, ...(current.events || [])].slice(0, 20);
          guide();
        }
        status(
          "Preview saved locally · " +
            (purposes.filter((p) => d.choice[p]).join(", ") ||
              "All optional purposes off"),
        );
      },
    },
    container,
  );
  const destroy = preview.destroy;
  preview.destroy = () => {
    destroy();
    container.remove();
  };
});
form.onsubmit = run(async () => {
  if (role === "viewer") throw Error("Viewer access is read-only.");
  const c = config(),
    old = current;
  if (old && JSON.stringify(c) === JSON.stringify({ ...base, ...old.config })) {
    status("No changes to publish.");
    dirty = false;
    return;
  }
  if (
    !sample &&
    old &&
    !confirm("Publish a new version? Returning visitors will be asked again.")
  )
    return;
  $("save").disabled = true;
  try {
    const result = sample
      ? {
          id: crypto.randomUUID(),
          revision: (old?.revision || 0) + 1,
          config: c,
        }
      : await api(
          old ? "projects/" + old.id : "projects",
          old ? "PUT" : "POST",
          { ...c, revision: old?.revision },
        );
    projects = [result, ...projects.filter((p) => p !== old)];
    edit(result);
    if (!sample) await tab("install");
    status(
      sample ? "Saved until reload." : "Published revision " + result.revision,
    );
  } finally {
    $("save").disabled = false;
  }
});
async function tab(name) {
  if (name !== "settings") {
    preview?.destroy();
    preview = null;
  }
  status("");
  for (const b of $("tabs").children) {
    $(b.dataset.tab).hidden = b.dataset.tab !== name;
    b.classList.toggle("selected", b.dataset.tab === name);
    b.setAttribute("aria-pressed", String(b.dataset.tab === name));
  }
  if (name === "monitor") await refresh();
  if (name === "install") $("siteName").textContent = current.config.origin;
  if (name === "install") install(current);
  if (name === "audit") {
    records = [];
    $("rows").replaceChildren();
    for (const id of ["history", "export", "more"]) $(id).hidden = sample;
    $("recordHelp").textContent = sample
      ? "Preview only. These choices are unsigned and stay in this tab."
      : recordHelp;
    if (sample) {
      if (!current?.events?.length)
        $("rows").textContent = "Use Preview notice to make a sample choice.";
      for (const event of current?.events || []) {
        const entry = document.createElement("pre");
        entry.textContent =
          new Date(event.time).toLocaleString() +
          " · " +
          (purposes.filter((p) => event.choice[p]).join(", ") ||
            "Rejected all");
        $("rows").append(entry);
      }
    } else await more();
  }
}
for (const b of $("tabs").children) b.onclick = run(() => tab(b.dataset.tab));
$("copy").onclick = run(async () => {
  await navigator.clipboard.writeText($("code").textContent);
  status("Copied");
});
async function more() {
  const project = current;
  const offset = records.length;
  const batch = await api(
    "projects/" +
      project.id +
      "/receipts" +
      (records.length ? "?before=" + records.at(-1).seq : ""),
  );
  if (
    project !== current ||
    records.length !== offset ||
    sample ||
    $("audit").hidden
  )
    return;
  records.push(...batch);
  $("more").hidden = batch.length < 100;
  if (!records.length) $("rows").textContent = "No receipts yet.";
  for (const r of batch) {
    const d = JSON.parse(r.payload),
      row = document.createElement("details"),
      title = document.createElement("summary"),
      pre = document.createElement("pre");
    title.textContent =
      new Date(d.created).toLocaleString() +
      " · v" +
      d.revision +
      " · " +
      (r.valid ? "Verified" : "Unverified");
    pre.textContent = JSON.stringify({ ...d, signature: r.signature }, null, 2);
    row.append(title, pre);
    $("rows").append(row);
  }
}
$("more").onclick = run(more);
function download(data, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  a.download = name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$("export").onclick = () => download(records, "loaded-receipts");
$("history").onclick = run(async () =>
  download(await api("projects/" + current.id + "/history"), "notice-history"),
);

$("scanner").onchange = run(async () => {
  const file = $("scanner").files[0];
  $("suggestions").hidden = true;
  if (!file || file.size > 1024 * 1024)
    throw Error("Choose a scanner JSON file up to 1 MB.");
  const { origin, suggestions } = inventory(
    JSON.parse(await file.text()),
    field("origin").value.trim(),
    vendors,
  );
  const url = new URL(origin);
  if (
    url.origin !== origin ||
    url.protocol !== "https:" ||
    !Array.isArray(suggestions?.vendors) ||
    !Array.isArray(suggestions.cookies)
  )
    throw Error("Expected an HTTPS site scan.");
  if ($("scanner").files[0] !== file) return;
  const seen = vendors.filter((v) =>
    suggestions.vendors.some((s) => s?.name === v.name),
  );
  const names = seen.map((v) => v.name + " (" + v.purpose + ")");
  $("declaration").textContent = [
    origin,
    ...names,
    "Cookie names for review",
    ...suggestions.cookies
      .slice(0, 100)
      .map((c) => String(c?.name).slice(0, 128)),
  ].join("\n");
  $("suggestions").hidden = false;
  $("useScan").disabled = !seen.length;
  $("useScan").onclick = run(() => {
    if (
      field("origin").value &&
      new URL(field("origin").value).origin !== origin
    )
      throw Error("This scan belongs to another site.");
    if (
      field("vendors").value &&
      !confirm("Replace the vendor disclosure and purposes?")
    )
      return;
    field("origin").value = origin;
    field("vendors").value = names.join(", ");
    for (const purpose of purposes)
      field(purpose).checked = seen.some(
        (v) =>
          v.purpose === purpose ||
          (purpose === "analytics" && v.purpose === "replay"),
      );
    dirty = true;
    status(
      "Review purposes and explain each vendor in your own words. Check Tag Manager contents separately.",
    );
  });
});
