// Market notes for a finished scan: official sources, scope and questions
// prompted by what the scan observed. Context only, never a legal verdict.
(() => {
  const REVIEWED = "2026-12-21";
  const STALE_DAYS = 180;
  const markets = [
    {
      id: "fr", name: "France",
      rule: "Article 82 of the Loi Informatique et Libertés, applied through CNIL cookie guidelines and recommendation.",
      scope: "Reading or writing on a visitor's device for services aimed at people in France. GDPR covers what happens to the data afterwards.",
      caveats: [
        "Strictly necessary trackers are exempt. Some audience measurement tools can be exempt when CNIL's conditions are met: a narrow purpose, aggregate statistics and no cross-site tracking.",
        "CNIL expects refusing to be as easy as accepting.",
      ],
      sources: [
        ["CNIL: Cookies et autres traceurs", "https://www.cnil.fr/fr/cookies-et-autres-traceurs"],
        ["CNIL: audience measurement exemption", "https://www.cnil.fr/fr/cookies-solutions-pour-les-outils-de-mesure-daudience"],
      ],
      ask: o => [
        o.preAnalytics && "Analytics signals appeared before a choice. Does the tool and its configuration meet CNIL's conditions for exempt audience measurement?",
        o.reject && "Request attempts or storage continued after refusal. Is the refusal button as visible and quick to use as the accept button?",
      ],
    },
    {
      id: "de", name: "Germany",
      rule: "Section 25 TDDDG (formerly TTDSG) for device access. GDPR governs the processing that follows.",
      scope: "Storing information on, or reading it from, a visitor's device in connection with digital services offered in Germany.",
      caveats: [
        "Consent is not required when access is strictly necessary to provide a service the visitor explicitly requested, or only serves to transmit a message.",
        "Section 25 is technology-neutral, so it also covers local storage, fingerprinting and similar techniques.",
      ],
      sources: [["§ 25 TDDDG (gesetze-im-internet.de)", "https://www.gesetze-im-internet.de/ttdsg/__25.html"]],
      ask: o => [
        o.pre && "Service signals appeared before a choice. Which of these items are strictly necessary for a service the visitor explicitly requested?",
        o.storage && "Storage was present. Does your consent notice cover local storage and similar techniques as well as cookies?",
      ],
    },
    {
      id: "it", name: "Italy",
      rule: "Garante per la protezione dei dati personali cookie guidelines of 10 June 2021, under Article 122 of the Privacy Code.",
      scope: "Cookies and other identifiers used by services aimed at people in Italy.",
      caveats: [
        "Scrolling does not count as consent. Cookie walls are generally not lawful.",
        "Analytics cookies can count as technical cookies under conditions, such as minimised identifiers and no cross-referencing of data.",
        "Check the six-month interval and the exceptions for changed conditions or an unavailable prior choice.",
      ],
      sources: [["Garante: Linee guida cookie e altri strumenti di tracciamento", "https://www.garanteprivacy.it/home/docweb/-/docweb-display/docweb/9677876"]],
      ask: o => [
        o.preAnalytics && "Analytics signals appeared before a choice. Does its configuration meet the Garante's conditions for technical analytics cookies?",
        "Does the banner close or record consent only through an explicit action, and never through scrolling?",
      ],
    },
    {
      id: "es", name: "Spain",
      rule: "Article 22.2 of the LSSI, with the AEPD cookie guide.",
      scope: "Cookies and similar devices used by information society services in Spain.",
      caveats: [
        "Technical or strictly necessary cookies are exempt. Some analytics may also be exempt under conditions in the guide.",
        "The guide asks that rejecting be offered at the same level as accepting on the first layer.",
      ],
      sources: [
        ["AEPD: Guía sobre el uso de las cookies (PDF)", "https://www.aepd.es/guias/guia-cookies.pdf"],
        ["BOE: Ley 34/2002 (LSSI)", "https://www.boe.es/buscar/act.php?id=BOE-A-2002-13758"],
      ],
      ask: o => [
        o.reject && "Request attempts or storage continued after rejecting. Is rejection offered on the first layer, with the same prominence as accepting?",
        o.pre && "Items appeared before a choice. Which of them do you treat as technical, and why?",
      ],
    },
    {
      id: "uk", name: "United Kingdom",
      rule: "PECR regulation 6, as amended by the Data (Use and Access) Act 2025, with ICO guidance. UK GDPR governs the processing that follows.",
      scope: "Storage and access technologies used on devices of people in the UK.",
      caveats: [
        "The 2025 Act adds exemptions, for example for some statistical analytics, provided visitors get clear information and a simple way to object.",
        "The amendments commence in stages and ICO guidance is being updated. Check what applies on the date you rely on it.",
      ],
      sources: [
        ["ICO: cookies and similar technologies", "https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guide-to-pecr/cookies-and-similar-technologies/"],
        ["Data (Use and Access) Act 2025", "https://www.legislation.gov.uk/ukpga/2025/18/contents"],
      ],
      ask: o => [
        o.preAnalytics && "Analytics signals appeared before a choice. Does it fit a commenced exemption, and can visitors object easily?",
        o.ads && "Advertising services were seen. These generally still need consent. Do they wait for it?",
      ],
    },
    {
      id: "us-ca", name: "California",
      rule: "CCPA as amended by CPRA, with CPPA regulations.",
      scope: "Businesses that meet the CCPA thresholds and handle personal information of California residents.",
      caveats: [
        "CCPA is mainly opt-out: it does not require prior consent for most cookies. Selling or sharing data of consumers under 16 requires opt-in.",
        "Businesses that sell or share personal information must offer an opt-out and honour opt-out preference signals such as Global Privacy Control.",
      ],
      sources: [
        ["CPPA regulations", "https://cppa.ca.gov/regulations/"],
        ["Civil Code § 1798.135", "https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CIV&sectionNum=1798.135"],
      ],
      ask: o => [
        o.ads && "Advertising services were seen. Does this count as selling or sharing? If it does, is there a “Do Not Sell or Share” link or alternative opt-out link?",
        (o.ads || o.pre) && "Does a Global Privacy Control signal stop selling and sharing on the first page view? Check the browser profile to see whether the signal was sent.",
      ],
    },
    {
      id: "ca-qc", name: "Canada / Quebec",
      rule: "Quebec's private sector privacy act (Law 25), section 8.1, with Commission d'accès à l'information guidance.",
      scope: "Enterprises collecting personal information from people in Quebec. Federal PIPEDA can also apply to commercial activity across borders.",
      caveats: [
        "Technology that can identify, locate or profile a person must be off by default, and visitors must be told how to turn it on.",
        "Section 8.1 targets those functions. It is not a general cookie consent rule, so assess each tool against it.",
      ],
      sources: [
        ["LégisQuébec: chapter P-39.1", "https://www.legisquebec.gouv.qc.ca/en/document/cs/P-39.1"],
        ["Commission d'accès à l'information", "https://www.cai.gouv.qc.ca/"],
      ],
      ask: o => [
        (o.preAnalytics || o.ads) && "Can any of them identify, locate or profile a visitor? If so, how are they off by default?",
        o.replay && "A possible replay service was seen. Is replay disabled until the visitor turns it on?",
      ],
    },
    {
      id: "br", name: "Brazil",
      rule: "LGPD (Law 13.709/2018), with the ANPD cookie guide.",
      scope: "Processing personal data of people in Brazil, or data collected in Brazil.",
      caveats: [
        "The LGPD allows several legal bases besides consent. The ANPD guide says legitimate interest needs a documented balancing test and is unlikely to fit advertising cookies.",
        "The guide recommends a way to reject non-necessary cookies as easily as accepting them.",
      ],
      sources: [
        ["Planalto: Lei 13.709/2018", "https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm"],
        ["ANPD: Guia orientativo de cookies (PDF)", "https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia-orientativo-cookies-e-protecao-de-dados-pessoais.pdf"],
      ],
      ask: o => [
        o.pre && "Items appeared before a choice. Which legal basis do you rely on for each, and is it documented?",
        o.ads && "Advertising services were seen. Do they wait for consent?",
      ],
    },
  ];

  const ADS = /\b(ads?|pixel|doubleclick|tiktok|linkedin|criteo|taboola|outbrain|bing)\b/i;
  const REPLAY = /replay|clarity|hotjar|fullstory|smartlook|mouseflow/i;
  const ANALYTICS = /analytics|matomo|piwik|posthog|mixpanel|amplitude|clarity|hotjar|rum|plausible|segment/i;

  function observe(data) {
    const rows = Array.isArray(data?.results) ? data.results : [];
    const seen = rows.filter(r => r && r.observed);
    const names = (r) => [...(r.requests || []), ...(r.storage || [])];
    const at = (re) => [...new Set(seen.filter(r => re.test(r.scenario || "")).flatMap(names))];
    const all = [...new Set(seen.flatMap(names))];
    const pre = at(/^(initial|mobile)$/);
    const o = {
      count: seen.length,
      incomplete: rows.length > seen.length,
      pre: pre.length > 0,
      preAnalytics: pre.some(n => ANALYTICS.test(n)),
      reject: at(/reject|withdraw/).length > 0,
      storage: seen.some(r => (r.storage || []).length),
      ads: all.some(n => ADS.test(n)),
      replay: all.some(n => REPLAY.test(n)),
    };
    o.facts = [
      pre.length && "Before a choice: " + pre.join(", "),
      o.reject && "After refusal or withdrawal: " + at(/reject|withdraw/).join(", "),
      o.ads && "Advertising services seen",
      o.replay && "Possible replay service seen",
    ].filter(Boolean);
    return o;
  }

  function el(tag, attrs, ...kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
    for (const kid of kids) if (kid != null && kid !== false) node.append(kid);
    return node;
  }

  function list(items) {
    const ul = el("ul");
    for (const item of items) ul.append(el("li", null, item));
    return ul;
  }

  function show(panel, market, o) {
    panel.replaceChildren();
    if (!market) {
      panel.append(el("p", { class: "cr-sub" }, "Choose a market to see its sources and questions for this scan."));
      return;
    }
    const days = Math.floor((Date.now() - Date.parse(REVIEWED + "T00:00:00Z")) / 864e5);
    panel.append(el("h5", null, market.name));
    if (days > STALE_DAYS) {
      panel.append(el("p", { class: "cr-sub", role: "note", "data-stale": "true" },
        "Stale: these notes were last reviewed " + days + " days ago. Check the sources for changes before relying on them."));
    }
    panel.append(
      el("p", null, market.rule),
      el("p", { class: "cr-sub" }, "Scope · " + market.scope),
      el("h6", null, "Exceptions and caveats"), list(market.caveats));
    const questions = market.ask(o).filter(Boolean);
    panel.append(el("h6", null, "Questions for this scan"));
    if (o.incomplete) questions.push("Some journeys were not observed. Rerun the scan before answering questions about them.");
    if (!o.count) questions.push("No journey was observed, so this scan cannot inform the questions above.");
    panel.append(questions.length ? list(questions)
      : el("p", { class: "cr-sub" }, "The observed journeys raised no specific question. Review the sources for duties a scan cannot detect."));
    if (o.facts.length) panel.append(el("p", { class: "cr-sub" }, "Observed · " + o.facts.join(" / ")));
    const links = el("ul");
    for (const [label, href] of market.sources) {
      links.append(el("li", null, el("a", { href, target: "_blank", rel: "noopener noreferrer" }, label)));
    }
    panel.append(el("h6", null, "Official sources"), links,
      el("p", { class: "cr-sub" }, "Reviewed " + REVIEWED + ". These notes are general information, not legal advice. They do not certify legality or compliance."));
  }

  window.renderCheckerMarkets = ({ root, data } = {}) => {
    if (!root) return null;
    const old = root.querySelector("#scan-markets");
    const previous = old?.querySelector("select")?.value || "";
    old?.remove();
    const o = observe(data);
    const select = el("select", { id: "scan-markets-select", "aria-controls": "scan-markets-panel" },
      el("option", { value: "" }, "Choose a market"));
    for (const m of markets) select.append(el("option", { value: m.id }, m.name));
    if (markets.some(m => m.id === previous)) select.value = previous;
    const panel = el("div", { id: "scan-markets-panel", role: "region", "aria-live": "polite", "aria-labelledby": "scan-markets-h" });
    const sec = el("section", { class: "cr-sec", id: "scan-markets", "aria-labelledby": "scan-markets-h" },
      el("h4", { id: "scan-markets-h" }, "Market notes"),
      el("p", { class: "cr-sub" }, "Official sources and questions based on this scan. They do not affect the score or decide legality."),
      el("label", { for: "scan-markets-select" }, "Market "), select, panel);
    const render = () => show(panel, markets.find(m => m.id === select.value), o);
    select.addEventListener("change", render);
    render();
    (root.querySelector(".cr") || root).append(sec);
    return sec;
  };
})();
