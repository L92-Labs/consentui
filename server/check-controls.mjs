// Read-only layout hints. No clicks or raw page data cross the AI boundary.
export const INTENTS = [
  "accept",
  "reject",
  "settings",
  "save",
  "analytics",
  "other",
  "reopen",
  "withdraw",
];
export const SIDES = ["left", "center", "right"];
const MAX_CONTROLS = 12;
const MAX_ROW = 7;
function inPage() {
  const norm = (s) =>
    String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[’`]/g, "'")
      .toLowerCase()
      .replace(/[\s\u00a0]+/g, " ")
      .replace(/^[\s.!:×✕✓-]+|[\s.!:×✕✓-]+$/g, "")
      .trim();
  const CONSENT =
    /\b(cookies?|consent|consentement|gdpr|rgpd|traceurs?|temoins?)\b/;
  const AGE =
    /\b(age verification|verify your age|confirm your age|are you (over|at least) \d+|of legal (drinking )?age|date of birth|\d\d\+|\d\d ans|majeure?s?|verification d'age|date de naissance|avez-vous (plus de )?\d+|quel age)\b/;
  const NAMES = /cookie|consent|gdpr|rgpd|cmp|privacy|banner|bandeau/i;
  const any = (words) => new RegExp(`^(?:${words.join("|")})$`);
  const LABELS = {
    accept: any([
      "accept",
      "accept all",
      "accept all cookies",
      "accept cookies",
      "allow all",
      "allow all cookies",
      "allow cookies",
      "i accept",
      "agree",
      "i agree",
      "agree and close",
      "accept and close",
      "accepter",
      "tout accepter",
      "accepter tout",
      "accepter et fermer",
      "accepter les cookies",
      "accepter tous les cookies",
      "j'accepte",
      "tout autoriser",
      "autoriser tous les cookies",
    ]),
    reject: any([
      "reject",
      "reject all",
      "reject all cookies",
      "reject cookies",
      "decline",
      "decline all",
      "deny",
      "deny all",
      "refuse",
      "refuse all",
      "necessary only",
      "only necessary",
      "essential only",
      "only essential",
      "only essential cookies",
      "essential cookies only",
      "necessary cookies only",
      "use necessary cookies only",
      "accept only necessary",
      "accept necessary only",
      "refuser",
      "tout refuser",
      "refuser tout",
      "refuser les cookies",
      "refuser tous les cookies",
      "je refuse",
      "continuer sans accepter",
      "necessaires uniquement",
      "uniquement les necessaires",
      "cookies necessaires uniquement",
    ]),
    settings: any([
      "settings",
      "cookie settings",
      "cookies settings",
      "manage cookies",
      "manage preferences",
      "manage cookie preferences",
      "manage options",
      "manage settings",
      "customize",
      "customise",
      "preferences",
      "cookie preferences",
      "more options",
      "personnaliser",
      "parametrer",
      "parametres",
      "parametres des cookies",
      "gerer les cookies",
      "gerer mes preferences",
      "gerer mes choix",
      "gerer les preferences",
      "preferences cookies",
      "choisir",
    ]),
    save: any([
      "save",
      "save preferences",
      "save my preferences",
      "save choices",
      "save my choices",
      "save settings",
      "confirm choices",
      "confirm my choices",
      "confirm selection",
      "allow selection",
      "accept selected",
      "accept selection",
      "enregistrer",
      "enregistrer mes choix",
      "enregistrer mes preferences",
      "enregistrer les parametres",
      "valider",
      "valider mes choix",
      "valider la selection",
      "confirmer mes choix",
      "accepter la selection",
    ]),
    analytics: any([
      "analytics",
      "analytics cookies",
      "analytical cookies",
      "statistics",
      "statistics cookies",
      "statistical cookies",
      "performance",
      "performance cookies",
      "measurement",
      "audience measurement",
      "statistiques",
      "cookies statistiques",
      "mesure d'audience",
      "cookies de mesure d'audience",
      "analytique",
      "cookies analytiques",
      "cookies de performance",
    ]),
    // Standalone (outside a consent dialog) labels must name cookies/consent.
    reopen: any([
      "cookie settings",
      "cookies settings",
      "cookie preferences",
      "manage cookies",
      "manage consent",
      "change consent",
      "modify consent",
      "change cookie settings",
      "parametres des cookies",
      "gerer les cookies",
      "gestion des cookies",
      "preferences cookies",
      "modifier mes choix cookies",
      "modifier le consentement",
      "gerer le consentement",
    ]),
    withdraw: any([
      "withdraw consent",
      "withdraw my consent",
      "revoke consent",
      "revoke my consent",
      "retirer mon consentement",
      "retirer le consentement",
      "revoquer mon consentement",
      "revoquer le consentement",
    ]),
  };
  const OPTIONAL_TOGGLE =
    /\b(marketing|advertising|ads|targeting|social|personali[sz]ation|preferences|functional|publicite|publicitaires|ciblage|reseaux sociaux|fonctionnels?|personnalisation|replay|session)\b/;

  const parentOf = (e) =>
    e.parentElement || (e.getRootNode && e.getRootNode().host) || null;
  const ancestors = function* (e) {
    for (let p = e; p; p = parentOf(p)) yield p;
  };
  const allElements = (root, out = []) => {
    for (const e of root.querySelectorAll("*")) {
      out.push(e);
      if (e.shadowRoot) allElements(e.shadowRoot, out);
    }
    return out;
  };
  const shown = (e) => {
    for (const p of ancestors(e)) {
      const s = getComputedStyle(p);
      if (
        s.display === "none" ||
        s.visibility === "hidden" ||
        s.visibility === "collapse"
      )
        return false;
      if (Number(s.opacity) === 0) return false;
      if (p.hidden || p.getAttribute("aria-hidden") === "true" || p.inert)
        return false;
    }
    const r = e.getBoundingClientRect();
    return (
      r.width >= 4 &&
      r.height >= 4 &&
      r.bottom > 0 &&
      r.right > 0 &&
      r.left < innerWidth
    );
  };
  const unsafe = (e) => {
    for (const p of ancestors(e)) {
      const t = p.tagName;
      if (
        t === "A" ||
        t === "FORM" ||
        p.getAttribute("role") === "link" ||
        p.hasAttribute("href")
      )
        return true;
    }
    if (e.form) return true;
    if (e.disabled || e.getAttribute("aria-disabled") === "true") return true;
    if (e.tagName === "INPUT" && !["button", "checkbox"].includes(e.type))
      return true;
    return false;
  };
  const isToggle = (e) =>
    (e.tagName === "INPUT" && e.type === "checkbox") ||
    ["switch", "checkbox"].includes(e.getAttribute("role"));
  const isButton = (e) =>
    !isToggle(e) &&
    (e.tagName === "BUTTON" ||
      (e.tagName === "INPUT" && e.type === "button") ||
      e.getAttribute("role") === "button");
  const accessibleTitle = (e) => {
    const root = e.getRootNode();
    const by = e.getAttribute("aria-labelledby");
    if (by && root.getElementById) {
      const t = by
        .split(/\s+/)
        .map((id) => root.getElementById(id)?.textContent || "")
        .join(" ");
      if (norm(t)) return t;
    }
    return e.getAttribute("aria-label") || "";
  };
  const ownText = (e) => {
    const title = accessibleTitle(e);
    if (title) return title;
    const root = e.getRootNode();
    if (isToggle(e)) {
      if (e.id && root.querySelector) {
        const l = root.querySelector(`label[for="${CSS.escape(e.id)}"]`);
        if (l) return l.textContent;
      }
      const l = e.closest("label");
      return l ? l.textContent : "";
    }
    return e.tagName === "INPUT" ? e.value : e.textContent;
  };
  const checked = (e) =>
    e.tagName === "INPUT"
      ? e.checked
      : e.getAttribute("aria-checked") === "true";
  const containerish = (e) => {
    if (
      e === document.body ||
      e === document.documentElement ||
      e.tagName === "MAIN"
    )
      return false;
    const role = e.getAttribute("role");
    if (
      ["dialog", "alertdialog", "region"].includes(role) ||
      e.getAttribute("aria-modal") === "true"
    )
      return true;
    if (e.tagName === "DIALOG") return e.open;
    return NAMES.test(
      `${e.id} ${typeof e.className === "string" ? e.className : ""} ${e.getAttribute("aria-label") || ""}`,
    );
  };
  const contextText = (e) => norm(accessibleTitle(e) + " " + e.textContent);
  const consentContext = (e) => {
    const text = contextText(e).slice(0, 20000);
    return CONSENT.test(text) && !AGE.test(text);
  };
  // Outermost visible consent container holding `e`, or null.
  const containerOf = (e) => {
    let found = null;
    for (const p of ancestors(e))
      if (p !== e && containerish(p) && shown(p) && consentContext(p))
        found = p;
    return found;
  };
  const agePage = () =>
    allElements(document).some(
      (e) => containerish(e) && shown(e) && AGE.test(contextText(e)),
    );
  const classify = (e) => {
    if (!shown(e) || unsafe(e) || !(isButton(e) || isToggle(e))) return null;
    const label = norm(ownText(e));
    if (!label || label.length > 60) return null;
    const box = containerOf(e);
    if (isToggle(e)) {
      if (!box) return null;
      // An analytics switch already on needs nothing: offered as "other".
      if (LABELS.analytics.test(label))
        return { intent: checked(e) ? "other" : "analytics", box };
      return {
        intent: OPTIONAL_TOGGLE.test(label) ? "optional" : "other",
        box,
      };
    }
    const hits = (
      box
        ? ["accept", "reject", "settings", "save", "withdraw"]
        : ["reopen", "withdraw"]
    ).filter((k) => LABELS[k].test(label));
    if (hits.length > 1) return { intent: "other", box };
    if (!box && !hits.length) return null;
    return { intent: hits[0] || "other", box };
  };
  if (agePage()) return [];
  const found = [];
  for (const e of allElements(document)) {
    const c = classify(e);
    if (c) found.push({ e, ...c, r: e.getBoundingClientRect() });
  }
  let list = found.map((f) => ({
    ...f,
    intent: f.intent === "optional" ? "other" : f.intent,
  }));
  if (list.length > 12) list = list.filter((f) => f.intent !== "other");
  if (list.length > 12) return [];
  const tops = [];
  for (const f of [...list].sort((a, b) => a.r.top - b.r.top))
    if (!tops.length || f.r.top - tops.at(-1) > 10) tops.push(f.r.top);
  const meta = list.map((f) => {
    const frame = f.box
      ? f.box.getBoundingClientRect()
      : { left: 0, width: innerWidth };
    const x =
      (f.r.left + f.r.width / 2 - frame.left) / Math.max(frame.width, 1);
    const row = tops.filter((t) => f.r.top - t > -10.5).length - 1;
    return {
      intent: f.intent,
      side: x < 1 / 3 ? "left" : x > 2 / 3 ? "right" : "center",
      row: Math.max(0, Math.min(7, row)),
    };
  });
  return meta;
}

export async function summarizeControls(page) {
  const meta = await page.evaluate(inPage);
  if (!Array.isArray(meta) || meta.length > MAX_CONTROLS) return [];
  return meta.map((m) => ({
    intent: INTENTS.includes(m?.intent) ? m.intent : "other",
    side: SIDES.includes(m?.side) ? m.side : "center",
    row: Number.isInteger(m?.row) ? Math.max(0, Math.min(MAX_ROW, m.row)) : 0,
  }));
}
