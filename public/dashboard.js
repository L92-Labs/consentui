import { scanVendors as vendors } from "./signals.js";
import { orselle, looks } from "./looks.js";
import { builder } from "./builder.js";
import { setupAgency } from "./agency.js";
import { compareNotices } from "./compare.js";
import { projectCanvas } from "./canvas.js";
import { bulletins } from "./bulletins.js";
import { inventory, parseInventory } from "./import.js";
import { studio, report } from "./studio.js";
import { governance } from "./governance.js";
import { editor } from "./editor.js";
import { renderOverviewLoading,renderOverviewError,renderOverview, renderDecisions, sampleRows } from "./overview.js";
import { managePasskeys } from "./passkeys.js";
import { localizeTree, watchLocale } from "./ui-copy.js";
import { versions } from "./versions.js";
import { install } from "./install.js";
import { passkey } from "./access.js";
import { renderChecks } from "./monitor.js";
import { mountAssistant } from "./assistant.js";
import { scanDraft } from "./scan-draft.js";
import {
  mountConsent,
  contrastWithWhite,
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
const titles = {
  overview: "Overview",
  projects: "Projects",
  decisions: "Decisions",
  passkeys: "Passkeys",
};
let shown = "projects",
  rows = [],
  overviewSeq = 0;
// ---------- Shell copy: English/French navigation and welcome ----------
// Only the shell (navigation, welcome, start guide, footer) is translated
// here; ui-copy.js covers editor, overview, decisions and agency phrases.
// English stays the source. Choice persists per browser.
const shellCopy = {
  en: {
    skip: "Skip to content",
    siteNav: "ConsentUI",
    navProduct: "Product",
    navChecker: "Free checker",
    navTemplates: "Templates",
    eyebrow: "Consent management for websites",
    welcomeTitle: "One place for\nprivacy choices.",
    "lede.individual":
      "Publish notices, test regional rules and review signed consent records across your sites.",
    "lede.agency":
      "Run consent for every client from one workspace, with separate client spaces and branded reports.",
    audienceLegend: "Who are you setting up for?",
    audIndividual: "My own sites",
    audIndividualHint: "A business, shop or blog",
    audAgency: "Client sites",
    audAgencyHint: "Agency or freelancer",
    stepsTitle: "How it works",
    onboardLabel: "Get set up",
    "steps.individual": [
      ["Create a workspace", "Sign in with a passkey or a workspace key."],
      ["Design your notice", "Start from a template, then set purposes and your privacy policy."],
      ["Install and verify", "Add one snippet, then confirm signed receipts arrive."],
    ],
    "steps.agency": [
      ["Create your agency workspace", "One sign-in for you and your team."],
      ["Add a space per client", "Keep each client’s sites, records and access apart."],
      ["Share branded reports", "Send consent health reports under your own logo."],
    ],
    ctaTemplates: "Explore banner templates ↗",
    ctaSample: "Explore a sample project",
    ctaHint: "No key needed. Try a banner and see how choices are recorded.",
    exploreNav: "Explore ConsentUI",
    linkProduct: "How ConsentUI works",
    linkChecker: "Check a site for free",
    passkeyTitle: "Start with a passkey",
    passkeyHint: "Use your device lock or password manager. No email required.",
    keyTitle: "Use a workspace key",
    keyLabel: "Workspace key",
    keyPlaceholder: "Enter your private access key",
    keySubmit: "Open workspace →",
    specimenCaption: "Illustration of a notice and its signed receipt",
    viewsNav: "Dashboard",
    viewOverview: "Overview",
    viewProjects: "Projects",
    viewDecisions: "Decisions",
    viewPasskeys: "Passkeys",
    signOut: "Sign out",
    guideTitle: "Get started",
    guideSwitch: "Workspace type",
    "guideLede.individual": "Three steps to a live, verified notice.",
    "guideLede.agency": "Set up client spaces, then publish a notice for each client site.",
    "guide.individual": [
      ["Create your first project", "Name the site and add its origin.", ""],
      ["Install the snippet", "Paste one line on each page, then check for receipts.", ""],
      ["Check your live site", "See what loads before consent with the free checker.", "checker"],
    ],
    "guide.agency": [
      ["Add a client workspace", "Each client gets separate sites, records and access.", "agency"],
      ["Create a project per client site", "Publish a notice for each client domain.", ""],
      ["Audit a client site", "Run the free checker before and after you install.", "checker"],
    ],
    actAgency: "Open client workspaces",
    actAgencyInfo: "See agency features ↗",
    actChecker: "Open the free checker ↗",
    railEmpty: "Published sites appear here.",
    railEmptyAgency: "Add one project per client site. Client workspaces live in Overview.",
    recordsInstall: "Open install steps",
    footHome: "ConsentUI home",
    footChecker: "Free checker",
    footGallery: "Banner gallery",
    footEditions: "Editions",
    footStatus: "Status",
    footGuide: "Guide ↗",
    footDetectors: "Detection directory ↗",
    footShortcuts: "Keyboard shortcuts",
    langSwitch: ["FR", " · Français", "Afficher en français", "fr"],
  },
  fr: {
    skip: "Aller au contenu",
    siteNav: "ConsentUI",
    navProduct: "Produit",
    navChecker: "Vérificateur gratuit",
    navTemplates: "Modèles",
    eyebrow: "Gestion du consentement pour vos sites",
    welcomeTitle: "Le consentement,\nau même endroit.",
    "lede.individual":
      "Publiez vos bandeaux, testez les règles par région et consultez des preuves de consentement signées pour tous vos sites.",
    "lede.agency":
      "Gérez le consentement de chaque client depuis un seul espace, avec des espaces clients séparés et des rapports à votre marque.",
    audienceLegend: "Pour qui configurez-vous ConsentUI\u00a0?",
    audIndividual: "Mes propres sites",
    audIndividualHint: "Entreprise, boutique ou blog",
    audAgency: "Sites clients",
    audAgencyHint: "Agence ou freelance",
    stepsTitle: "Comment ça marche",
    onboardLabel: "Bien démarrer",
    "steps.individual": [
      ["Créez un espace de travail", "Connectez-vous avec une passkey ou une clé d’espace."],
      ["Concevez votre bandeau", "Partez d’un modèle, puis réglez les finalités et votre politique de confidentialité."],
      ["Installez et vérifiez", "Ajoutez un seul extrait de code, puis vérifiez l’arrivée des reçus signés."],
    ],
    "steps.agency": [
      ["Créez l’espace de votre agence", "Une seule connexion pour vous et votre équipe."],
      ["Ajoutez un espace par client", "Séparez les sites, les preuves et les accès de chaque client."],
      ["Partagez des rapports à votre marque", "Envoyez des rapports de conformité avec votre logo."],
    ],
    ctaTemplates: "Voir les modèles de bandeaux ↗",
    ctaSample: "Essayer un projet d’exemple",
    ctaHint: "Sans clé. Testez un bandeau et voyez comment les choix sont enregistrés.",
    exploreNav: "Découvrir ConsentUI",
    linkProduct: "Découvrir ConsentUI",
    linkChecker: "Vérifier un site gratuitement",
    passkeyTitle: "Commencez avec une passkey",
    passkeyHint:
      "Utilisez le verrouillage de votre appareil ou votre gestionnaire de mots de passe. Aucun e-mail requis.",
    keyTitle: "Utiliser une clé d’espace",
    keyLabel: "Clé d’espace de travail",
    keyPlaceholder: "Votre clé d’accès privée",
    keySubmit: "Ouvrir l’espace →",
    specimenCaption: "Illustration d’un bandeau et de son reçu signé",
    viewsNav: "Tableau de bord",
    viewOverview: "Aperçu",
    viewProjects: "Projets",
    viewDecisions: "Décisions",
    viewPasskeys: "Passkeys",
    signOut: "Déconnexion",
    guideTitle: "Premiers pas",
    guideSwitch: "Type d’espace",
    "guideLede.individual": "Trois étapes pour un bandeau en ligne et vérifié.",
    "guideLede.agency": "Créez les espaces clients, puis publiez un bandeau pour chaque site client.",
    "guide.individual": [
      ["Créez votre premier projet", "Nommez le site et ajoutez son origine.", ""],
      ["Installez l’extrait de code", "Collez une ligne sur chaque page, puis vérifiez les reçus.", ""],
      ["Vérifiez votre site en ligne", "Voyez ce qui se charge avant le consentement avec le vérificateur gratuit.", "checker"],
    ],
    "guide.agency": [
      ["Ajoutez un espace client", "Chaque client a ses propres sites, preuves et accès.", "agency"],
      ["Créez un projet par site client", "Publiez un bandeau pour chaque domaine client.", ""],
      ["Auditez un site client", "Lancez le vérificateur gratuit avant et après l’installation.", "checker"],
    ],
    actAgency: "Ouvrir les espaces clients",
    actAgencyInfo: "Voir les fonctions agence ↗",
    actChecker: "Ouvrir le vérificateur gratuit ↗",
    railEmpty: "Vos sites publiés apparaissent ici.",
    railEmptyAgency: "Ajoutez un projet par site client. Les espaces clients sont dans l’Aperçu.",
    recordsInstall: "Voir l’installation",
    footHome: "Accueil ConsentUI",
    footChecker: "Vérificateur gratuit",
    footGallery: "Galerie de bandeaux",
    footEditions: "Éditions",
    footStatus: "État du service",
    footGuide: "Guide ↗",
    footDetectors: "Annuaire des détecteurs ↗",
    footShortcuts: "Raccourcis clavier",
    langSwitch: ["EN", " · English", "Show in English", "en"],
  },
};
function stored(name) {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}
function keep(name, value) {
  try {
    localStorage.setItem(name, value);
  } catch {}
}
let uiLang =
  stored("consentui-ui-lang") ||
  (/^fr\b/i.test(navigator.language || "") ? "fr" : "en");
if (!shellCopy[uiLang]) uiLang = "en";
let audience = stored("consentui-audience") === "agency" ? "agency" : "individual";
const t = (k) => shellCopy[uiLang][k] ?? shellCopy.en[k] ?? "";
function setLines(node, text) {
  node.replaceChildren();
  String(text)
    .split("\n")
    .forEach((part, i) => {
      if (i) node.append(document.createElement("br"));
      node.append(part);
    });
}
function renderSteps(list, items, actions) {
  list.replaceChildren(
    ...items.map(([title, text, act]) => {
      const li = document.createElement("li");
      const body = el("div", null, "step-body");
      body.append(el("b", title), el("span", text));
      li.append(body);
      const control = actions?.(act);
      if (control) body.append(control);
      return li;
    }),
  );
}
function guideAction(kind) {
  if (kind === "checker") {
    const a = el("a", t("actChecker"), "out");
    a.href = "/checker/";
    return a;
  }
  if (kind === "agency") {
    if ($("agency").hidden) {
      const a = el("a", t("actAgencyInfo"), "out");
      a.href = "/home/";
      return a;
    }
    const b = el("button", t("actAgency"), "primary");
    b.type = "button";
    b.onclick = () => {
      $("agency").open = true;
      $("agency").scrollIntoView({ block: "start" });
      $("agency").querySelector("summary")?.focus({ preventScroll: true });
    };
    return b;
  }
  return null;
}
function renderGuide() {
  const box = $("startGuide");
  box.hidden =
    $("app").hidden || sample || projects.length > 0 || role === "viewer";
  if (box.hidden) return;
  $("startGuideLede").textContent = t("guideLede." + audience);
  for (const b of box.querySelectorAll("[data-audience]"))
    b.setAttribute("aria-pressed", String(b.dataset.audience === audience));
  renderSteps($("startSteps"), t("guide." + audience), guideAction);
}
function renderWelcome() {
  $("welcomeLede").textContent = t("lede." + audience);
  renderSteps($("welcomeSteps"), t("steps." + audience));
  for (const input of document.querySelectorAll('input[name="audience"]'))
    input.checked = input.value === audience;
}
function setAudience(value) {
  audience = value === "agency" ? "agency" : "individual";
  keep("consentui-audience", audience);
  renderWelcome();
  renderGuide();
  if (!$("app").hidden) renderRail(current);
}
function applyShellCopy() {
  document.documentElement.lang = uiLang;
  for (const node of document.querySelectorAll("[data-t]")) {
    const key = node.dataset.t;
    if (key.includes(".")) continue;
    setLines(node, t(key));
  }
  for (const node of document.querySelectorAll("[data-t-label]"))
    node.setAttribute("aria-label", t(node.dataset.tLabel));
  $("token").placeholder = t("keyPlaceholder");
  const [code, name, title, lang] = t("langSwitch");
  const sw = $("uiLang");
  sw.lang = lang;
  sw.title = title;
  sw.querySelector(".lang-code").textContent = code;
  sw.querySelector(".sr").textContent = name;
  if (titles[shown] && !$("app").hidden)
    $("viewTitle").textContent = viewName(shown);
  renderWelcome();
  renderGuide();
  localizeTree($("main"), uiLang);
}
watchLocale($("main"), () => uiLang);
const viewName = (id) => t("view" + id[0].toUpperCase() + id.slice(1)) || titles[id];
$("uiLang").onclick = () => {
  uiLang = uiLang === "fr" ? "en" : "fr";
  keep("consentui-ui-lang", uiLang);
  applyShellCopy();
};
for (const input of document.querySelectorAll('input[name="audience"]'))
  input.onchange = () => input.checked && setAudience(input.value);
for (const b of $("startGuide").querySelectorAll("[data-audience]"))
  b.onclick = () => setAudience(b.dataset.audience);
// In the signed-in app the brand returns to Overview; signed out it links home.
$("brandHome").onclick = (e) => {
  if ($("views").hidden || e.metaKey || e.ctrlKey || e.shiftKey || e.button)
    return;
  e.preventDefault();
  $("overviewNav").click();
};
function view(name, focus) {
  if (name !== "projects") {
    preview?.destroy();
    preview = null;
  }
  shown = name;
  canvas.visible(name === "projects" && !$("settings").hidden);
  for (const [id, title] of Object.entries(titles)) {
    $(id + "View").hidden = id !== name;
    const nav = $("views").querySelector('[data-view="' + id + '"]');
    if (id === name) nav.setAttribute("aria-current", "page");
    else nav.removeAttribute("aria-current");
    if (id === name) $("viewTitle").textContent = viewName(id) || title;
  }
  const foot = document.querySelector(".foot");
  if (name === "projects") $("sitePicker").append(foot);
  else document.body.append(foot);
  $("new").hidden = name === "passkeys";
  if (focus) $("viewTitle").focus({ preventScroll: true });
  if (name === "overview" || name === "decisions") return loadOverview();
}
const DAY = 86400000;
function period() {
  const f = new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const today = Math.floor(Date.now() / DAY) * DAY;
  return f.formatRange(new Date(today - 29 * DAY), new Date(today)) + " · UTC";
}
async function loadOverview() {
  const seq = ++overviewSeq;
  const list = projects;
  let data;
  const root = $(shown==="decisions"?"decisions":"overview");
  if(!sample)renderOverviewLoading(root);
  try {
    data = sample ? sampleRows(list) : await api("overview");
  } catch(error) {
    if(seq===overviewSeq && list===projects)renderOverviewError(root,{message:error.message,retry:loadOverview});
    return;
  } finally {
    if(seq===overviewSeq)for(const id of ["overview","decisions"])$(id).removeAttribute("aria-busy");
  }
  if (seq !== overviewSeq || list !== projects) return;
  rows = data;
  $("overviewMeta").textContent = period();
  const options = {
    rows,
    projects: list,
    sample,
    open: openProject,
    canCreate: role !== "viewer",
  };
  renderOverview($("overview"), options);
  renderGuide();
  lazyPanel("insights", async (root) => {
    const { insights } = await import("./insights.js");
    if (root.isConnected) await insights(root, { ...options, api, role });
  });
  if (!sample) void bulletins($("bulletins"));
  renderDecisions($("decisions"), options);
}
function lazyPanel(id, render) {
  const panel = $(id + "Panel"),
    body = $(id + "Body");
  panel.hidden = false;
  body.replaceChildren();
  const draw = () => {
    if (!panel.open) return;
    const slot = document.createElement("div");
    body.replaceChildren(slot);
    render(slot).catch(() => {
      slot.textContent =
        "Could not load this section. Close and reopen to retry.";
    });
  };
  panel.ontoggle = draw;
  draw();
}
function openProject(project, section) {
  return run(async () => {
    if (!project || project !== current)
      if (!switchProject(project || undefined)) return;
    await view("projects", true);
    if (section) await tab(section);
    else if (!project) canvas.focusField(field("name"));
  })(new Event("open"));
}
for (const b of $("views").children)
  b.onclick = run(() => view(b.dataset.view, true));
const recordHelp = $("recordHelp").textContent;
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function icon(name) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("class", "i");
  s.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", "#i-" + name);
  s.append(use);
  return s;
}

