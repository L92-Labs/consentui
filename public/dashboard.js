import {
  mountConsent,
  translations,
  purposes,
  resolvePolicy,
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
    method,
    headers: {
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
const base = {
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
  field("locale").add(new Option(lang, lang));
for (const p of purposes) {
  const label = document.createElement("label"),
    input = document.createElement("input");
  input.type = "checkbox";
  input.name = p;
  label.append(input, " " + p);
  $("purposes").append(label);
}
function config() {
  const c = { ...base };
  for (const k of Object.keys(c))
    if (k !== "purposes") c[k] = field(k).value.trim();
  c.expiresInDays = Number(c.expiresInDays);
  c.purposes = purposes.filter((p) => field(p).checked);
  if (!c.purposes.length) throw Error("Select at least one purpose.");
  c.rules = JSON.parse(c.rules);
  if (!Array.isArray(c.rules)) throw Error("Rules must be an array.");
  const url = new URL(c.origin);
  if (![url.origin, url.origin + "/"].includes(c.origin))
    throw Error("Enter a site origin without a path.");
  c.origin = url.origin;
  return c;
}
function edit(project) {
  current = project;
  preview?.destroy();
  status("");
  const c = project?.config || base;
  $("region").value = "";
  for (const k of Object.keys(base))
    if (k !== "purposes")
      field(k).value = k === "rules" ? JSON.stringify(c.rules, null, 2) : c[k];
  for (const p of purposes) field(p).checked = c.purposes.includes(p);
  $("projects").replaceChildren();
  for (const item of projects) {
    const b = document.createElement("button");
    b.textContent = item.config.name + " · v" + item.revision;
    b.classList.toggle("selected", item === project);
    b.onclick = () => edit(item);
    $("projects").append(b);
  }
  $("save").textContent = sample
    ? "Save in memory"
    : project
      ? "Publish revision"
      : "Create project";
  for (const b of $("tabs").children)
    b.disabled = b.dataset.tab !== "settings" && (!project || sample);
  tab("settings");
}
function open() {
  $("app").hidden = false;
  $("welcome").hidden = true;
  $("logout").hidden = false;
  edit(projects[0]);
}
$("logout").onclick = () => location.reload();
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
$("login").onsubmit = run(async () => {
  key = $("token").value.trim();
  projects = await api("projects");
  $("token").value = "";
  open();
  const billing = await api("billing");
  $("plan").textContent = billing.plan.toUpperCase() + " · WORKSPACE";
  $("upgrade").hidden = !billing.configured || billing.plan !== "Free";
});
$("upgrade").onclick = run(async () => {
  location.href = (await api("billing", "POST")).url;
});
$("new").onclick = () => edit();
$("example").onclick = () => {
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
  preview = mountConsent({
    ...c,
    ...resolvePolicy(c, $("region").value),
    storageKey: "preview",
    policyVersion: crypto.randomUUID(),
    onChange() {},
    onDecision: (d) =>
      status(
        "Preview saved locally · " +
          (purposes.filter((p) => d.choice[p]).join(", ") ||
            "All optional purposes off"),
      ),
  });
});
form.onsubmit = run(async () => {
  const c = config(),
    old = current;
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
  status("");
  for (const b of $("tabs").children) {
    $(b.dataset.tab).hidden = b.dataset.tab !== name;
    b.classList.toggle("selected", b.dataset.tab === name);
  }
  if (name === "install")
    $("code").textContent =
      `<link rel="stylesheet" href="${location.origin}/style.css">
<script type="module">
  import { connect } from "${location.origin}/client.js"
  const consent = await connect("${current.id}", choice => {
    // Only start permitted services. Stop them on withdrawal.
    console.log(choice)
  })
</script>`;
  if (name === "audit") {
    records = [];
    $("rows").replaceChildren();
    await more();
  }
}
for (const b of $("tabs").children) b.onclick = run(() => tab(b.dataset.tab));
$("copy").onclick = run(async () => {
  await navigator.clipboard.writeText($("code").textContent);
  status("Copied");
});
async function more() {
  const project = current;
  const batch = await api(
    "projects/" +
      project.id +
      "/receipts" +
      (records.length ? "?before=" + records.at(-1).seq : ""),
  );
  if (project !== current) return;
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
