// Scan-to-banner draft for the hosted checker handoff. Input is only exact
// catalog vendor names (already validated against the local catalog). The
// owner selects vendors, reviews wording, picks EN/FR and copies the draft
// into the unsaved form. Nothing is saved, published or sent anywhere: no
// cookie names, hosts or other raw identifiers appear in the draft.

const COPY = {
  en: {
    analytics: "measures visits, traffic sources and feature use",
    replay: "records how pages are used to fix usability problems",
    preferences: "remembers settings such as language",
    marketing: "measures advertising and conversions",
    purpose: {
      analytics: "Analytics",
      replay: "Session replay",
      preferences: "Preferences",
      marketing: "Marketing",
    },
    lead: "With your consent we use:",
    off: "Optional purposes stay off until you opt in.",
  },
  fr: {
    analytics: "mesure les visites, les sources de trafic et l'usage des fonctions",
    replay: "enregistre l'usage des pages pour corriger les problèmes d'ergonomie",
    preferences: "mémorise des réglages comme la langue",
    marketing: "mesure la publicité et les conversions",
    purpose: {
      analytics: "Mesure d'audience",
      replay: "Relecture de session",
      preferences: "Préférences",
      marketing: "Marketing",
    },
    lead: "Avec votre accord, nous utilisons :",
    off: "Les finalités optionnelles restent désactivées jusqu'à votre accord.",
  },
};
const MAX = 800;

const node = (tag, text, attrs = {}) => {
  const el = document.createElement(tag);
  if (text != null) el.textContent = String(text);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

// Pure: text for the selected vendors in one or both languages.
export function draftText(items, lang) {
  const langs = lang === "both" ? ["en", "fr"] : [lang === "fr" ? "fr" : "en"];
  const blocks = langs.map((l) => {
    const t = COPY[l];
    const lines = items
      .filter((v) => t[v.purpose])
      .map((v) => v.name + " — " + t[v.purpose]);
    return [t.lead, ...lines, t.off].join("\n");
  });
  return blocks.join("\n\n").slice(0, MAX);
}

// Purposes proposed by the selected vendors (replay also needs analytics,
// matching the existing suggestion rule).
export function proposedPurposes(items, known) {
  const out = new Set();
  for (const v of items) {
    if (!known.includes(v.purpose)) continue;
    out.add(v.purpose);
    if (v.purpose === "replay" && known.includes("analytics"))
      out.add("analytics");
  }
  return known.filter((p) => out.has(p));
}

/**
 * Mount the review panel. `catalog` = matched catalog entries ({name,
 * purpose}); `apply({ text, purposes })` writes into the unsaved form;
 * `aiAvailable()` says whether optional AI copy can be offered now;
 * `openAi()` opens it (owner opt-in, saved projects only).
 */
export function scanDraft({ catalog, known, locale, apply, aiAvailable, openAi }) {
  const root = node("section", null, {
    id: "scanDraft",
    "aria-labelledby": "scanDraftTitle",
    translate: "no",
  });
  root.append(
    node("h4", "Draft a banner from this scan", { id: "scanDraftTitle" }),
    node(
      "p",
      "Select the vendors you really use, check each description, then copy the draft into the form. Nothing is saved or published until you save.",
      { class: "hint" },
    ),
  );
  const list = node("fieldset", null, { id: "scanDraftVendors" });
  list.append(node("legend", "Vendors found in the catalog"));
  const picks = [];
  for (const v of catalog) {
    const label = node("label");
    const box = node("input", null, { type: "checkbox", value: v.name });
    const known_ = COPY.en[v.purpose];
    label.append(
      box,
      node(
        "span",
        known_
          ? v.name + " · " + COPY.en.purpose[v.purpose]
          : v.name + " · choose its purpose manually",
      ),
    );
    if (!known_) box.disabled = true;
    list.append(label);
    picks.push([box, v]);
  }
  if (!catalog.length)
    list.append(node("p", "No catalog vendors were found. Describe vendors yourself.", { class: "hint" }));

  const lang = node("select", null, { id: "scanDraftLang", "aria-label": "Draft language" });
  for (const [value, text] of [
    ["en", "English"],
    ["fr", "Français"],
    ["both", "English + Français"],
  ])
    lang.add(new Option(text, value));
  lang.value = /^fr\b/i.test(locale || "") ? "fr" : "en";

  const purposeLine = node("p", "", { id: "scanDraftPurposes", class: "hint", role: "status" });
  const preview = node("textarea", null, {
    id: "scanDraftPreview",
    rows: "6",
    maxlength: String(MAX),
    "aria-label": "Draft disclosure preview (editable)",
  });
  const reviewed = node("input", null, { type: "checkbox", id: "scanDraftReviewed" });
  const reviewedLabel = node("label");
  reviewedLabel.append(
    reviewed,
    node("span", "I reviewed the vendors, purposes and wording for this site."),
  );
  const use = node("button", "Copy draft into the form", {
    type: "button",
    id: "scanDraftApply",
  });

  let edited = false;
  const selected = () => picks.filter(([b]) => b.checked).map(([, v]) => v);
  function refresh() {
    const items = selected();
    const ps = proposedPurposes(items, known);
    purposeLine.textContent = ps.length
      ? "Proposed purposes · " + ps.map((p) => COPY.en.purpose[p]).join(", ")
      : "Select vendors to propose purposes.";
    if (!edited) preview.value = items.length ? draftText(items, lang.value) : "";
    use.disabled = !items.length || !reviewed.checked || !preview.value.trim();
  }
  for (const [box] of picks)
    box.addEventListener("change", () => {
      reviewed.checked = false;
      refresh();
    });
  lang.addEventListener("change", () => {
    edited = false;
    reviewed.checked = false;
    refresh();
  });
  preview.addEventListener("input", () => {
    edited = true;
    refresh();
  });
  reviewed.addEventListener("change", refresh);
  use.addEventListener("click", () => {
    const items = selected();
    if (!items.length || !reviewed.checked) return;
    apply({
      text: preview.value.trim().slice(0, MAX),
      purposes: proposedPurposes(items, known),
    });
  });

  const langLabel = node("label", "Draft language ");
  langLabel.append(lang);
  root.append(list, purposeLine, langLabel, preview, reviewedLabel, use);

  // Optional AI copy: only offered where the existing owner opt-in panel
  // works (saved project, owner). Never called automatically.
  const ai = node("p", null, { class: "hint", id: "scanDraftAi" });
  if (aiAvailable?.()) {
    const go = node("button", "Review AI notice copy (optional)", { type: "button" });
    go.addEventListener("click", () => openAi?.());
    ai.append(
      node("span", "Optional: compare with AI-drafted copy. It runs only when you press Use AI guidance. "),
      go,
    );
  } else
    ai.textContent =
      "Optional AI notice copy is available in Monitoring after you save this project. It runs only when you opt in.";
  root.append(ai);
  refresh();
  return root;
}