// ---------- Editor chrome: save state, live glance, counters ----------
function setDirty(value) {
  dirty = value;
  saveState();
  glance();
}
function saveState() {
  const state = $("saveState");
  state.textContent = sample
    ? dirty
      ? "Unsaved · stays in this tab"
      : "Sample · nothing leaves this tab"
    : !current
      ? "New project · not published yet"
      : dirty
        ? "Unpublished changes"
        : "Live · revision " + current.revision;
  $("shortState").textContent = dirty
    ? "Unsaved"
    : sample
      ? "Sample"
      : current
        ? "Live"
        : "New";
  if (current && !sample) {
    $("save").textContent = dirty ? "Publish revision" : "Published";
    $("save").setAttribute(
      "aria-disabled",
      String(!dirty || role === "viewer"),
    );
  } else $("save").removeAttribute("aria-disabled");
  state.dataset.state = !current || dirty ? "pending" : "clean";
}
function rulesCount() {
  try {
    const rows = JSON.parse(field("rules").value || "[]");
    return Array.isArray(rows) ? rows.length : null;
  } catch {
    return null;
  }
}
function glance() {
  canvas.render();
  const rules = rulesCount();
  $("ruleCount").textContent = rules ? String(rules) : "";
  $("swatchDot").style.backgroundColor = $("accent").value || "#173e32";
  const length = field("vendors").value.length;
  $("vendorCount").textContent = length + " / 800";
  $("vendorCount").dataset.near = String(length > 720);
}
form.addEventListener("change", glance);

// ---------- Project rail ----------
function renderRail(project) {
  const list = $("projects");
  $("projectFilter").hidden = projects.length < 6;
  if ($("projectFilter").hidden) $("projectQuery").value = "";
  const query = $("projectQuery").value.trim().toLowerCase();
  $("projectCount").textContent = projects.length
    ? String(projects.length)
    : "";
  list.replaceChildren();
  if (!project) {
    const draft = el("button", null, "proj selected draft");
    draft.type = "button";
    draft.setAttribute("aria-current", "true");
    const mark = el("span", null, "proj-mark");
    mark.append(icon("plus"));
    const text = el("span", null, "proj-text");
    text.append(
      el("b", field("name").value || "New project"),
      el("small", "Not published yet"),
    );
    draft.append(mark, text);
    draft.onclick = () => canvas.focusField(field("name"));
    list.append(draft);
  }
  let shownCount = 0;
  for (const item of ordered()) {
    const { name, origin, environment } = item.config;
    if (query && !(name + " " + origin).toLowerCase().includes(query)) continue;
    shownCount++;
    const b = el("button", null, "proj");
    b.type = "button";
    b.classList.toggle("selected", item.id === project?.id);
    if (item.id === project?.id) b.setAttribute("aria-current", "true");
    const mark = el("span", (name.trim()[0] || "·").toUpperCase(), "proj-mark");
    mark.setAttribute("aria-hidden", "true");
    let host = origin;
    try {
      host = new URL(origin).host;
    } catch {}
    const text = el("span", null, "proj-text");
    const pref = preference(item);
    text.append(
      el("b", (pref.star ? "★ " : "") + name),
      el(
        "small",
        (pref.folder ? pref.folder + " · " : "") +
          host +
          " · v" +
          item.revision,
      ),
    );
    b.append(mark, text);
    if (environment === "staging") b.append(el("span", "Staging", "tag warn"));
    b.onclick = () => switchProject(item);
    list.append(b);
  }
  if (query && !shownCount) list.append(el("p", "No sites match.", "hint"));
  if (!projects.length)
    list.append(
      el("p", t(audience === "agency" ? "railEmptyAgency" : "railEmpty"), "hint rail-empty"),
    );
}
$("projectQuery").oninput = () => renderRail(current);
$("projectQuery").onkeydown = (e) => {
  if (e.key === "Escape" && $("projectQuery").value) {
    e.stopPropagation();
    $("projectQuery").value = "";
    renderRail(current);
  }
};
function pill(text, tone, id) {
  const p = el("span", null, "pill" + (tone ? " " + tone : ""));
  p.append(el("i"), text);
  if (id) p.id = id;
  return p;
}
function header(project) {
  $("siteMark").replaceChildren(
    project
      ? (project.config.name.trim()[0] || "·").toUpperCase()
      : icon("plus"),
  );
  const box = $("projectState");
  box.replaceChildren();
  if (!project) return box.append(pill("Draft", "pending"));
  if (sample)
    return box.append(
      pill("Sample", "pending"),
      pill("Revision " + project.revision),
    );
  const staging = project.config.environment === "staging";
  box.append(
    pill(staging ? "Staging" : "Production", staging ? "warn" : "ok"),
    pill("Revision " + project.revision),
  );
}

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
          () => canvas.focusField(field("name")),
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
  const [, now, total] = /(\d+) of (\d+)/.exec(item[0]) || [0, 4, 3];
  $("steps").replaceChildren(
    ...Array.from({ length: Number(total) }, (_, i) =>
      el("li", null, i + 1 < now ? "done" : i + 1 == now ? "now" : ""),
    ),
  );
  $("guide").dataset.done = String(Number(now) > Number(total));
  $("next").append(icon("arrow"));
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
  const receipts = data.latest
    ? data.granted && data.denied
      ? pill("Both paths received", "ok", "pillReceipts")
      : pill("Receiving receipts", "ok", "pillReceipts")
    : pill("No receipts yet", "pending", "pillReceipts");
  $("pillReceipts")?.remove();
  $("projectState").append(receipts);
  report(data.insights);
  guide();
  const needsReview = renderChecks(data, project);
  assistant.audit(project.id, data.audits?.[0]);
  $("tabs").querySelector('[data-tab="monitor"]').dataset.alert =
    String(needsReview);
  $("verification").textContent = data.latest
    ? "Signed receipt received " +
      new Date(data.latest).toLocaleString() +
      ". " +
      (data.granted ? "Opt-in seen. " : "Awaiting opt-in. ") +
      (data.denied ? "Rejection seen." : "Awaiting rejection.")
    : "No signed receipt for this revision yet. Verify the origin and make a new choice.";
  $("verification").dataset.state = data.latest ? "ok" : "pending";
}
// Messages: info by default, errors from run(). Each new message replays
// the entrance so repeated actions still read as fresh feedback.
function status(s, tone = "info") {
  const el = $("status");
  el.textContent = s;
  el.dataset.tone = tone;
  el.classList.remove("fresh");
  if (s) {
    const dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.setAttribute("aria-label", "Dismiss message");
    dismiss.textContent = "×";
    el.append(dismiss);
    void el.offsetWidth;
    el.classList.add("fresh");
  }
}
$("status").onclick = (event) => {
  if (!event.target.closest("button")) return;
  status("");
  ($("app").hidden ? $("token") : $("viewTitle")).focus({
    preventScroll: true,
  });
};
function run(fn) {
  return async (e) => {
    e.preventDefault();
    status("");
    try {
      await fn(e);
    } catch (error) {
      status(error.message, "error");
      $("status").scrollIntoView({ block: "nearest" });
    }
  };
}
let tabHandle = "";
function saveTab(handle) {
  tabHandle = handle;
  try {
    if (handle)
      sessionStorage.setItem(
        "consentui-workspace",
        JSON.stringify({ handle, workspace }),
      );
    else sessionStorage.removeItem("consentui-workspace");
  } catch {}
}
async function api(path, method = "GET", body, credential = key) {
  const res = await fetch("/api/" + path, {
    signal: AbortSignal.timeout(path.endsWith("/assistant") ? 30000 : path.endsWith("/snapshot") ? 25000 : 12000),
    method,
    headers: {
      ...(workspace ? { "X-ConsentUI-Workspace": workspace } : {}),
      Authorization: credential.startsWith("cu_tab:")
        ? "Session " + credential.slice(7)
        : "Bearer " + credential,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok)
    throw Object.assign(
      Error(
        (await res.json().catch(() => null))?.error ||
          "Request failed. Try again later.",
      ),
      { status: res.status },
    );
  if (path.endsWith("/snapshot") && !body?.discover) return res.blob();
  return res.json();
}
let role = "owner";
// Optional AI guidance: saved projects, owners only, never sample or viewers.
const assistant = mountAssistant({
  root: $("assistant"),
  api,
  locale: () => uiLang,
});
const keys = managePasskeys({
  api: (path, method, body) =>
    api(
      path,
      method,
      body,
      path === "auth/sessions" && tabHandle ? "cu_tab:" + tabHandle : key,
    ),
  status,
  hasChanges: () => dirty,
  signingOut: (pending) => {
    $("app").inert = $("views").inert = $("logout").inert = pending;
  },
  signedOut: () => {
    setDirty(false);
    workspaceGeneration++;
    saveTab("");
    key = workspace = "";
    assistant.reset(null, false);
    $("app").hidden = $("views").hidden = $("logout").hidden = true;
    styleHistory.forget();
    location.reload();
  },
});
const design = editor({ field, run, status, changed: () => setDirty(true) });
const resetVersions = versions({
  api,
  run,
  status,
  current: () => current,
  read: config,
  load: (c) => {
    if (publishing)
      throw Error("Wait for publishing to finish before loading a draft.");
    populate(c);
    setDirty(true);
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
const purposeCopy = {
  analytics: ["Analytics", "Visits, traffic sources and feature use"],
  replay: ["Session replay", "Recordings of how pages are used"],
  preferences: ["Preferences", "Remembered settings such as language"],
  marketing: ["Marketing", "Advertising, retargeting and conversions"],
};
for (const p of purposes) {
  const label = document.createElement("label"),
    input = document.createElement("input");
  input.type = "checkbox";
  input.name = p;
  label.className = "purpose";
  const [title, text] = purposeCopy[p] || [p, ""];
  const copy = el("span", null, "p-text");
  copy.append(el("b", title), el("small", text));
  label.append(input, copy);
  $("purposes").append(label);
}
const extra = studio(() => setDirty(true));
const canvas = projectCanvas(field, extra, api);
const styleHistory = builder(design, field, () => setDirty(true), {
  api,
  status,
  read: config,
  apply: populate,
  project: () => current,
  sample: () => sample,
  dirty: () => dirty,
  busy: () => publishing,
  scope: () => (workspace || "personal") + "|" + (tabHandle || key),
});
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
  setDirty(true);
};
for (const item of looks)
  $("starterLook").add(new Option(item.name, item.name));
$("prepareSite").onclick = run(() => {
  if (current || publishing) return;
  const raw = field("origin").value.trim();
  const url = new URL(raw.includes("://") ? raw : "https://" + raw);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname)
  )
    throw Error("Enter an HTTPS domain such as example.com.");
  if (
    field("privacyUrl").value &&
    !confirm("Apply this design and keep the existing policy link?")
  )
    return;
  field("origin").value = url.origin;
  if (!field("name").value)
    field("name").value = url.hostname.replace(/^www\./, "").slice(0, 80);
  if (!field("privacyUrl").value)
    field("privacyUrl").value = url.origin + "/privacy";
  const item = looks.find((item) => item.name === $("starterLook").value);
  design.apply(item.brand);
  field("theme").value = item.theme;
  field("position").value = item.position;
  $("starterCommand").textContent =
    "node tools/cli.mjs init --site " + url.origin + "/ --output review.json";
  $("layout").dispatchEvent(new Event("input", { bubbles: true }));
  setDirty(true);
  status(
    "Design ready. Verify your privacy URL, then add services or import a scan.",
  );
});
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
  styleHistory.reset();
  extra.reset(c);
}
function edit(project) {
  setDirty(false);
  current = project;
  const staging = projects.filter(
    (p) => p.config.environment === "staging" && p !== project,
  );
  $("promote").hidden =
    !project ||
    sample ||
    role === "viewer" ||
    project.config.environment !== "production" ||
    !staging.length;
  $("staged").replaceChildren(
    ...staging.map(
      (p) => new Option(p.config.name + " · " + p.config.origin, p.id),
    ),
  );
  $("promoteDraft").onclick = run(() => {
    const source = staging.find((p) => p.id === $("staged").value);
    if (!source || publishing || project !== current || $("promote").hidden)
      return;
    if (
      !confirm(
        "Replace editor settings with " +
          source.config.name +
          " revision " +
          source.revision +
          "? Nothing will be published.",
      )
    )
      return;
    const config = structuredClone(source.config);
    for (const k of [
      "name",
      "origin",
      "environment",
      "retentionDays",
      "privacyUrl",
      "privacyEmail",
    ])
      config[k] = project.config[k] ?? "";
    populate(config);
    setDirty(true);
    glance();
    status(
      "Staging settings loaded. Review regional links and vendors before publishing.",
    );
  });
  $("templates").hidden = !!project;
  $("starterLook").selectedIndex = 0;
  $("starterCommand").textContent =
    "node tools/cli.mjs init --site https://your-site.example/ --output review.json";
  $("discover").hidden = !project || !key;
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
    ? project.config.origin
    : "Start with the domain where your notice will appear.";
  $("subtitle").title = project?.config.origin || "";
  header(project);
  delete $("tabs").querySelector('[data-tab="monitor"]').dataset.alert;
  delete $("verification").dataset.state;
  guide();
  preview?.destroy();
  status("");
  resetVersions();
  $("versions").hidden = sample || !project;
  assistant.reset(project, !!key && !workspace && !sample && role === "owner");
  populate(project?.config || base);
  renderRail(project);
  canvas.reset(project, sample);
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
  saveState();
  glance();
  if (project && !sample)
    refresh().catch((e) => {
      if (current === project) status(e.message);
    });
}
function switchProject(project) {
  if ($("save").disabled && role !== "viewer") return false;
  if (dirty && !confirm("Discard your unsaved changes?")) return false;
  edit(project);
  return true;
}
function open() {
  $("app").hidden = false;
  $("welcome").hidden = true;
  $("logout").hidden = false;
  $("views").hidden = false;
  $("shortcuts").parentElement.hidden = false;
  $("projectsNav").hidden = role === "viewer" && !projects.length;
  edit(projects[0]);
}
$("logout").onclick = run(async () => {
  if (dirty && !confirm("Discard unsaved changes and sign out?")) return;
  setDirty(false);
  assistant.reset(null, false);
  workspaceGeneration++;
  keys.reset();
  canvas.clear();
  $("app").hidden = true;
  $("views").hidden = true;
  $("governance").replaceChildren();
  $("switchAccount").hidden = true;
  $("logout").hidden = true;
  const credential = key.startsWith("cu_")
    ? key
    : tabHandle && "cu_tab:" + tabHandle;
  const revoke = credential ? api("auth/logout", "POST", {}, credential) : null;
  key = "";
  workspace = "";
  saveTab("");
  try {
    await revoke;
  } catch {
    alert(
      "Signed out locally. Server sign-out could not be confirmed. Use the recovery key to revoke all passkeys if needed.",
    );
  } finally {
    styleHistory.forget();
    location.reload();
  }
});
$("sample").onclick = () => {
  saveTab("");
  key = workspace = "";
  sample = true;
  assistant.reset(null, false);
  keys.reset();
  $("passkeyNav").hidden = $("passkeysView").hidden = true;
  $("accessPanel").hidden = true;
  $("plan").textContent = "SAMPLE · LOCAL CHANGES ONLY";
  projects = [
    {
      id: "sample",
      revision: 1,
      config: {
        ...base,
        name: "Villa Orselle",
        theme: orselle.theme,
        brand: orselle.brand,
        origin: "https://consent-demo.loiu92.com",
        privacyUrl: "https://consent-demo.loiu92.com/#privacy",
        vendors: "Local shop event simulation. No third-party tracking.",
        purposes: ["analytics", "replay"],
      },
    },
  ];
  open();
  view("projects");
};
let supported = false,
  pending;
let canPersist = false;
const optionsReady = api("auth/options")
  .then(({ enabled, signup }) => {
    canPersist = enabled;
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
  .catch(() =>
    status("Passkey service unavailable. Try your workspace key.", "warn"),
  );
function backup(start) {
  pending = start;
  $("recovery").value = start?.recovery || "";
  $("backup").hidden = !start;
  $("login").hidden = $("passkeys").hidden = !!start;
  $("sample").disabled = !!start;
}
let workspaceGeneration = 0;
async function enter(token, fresh = false) {
  const generation = ++workspaceGeneration;
  assistant.reset(null, false);
  for (const id of ["operations", "insights"]) {
    $(id + "Panel").hidden = true;
    $(id + "Panel").ontoggle = null;
    $(id + "Panel").open = false;
    $(id + "Body").replaceChildren();
  }
  $("agency").hidden = true;
  $("agency").open = false;
  $("agency").ontoggle = null;
  $("clients").replaceChildren();
  key = token;
  $("projectQuery").value = "";
  projects = await api("projects");
  $("token").value = "";
  const picker = $("switchAccount");
  picker.hidden = true;
  picker.replaceChildren();
  let switchTo;
  const access = await governance({
    api,
    run,
    status,
    key,
    workspace,
    projectsChanged: async (latest) => {
      if (generation !== workspaceGeneration) return;
      const selected = latest.find((p) => p.id === current?.id);
      // Keep the editor's original revision for conflict detection if it has edits.
      projects = latest.map((p) =>
        p.id === current?.id && p.revision === current.revision ? current : p,
      );
      if (
        !dirty &&
        !publishing &&
        selected &&
        selected.revision !== current.revision
      )
        edit(selected);
      else if (!current && !dirty && !publishing && projects.length)
        edit(projects[0]);
      else renderRail(current);
      if (shown === "overview" || shown === "decisions") await loadOverview();
    },
    switchWorkspace: (switchTo = async (id) => {
      if (generation !== workspaceGeneration) return;
      if (publishing)
        throw Error(
          "Wait for publishing to finish before switching workspaces.",
        );
      if (dirty && !confirm("Discard your unsaved changes?")) return;
      const old = workspace;
      workspace = id || "";
      assistant.reset(null, false);
      keys.reset();
      canvas.clear();
      $("app").hidden = true;
      projects = [];
      records = [];
      current = null;
      requestId++;
      rows = [];
      overviewSeq++;
      for (const id of [
        "overview",
        "decisions",
        "rows",
        "code",
        "governance",
        "providerIds",
        "projects",
      ])
        $(id).replaceChildren();
      delete $("providerIds").dataset.project;
      try {
        await enter(token);
      } catch (error) {
        workspace = old;
        await enter(token);
        throw error;
      }
    }),
  });
  role = access.role;
  api("account/workspaces")
    .then((groups) => {
      if (generation !== workspaceGeneration || groups.length < 2) return;
      for (const [index, g] of groups.entries())
        picker.add(new Option(g.label + " · " + g.role, index ? g.id : ""));
      picker.value = workspace;
      picker.hidden = false;
      picker.onchange = run(async () => {
        const next = picker.value;
        picker.value = workspace;
        await switchTo(next);
      });
    })
    .catch(() => {});
  $("accessPanel").hidden = false;
  for (const id of ["new", "save", "saveDraft", "dropDraft"])
    $(id).disabled = role === "viewer";
  $("setup").hidden = role !== "owner";
  const personal = role === "owner" && !workspace;
  if (fresh) saveTab("");
  let pageOnly = false;
  if (fresh && personal) {
    await optionsReady;
    if (canPersist) {
      try {
        const { handle } = await api("auth/session", "POST", {});
        saveTab(handle);
      } catch {
        pageOnly = true;
      }
    }
  } else if (tabHandle) saveTab(tabHandle);
  await optionsReady;
  // Passkeys are personal: hidden for team workspaces, non-owners and when off.
  const passkeys = personal && canPersist;
  $("passkeyNav").hidden = $("passkeysView").hidden = !passkeys;
  $("upgrade").hidden = $("portal").hidden = true;
  $("plan").textContent = "";
  open();
  const session = key.startsWith("cu_");
  if (passkeys) keys.load({ session, supported });
  if (passkeys && supported && !session) {
    await view("passkeys");
    status(
      "Signed in with your recovery key. Add a passkey for everyday sign-in.",
    );
  } else if (projects.length || role === "viewer")
    await view("overview").catch((error) => {
      if (generation !== workspaceGeneration) return;
      if (projects.length) return view("projects");
      status(error.message);
    });
  else view("projects");
  if (generation !== workspaceGeneration) return;
  await applyHandoff(generation);
  if (generation !== workspaceGeneration) return;
  if (pageOnly)
    status("Signed in for this page only. Refresh will require sign-in.");
  if (role !== "owner") {
    $("plan").textContent = role.toUpperCase() + " · WORKSPACE";
    return;
  }
  const billing = await api("billing").catch(() => null);
  if (!billing) {
    if (generation === workspaceGeneration)
      $("plan").textContent = "Billing unavailable";
    return;
  }
  if (generation !== workspaceGeneration) return;
  $("plan").textContent = billing.plan.toUpperCase() + " · WORKSPACE";
  $("upgrade").hidden = !billing.configured || billing.plan !== "Free";
  if (billing.sandbox) $("upgrade").textContent = "Try Pro in sandbox ↗";
  $("portal").hidden = !billing.customer;
  if (personal)
    lazyPanel("operations", async (root) => {
      const { operations } = await import("./operations.js");
      if (root.isConnected) await operations(root, { api, billing, projects });
    });
  if (personal)
    setupAgency({
      api,
      switchTo: (id) => run(() => switchTo(id))(new Event("switch")),
      valid: () => generation === workspaceGeneration && !workspace && !sample,
      allowed: billing.portfolio !== false,
      checkout:
        billing.agencyAvailable && billing.plan === "Free"
          ? run(async () => {
              const result = await api("billing/agency", "POST");
              if (generation === workspaceGeneration)
                location.href = result.url;
            })
          : null,
    });
  if (personal && location.hash === "#agency") {
    history.replaceState(null, "", location.pathname + location.search);
    await view("overview");
    if (generation !== workspaceGeneration) return;
    $("agency").open = true;
    $("agency").scrollIntoView();
  }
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
$("login").onsubmit = access(() => enter($("token").value.trim(), true));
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
  await enter(result.session, true);
});
$("signin").onclick = access(async () =>
  enter((await passkey(api, "login")).session, true),
);
$("portal").onclick = run(async () => {
  location.href = (await api("billing/portal", "POST")).url;
});
$("upgrade").onclick = run(async () => {
  location.href = (await api("billing", "POST")).url;
});
$("new").onclick = () => openProject(null);
form.addEventListener("input", (e) => {
  if (
    ![
      "region",
      "market",
      "marketScope",
      "viewport",
      "backdrop",
      "pagePath",
      "framework",
      "copyLang",
      "translateTo",
      "loadStyle",
    ].includes(e.target.id)
  )
    setDirty(true);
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
  status("Upload key copied. Store it as a CI secret.", "ok");
});
$("example").onclick = () => {
  field("rules").value = JSON.stringify(
    [{ regions: ["US-CA"], purposes: ["analytics"], expiresInDays: 90 }],
    null,
    2,
  );
  $("region").value = "US-CA";
  $("region").dispatchEvent(new Event("input"));
  setDirty(true);
};
$("compareNotice").onclick = run(() => {
  if (!form.reportValidity()) return;
  compareNotices(
    current && { ...base, ...current.config },
    config(),
    $("region").value.trim().toUpperCase(),
    $("viewport").value,
    $("siteImage"),
  );
});
$("preview").onclick = run(() => {
  if (!form.reportValidity()) return;
  const c = config();
  preview?.destroy();
  const photo = $("siteImage");
  const container = document.createElement(photo.hidden ? "div" : "dialog");
  document.body.append(container);
  if (!photo.hidden) {
    container.className = "try-site";
    container.setAttribute("aria-label", "Test draft on website screenshot");
    const copy = document.createElement("canvas");
    copy.width = photo.width;
    copy.height = photo.height;
    copy.getContext("2d").drawImage(photo, 0, 0);
    const back = el("button", "Back to editing", "back-to-edit");
    back.type = "button";
    back.onclick = () => preview.destroy();
    container.oncancel = (event) => {
      event.preventDefault();
      preview.destroy();
    };
    container.append(copy, back);
    container.style.width = photo.width + "px";
    container.showModal();
  } else if ($("viewport").value) {
    container.className = "screen";
    container.dataset.width = $("viewport").value;
  }
  const policy = resolvePolicy(c, $("region").value);
  try {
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
            // A fixed privacy launcher would obscure the next guided action.
            if (photo.hidden) {
              const finished = preview;
              queueMicrotask(() => {
                if (preview !== finished) return;
                finished.destroy();
                preview = null;
                $("next").focus();
              });
            }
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
  } catch (error) {
    container.remove();
    throw error;
  }
  const destroy = preview.destroy;
  preview.destroy = () => {
    destroy();
    if (container.open) container.close();
    container.remove();
  };
});
let publishing = false;
form.onsubmit = run(async () => {
  if (publishing || (current && !sample && !dirty)) return;
  if (role === "viewer") throw Error("Viewer access is read-only.");
  const c = config(),
    old = current;
  if (old && JSON.stringify(c) === JSON.stringify({ ...base, ...old.config })) {
    status("No changes to publish.");
    setDirty(false);
    return;
  }
  if (
    !sample &&
    old &&
    !confirm("Publish a new version? Returning visitors will be asked again.")
  )
    return;
  publishing = $("save").disabled = form.inert = true;
  form.setAttribute("aria-busy", "true");
  $("saveState").textContent = "Publishing…";
  $("shortState").textContent = "Saving…";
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
    projects = [
      result,
      ...projects.filter((p) => p.id !== result.id && p.id !== old?.id),
    ];
    edit(result);
    if (!sample) await tab("install");
    status(
      sample ? "Saved until reload." : "Published revision " + result.revision,
      "ok",
    );
  } finally {
    publishing = $("save").disabled = form.inert = false;
    form.removeAttribute("aria-busy");
    saveState();
  }
});
async function tab(name) {
  $("projectsView").dataset.section = name;
  canvas.visible(
    shown === "projects" && name === "settings" && !$("app").hidden,
  );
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
        $("rows").append(
          empty(
            "No sample choices yet",
            "Use Preview notice to make a sample choice.",
          ),
        );
      for (const event of current?.events || []) {
        const entry = el("div", null, "record sample");
        const granted = purposes.filter((p) => event.choice[p]);
        entry.append(
          el("time", new Date(event.time).toLocaleString(), "rec-time num"),
          el("span", " · ", "sr"),
          choiceChips(granted),
          el("span", "Unsigned", "badge muted"),
        );
        $("rows").append(entry);
      }
    } else await more();
  }
}
for (const b of $("tabs").children) b.onclick = run(() => tab(b.dataset.tab));
$("tabs").addEventListener("keydown", (e) => {
  const step = { ArrowRight: 1, ArrowLeft: -1, Home: -99, End: 99 }[e.key];
  if (step === undefined) return;
  const list = [...$("tabs").children].filter((b) => !b.disabled);
  const at = list.indexOf(document.activeElement);
  if (at < 0) return;
  e.preventDefault();
  const next = list[Math.max(0, Math.min(list.length - 1, at + step))];
  next.focus();
  next.click();
});

const shortcuts = $("shortcuts");
const bindings = [...document.querySelectorAll("[aria-keyshortcuts]")].map(
  (button) => [button, button.getAttribute("aria-keyshortcuts")],
);
function showShortcuts() {
  $("keyHints").hidden = !shortcuts.checked;
  $("new").title = shortcuts.checked ? "New project (N)" : "New project";
  for (const [button, key] of bindings) {
    if (shortcuts.checked) button.setAttribute("aria-keyshortcuts", key);
    else button.removeAttribute("aria-keyshortcuts");
  }
}
try {
  shortcuts.checked = localStorage.getItem("consentui-shortcuts") !== "off";
} catch {}
shortcuts.onchange = () => {
  showShortcuts();
  try {
    localStorage.setItem(
      "consentui-shortcuts",
      shortcuts.checked ? "on" : "off",
    );
  } catch {}
};
showShortcuts();
// Keep the same number for each view even when permissions hide a button.
document.addEventListener("keydown", (e) => {
  if (
    !shortcuts.checked ||
    $("app").hidden ||
    e.defaultPrevented ||
    e.isComposing ||
    e.repeat
  )
    return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const target = e.target;
  if (
    target.closest?.(
      "input, textarea, select, [contenteditable], dialog, .consentui",
    ) ||
    document.querySelector("dialog[open]")
  )
    return;
  if (/^[1-4]$/.test(e.key)) {
    const nav = $("views").children[Number(e.key) - 1];
    if (nav && !nav.hidden) {
      e.preventDefault();
      nav.click();
    }
  } else if (e.key === "n" || e.key === "N") {
    if ($("new").hidden || $("new").disabled) return;
    e.preventDefault();
    $("new").click();
  } else if (
    e.key === "/" &&
    shown === "projects" &&
    !$("projectFilter").hidden
  ) {
    e.preventDefault();
    $("sitePicker").showPopover();
    $("projectQuery").focus();
  }
});
$("copy").onclick = run(async () => {
  await navigator.clipboard.writeText($("code").textContent);
  $("copy").dataset.done = "true";
  setTimeout(() => delete $("copy").dataset.done, 1600);
  status("Copied", "ok");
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
  if (records.length)
    $("recordHelp").textContent =
      records.filter((r) => r.valid).length +
      " of " +
      records.length +
      " loaded receipts verified.";
  $("more").hidden = batch.length < 100;
  if (!records.length)
    $("rows").append(
      empty(
        "No receipts yet",
        "Install the snippet and save a choice on your site. Signed receipts appear here.",
        recordActions(),
      ),
    );
  for (const r of batch) {
    const d = JSON.parse(r.payload),
      row = el("details", null, "record" + (r.valid ? "" : " invalid")),
      title = document.createElement("summary"),
      pre = document.createElement("pre");
    title.append(
      el("time", new Date(d.created).toLocaleString(), "rec-time num"),
      el("span", " · ", "sr"),
      el("span", "v" + d.revision, "tag num"),
      el("span", " · ", "sr"),
      choiceChips(purposes.filter((p) => d.choice?.[p])),
      el("span", " · ", "sr"),
      el(
        "span",
        r.valid ? "Verified" : "Unverified",
        "badge" + (r.valid ? "" : " warn"),
      ),
    );
    title.querySelector(".badge").title = r.valid ? "Verified" : "Unverified";
    pre.textContent = JSON.stringify({ ...d, signature: r.signature }, null, 2);
    row.append(title, pre);
    $("rows").append(row);
  }
}
$("more").onclick = run(more);
function choiceChips(granted) {
  const box = el("span", null, "rec-choice");
  if (!granted.length) box.append(el("span", "Rejected all", "chip off"));
  for (const p of granted)
    box.append(el("span", purposeCopy[p]?.[0] || p, "chip"));
  return box;
}
function empty(title, text, actions = []) {
  const box = el("div", null, "blank");
  box.append(el("b", title), el("p", text));
  if (actions.length) {
    const row = el("div", null, "blank-actions");
    row.append(...actions);
    box.append(row);
  }
  return box;
}
function recordActions() {
  const install = el("button", t("recordsInstall"));
  install.type = "button";
  install.onclick = run(() => tab("install"));
  const check = el("a", t("actChecker"), "out");
  check.href = "/checker/";
  return [install, check];
}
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
    throw Error("Choose a JSON or CSV inventory up to 1 MB.");
  const { origin, suggestions } = inventory(
    parseInventory(await file.text()),
    field("origin").value.trim(),
    vendors,
  );
  if ($("scanner").files[0] === file) reviewScan(origin, suggestions);
});
$("discover").onclick = run(async () => {
  const active = current;
  $("suggestions").hidden = true;
  status("Checking the published homepage…");
  const result = await api("projects/" + active.id + "/snapshot", "POST", {
    width: 1024,
    path: "/",
    discover: true,
  });
  if (current !== active) return;
  reviewScan(result.origin, result.suggestions);
  status("Check the suggestions before applying them.");
});
function reviewScan(origin, suggestions) {
  const url = new URL(origin);
  if (
    url.origin !== origin ||
    url.protocol !== "https:" ||
    !Array.isArray(suggestions?.vendors) ||
    !Array.isArray(suggestions.cookies)
  )
    throw Error("Expected an HTTPS site scan.");
  $("scanDraft")?.remove();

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
  for (const [label, values] of [
    ["Possible proxy", suggestions.proxyIndicators],
    ["SDK present", suggestions.sdkSignals],
    ["DNS aliases",suggestions.aliasVendors],
    ["Device APIs",suggestions.deviceAPIs],
    ["Classify these hosts",suggestions.unknownHosts],
  ]) {
    if (Array.isArray(values) && values.length)
      $("declaration").textContent +=
        "\n" +
        label +
        " · " +
        values
          .slice(0, 12)
          .map((value) => String(value).slice(0, 80))
          .join(", ") +
        " (verify manually)";
  }
  const accent = suggestions.accent;
  const useColor =
    typeof accent === "string" &&
    /^#[0-9a-f]{6}$/i.test(accent) &&
    contrastWithWhite(accent) >= 4.5;
  if (useColor) $("declaration").textContent += "\nSuggested color · " + accent;
  $("suggestions").hidden = false;
  const font = ["system", "serif", "mono"].includes(suggestions.font)
    ? suggestions.font
    : null;
  if (font)
    $("declaration").textContent +=
      "\nSuggested type · " +
      font +
      "\nInitial page requests only. Verify tags and cookies separately.";
  $("useScan").disabled = !seen.length && !useColor && !font;
  $("useScan").onclick = run(() => {
    if (
      field("origin").value &&
      new URL(field("origin").value).origin !== origin
    )
      throw Error("This scan belongs to another site.");
    if (
      seen.length &&
      field("vendors").value &&
      !confirm("Replace the vendor disclosure and purposes?")
    )
      return;
    if (font) $("font").value = font;
    if (useColor) $("accent").value = accent;
    if (!field("name").value) field("name").value = url.hostname.slice(0, 80);
    if (!field("privacyUrl").value)
      field("privacyUrl").value = origin + "/privacy";
    field("origin").value = origin;
    if (seen.length) {
      field("vendors").value = names.join(", ");
      for (const purpose of purposes)
        field(purpose).checked = seen.some(
          (v) =>
            v.purpose === purpose ||
            (purpose === "analytics" && v.purpose === "replay"),
        );
    }
    setDirty(true);
    status(
      "Review purposes and explain each vendor in your own words. Check Tag Manager contents separately.",
    );
  });
}

// Hosted checker handoff: origin and catalog vendor names, plus optional
// purpose suggestions for an explicit migration. Clear the fragment before
// waiting in memory for login or session restore.
function readHandoff() {
  if (!location.hash.startsWith("#scan=")) return null;
  const raw = location.hash.slice(6);
  history.replaceState(null, "", location.pathname + location.search);
  try {
    if (raw.length > 16384) return null;
    const data = JSON.parse(decodeURIComponent(raw));
    if (
      !data ||
      typeof data.origin !== "string" ||
      !Array.isArray(data.vendors) ||
      data.vendors.length > 200
    )
      return null;
    const url = new URL(data.origin);
    if (url.protocol !== "https:" || url.origin !== data.origin) return null;
    const names = [];
    for (const name of data.vendors) {
      const hit =
        typeof name === "string" && vendors.find((v) => v.name === name);
      if (hit && !names.includes(hit.name)) names.push(hit.name);
    }
    const migrationPurposes = data.migration === true
      ? purposes.filter((p) => Array.isArray(data.purposes) && data.purposes.includes(p))
      : null;
    return { origin: url.origin, hostname: url.hostname, names, migrationPurposes };
  } catch {
    return null;
  }
}
let handoff = readHandoff();
// Owner-reviewed scan-to-banner draft: only validated catalog names, local
// EN/FR wording, explicit selection and review. Copies into the unsaved form;
// never saves, publishes or calls AI on its own.
function mountScanDraft(pending) {
  const generation = workspaceGeneration;
  const catalog = pending.names
    .map((name) => vendors.find((v) => v.name === name))
    .filter(Boolean)
    .map((v) => ({ name: v.name, purpose: v.purpose }));
  const canAi = () =>
    !!current?.id && !!key && !workspace && !sample && role === "owner";
  $("suggestions").append(
    scanDraft({
      catalog,
      known: purposes,
      locale: uiLang,
      aiAvailable: canAi,
      openAi: () => canAi() && tab("monitor"),
      apply: ({ text, purposes: chosen }) => {
        if (generation !== workspaceGeneration) return;
        const origin = field("origin").value;
        if (origin && new URL(origin).origin !== pending.origin)
          return status("This draft belongs to another site.", "warn");
        if (
          field("vendors").value &&
          !confirm("Replace the vendor disclosure and purposes?")
        )
          return;
        field("vendors").value = text;
        for (const p of purposes) field(p).checked = chosen.includes(p);
        field("vendors").dispatchEvent(new Event("change", { bubbles: true }));
        setDirty(true);
        status(
          "Draft copied into the form. Review the preview, then save when ready. Nothing is published.",
        );
      },
    }),
  );
}
async function applyHandoff(generation) {
  const pending = handoff;
  if (!pending || role === "viewer" || $("new").disabled) return;
  handoff = null;
  try {
    if (!switchProject(undefined)) return;
    await view("projects", true);
    if (generation !== workspaceGeneration) return;
    field("origin").value = pending.origin;
    field("name").value = pending.hostname.slice(0, 80);
    if (pending.migrationPurposes)
      for (const purpose of purposes)
        field(purpose).checked = pending.migrationPurposes.includes(purpose);
    reviewScan(pending.origin, {
      vendors: pending.names.map((name) => ({ name })),
      cookies: [],
    });
    mountScanDraft(pending);
    setDirty(true);
    status(pending.migrationPurposes
      ? "Unsaved migration draft. Review the optional purposes and vendor suggestions before saving."
      : "Check the suggestions before applying them. Nothing is published.");
  } catch (error) {
    status(error.message);
  }
}

// Restore only a validated tab handle. The matching secret stays in an
// HttpOnly cookie. A stale workspace selection must never open another tenant.
async function restoreTab() {
  let saved;
  try {
    saved = JSON.parse(sessionStorage.getItem("consentui-workspace"));
  } catch {
    return;
  }
  if (!/^[a-f0-9]{64}$/.test(saved?.handle)) return;
  $("welcome").inert = true;
  $("welcome").hidden = true;
  status("Restoring your workspace…");
  try {
    await optionsReady;
    workspace = typeof saved.workspace === "string" ? saved.workspace : "";
    tabHandle = saved.handle;
    status("");
    await enter("cu_tab:" + tabHandle);
  } catch (error) {
    if (!$("app").hidden) return;
    $("welcome").hidden = false;
    key = workspace = tabHandle = "";
    if ([401, 403].includes(error.status)) {
      saveTab("");
      status("Session ended. Sign in again.", "warn");
    } else
      status(
        "Could not restore your session. Refresh to retry or sign in again.",
        "error",
      );
  } finally {
    $("welcome").inert = false;
  }
}
restoreTab();

function preference(item) {
  try {
    const value = JSON.parse(localStorage.getItem("cu-site-" + item.id));
    return {
      star: value?.star === true,
      folder: typeof value?.folder === "string" ? value.folder : "",
    };
  } catch {
    return {};
  }
}
function ordered() {
  return [...projects].sort(
    (a, b) => Number(!!preference(b).star) - Number(!!preference(a).star),
  );
}
function organize() {
  if ($("app").hidden || document.querySelector("dialog[open]")) return;
  const modal = $("finder"),
    query = $("findText"),
    results = $("findResults"),
    selected = new Set();
  const generation = workspaceGeneration;
  function store(item, change) {
    if (generation !== workspaceGeneration || !projects.includes(item)) return;
    try {
      localStorage.setItem(
        "cu-site-" + item.id,
        JSON.stringify({ ...preference(item), ...change }),
      );
    } catch {
      status("Browser preferences unavailable.", "warn");
    }
  }
  function show() {
    const needle = query.value.trim().toLowerCase();
    results.replaceChildren();
    function action(label, fn) {
      const button = el("button", label);
      button.type = "button";
      button.onclick = () => {
        modal.close();
        if (generation === workspaceGeneration) fn();
      };
      return button;
    }
    for (const p of ordered()) {
      const pref = preference(p);
      const label = [p.config.name, p.config.origin, pref.folder]
        .filter(Boolean)
        .join(" · ");
      if (!label.toLowerCase().includes(needle)) continue;
      const row = el("div"),
        star = el("button", pref.star ? "★" : "☆"),
        check = el("input");
      check.type = "checkbox";
      check.checked = selected.has(p);
      check.setAttribute("aria-label", "Select " + p.config.name);
      check.onchange = () =>
        check.checked ? selected.add(p) : selected.delete(p);
      star.type = "button";
      star.setAttribute("aria-label", "Favorite " + p.config.name);
      star.setAttribute("aria-pressed", String(!!pref.star));
      star.onclick = () => {
        store(p, { star: !pref.star });
        renderRail(current);
        show();
        query.focus();
      };
      row.append(
        check,
        action(label, () => openProject(p)),
        star,
      );
      results.append(row);
    }
    for (const button of [...$("views").children, $("new")]) {
      if (
        !button.hidden &&
        !button.disabled &&
        button.textContent.toLowerCase().includes(needle)
      )
        results.append(action(button.textContent.trim(), () => button.click()));
    }
    if (!results.childElementCount) results.append(el("p", "No matches."));
    $("fileProjects").onclick = () => {
      for (const p of selected)
        store(p, { folder: $("folderName").value.trim() });
      renderRail(current);
      selected.clear();
      show();
      query.focus();
    };
  }
  query.value = $("folderName").value = "";
  query.oninput = show;
  query.onkeydown = (e) => {
    if (e.key === "Enter") results.querySelector("button")?.click();
  };
  show();
  modal.showModal();
  query.focus();
}
document.body.append($("finder"));
$("quickFind").onclick = organize;
document.addEventListener("keydown", (e) => {
  if (
    (e.metaKey || e.ctrlKey) &&
    e.key.toLowerCase() === "k" &&
    !$("app").hidden
  ) {
    e.preventDefault();
    organize();
  }
});
applyShellCopy();
