// ConsentUI Inspector print brief: one A4 page for marketers, appended to
// #scan-results after the live report renders. Print-only (hidden on screen).
// Reads the rendered score from the live report so both always agree; the full
// evidence stays in the on-screen report. No network, no inline styles, every
// string goes through textContent.
(() => {
  const SVG = "http://www.w3.org/2000/svg";
  const STEPS = ["initial", "reject", "accept", "withdraw", "partial"];
  const ORDER = ["initial", "reject", "accept", "withdraw", "partial", "mobile", "mobile-reject", "mobile-accept", "mobile-withdraw", "mobile-partial"];
  const DEVICES = [["desktop", "Desktop"], ["phone", "Phone"]];
  const JOURNEY = { initial: "First visit, no choice yet", reject: "Clicks “Reject”", accept: "Clicks “Accept”", withdraw: "Accepts, then withdraws", partial: "Accepts analytics only" };
  const WHEN = { initial: "first visit", reject: "after reject", accept: "after accept", withdraw: "after withdrawal", partial: "analytics-only choice" };
  const SIGNALS = ["analytics_storage", "ad_storage", "ad_user_data", "ad_personalization"];
  const PURPOSE = { analytics: "Analytics", marketing: "Advertising", replay: "Session replay", necessary: "Necessary", review: "Purpose unclear" };
  const OPTIONAL = ["analytics", "marketing", "replay"];
  const ASSET = /\b(fonts?|maps?|tag manager|recaptcha|cdn|jsdelivr|cdnjs|unpkg)\b/i;
  const CELL = {
    pass: ["ok", "Observed"],
    review: ["bad", "Review"],
    verify: ["warn", "Verify"],
    unsupported: ["none", "Nothing seen"],
    unobserved: ["warn", "Incomplete"],
    missing: ["none", "Not tested"],
  };
  // The site's own consent record, when the runner reads one.
  const RECORDED = { "audience-only": "Audience only", all: "All purposes", "analytics-and-ads": "Analytics + ads", "analytics-only": "Analytics only", "necessary-only": "Necessary only" };
  const MAX_ACTIONS = 3, MAX_SERVICES = 4;
  const SIGNAL_NAME = { analytics_storage: "analytics storage", ad_storage: "ad storage", ad_user_data: "ad user data", ad_personalization: "ad personalization" };

  const keyFor = (device, s) => (device === "phone" ? (s === "initial" ? "mobile" : "mobile-" + s) : s);
  const stepOf = (key) => (key === "mobile" ? "initial" : String(key).replace(/^mobile-/, ""));
  const deviceOf = (key) => (key === "mobile" || String(key).startsWith("mobile-") ? "phone" : "desktop");
  const refusal = (key) => ["reject", "withdraw"].includes(stepOf(key));
  const strings = (a) => (Array.isArray(a) ? a.filter((v) => typeof v === "string").map((v) => v.slice(0, 80)).slice(0, 100) : []);
  const vname = (v) => (v === "Matomo Cloud" ? "Matomo or Piwik PRO" : v);
  const count = (v) => (Number.isInteger(v) && v > 0 ? v : 0);
  const list = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a.at(-1));
  const plural = (n, one, many) => n + " " + (n === 1 ? one : many);
  const cap = (t) => t.replace(/^./, (c) => c.toUpperCase());

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else node.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat()) if (c != null && c !== false && c !== "") node.append(c);
    return node;
  }
  function mark() {
    const s = document.createElementNS(SVG, "svg");
    s.setAttribute("viewBox", "0 0 32 32");
    s.setAttribute("aria-hidden", "true");
    const p = document.createElementNS(SVG, "path");
    p.setAttribute("fill", "currentColor");
    p.setAttribute("d", "M1 2h14v14A14 14 0 0 1 1 2M17 2h14a14 14 0 0 1-14 14M1 18h14v14A14 14 0 0 1 1 18M17 18h14a14 14 0 0 1-14 14");
    s.append(p);
    return s;
  }

  // "After reject and after withdrawal · desktop and phone"
  function where(keys) {
    const steps = STEPS.filter((s) => keys.some((k) => stepOf(k) === s));
    const devs = DEVICES.filter(([d]) => keys.some((k) => deviceOf(k) === d)).map(([d]) => d);
    return steps.length ? cap(list(steps.map((s) => WHEN[s]))) + " · " + (devs.length === 2 ? "desktop and phone" : devs[0]) : "";
  }
  // "all phone journeys; desktop after accept and after withdrawal"
  function gapText(keys) {
    return DEVICES.map(([d]) => {
      const steps = STEPS.filter((s) => keys.includes(keyFor(d, s)));
      if (!steps.length) return null;
      return steps.length === STEPS.length ? "all " + d + " journeys" : d + " " + list(steps.map((s) => WHEN[s]));
    }).filter(Boolean).join("; ");
  }
  function signalText(row) {
    if (!row?.observed) return ["none", "—"];
    const g = row.google || {};
    const st = (k) => g.update?.[k] || g.default?.[k];
    const seen = SIGNALS.filter((k) => st(k));
    const s = stepOf(row.scenario);
    const hits = Array.isArray(row.hits) ? row.hits : [];
    const codes = hits.map(h => h?.gcs);
    const valid = codes.filter(code => /^G1[01]{2}$/.test(code));
    if (new Set(valid).size > 1 || valid.some(code =>
      ["ad_storage", "analytics_storage"].some((key, i) =>
        st(key) && st(key) !== (code[i+2] === "1" ? "granted" : "denied"))))
      return ["warn", "Mixed signals"];
    if (!seen.length) {
      if (!hits.length) return ["none", "Not seen"];
      if (valid.length !== hits.length) return ["warn", "Unclear"];
      return ["none", ({G100:"Ad + analytics storage denied", G101:"Analytics storage only", G110:"Ad storage only", G111:"Both storage grants"})[valid[0]] + " (ping)"];
    }
    if (seen.length < SIGNALS.length) return ["warn", "Partial state"];
    const on = [st("analytics_storage") === "granted" && "analytics", SIGNALS.slice(1).some((k) => st(k) === "granted") && "ads"].filter(Boolean);
    if (on.length) return [s === "accept" || (s === "partial" && on.join() === "analytics") ? "ok" : "bad", "On: " + on.join(" + ")];
    return ["ok", seen.length === SIGNALS.length ? "All off" : "Off"];
  }
  function recordedText(row) {
    const label = row?.observed && RECORDED[row.recordedChoice];
    if (!label) return ["none", "—"];
    const s = stepOf(row.scenario);
    if (row.recordedChoice === "audience-only" && refusal(row.scenario)) return ["bad", label];
    const optional = row.recordedChoice !== "necessary-only" && row.recordedChoice !== "audience-only";
    return [optional && (s === "initial" || refusal(row.scenario)) ? "warn" : "none", label];
  }

  function render({ root, data, recs, sample }) {
    if (!root || !data || typeof data !== "object") return;
    for (const old of root.querySelectorAll(":scope > .crp")) old.remove();
    recs = Array.isArray(recs) ? recs.filter((r) => r && typeof r.text === "string") : [];
    const results = (Array.isArray(data.results) ? data.results : []).filter((r) => r && typeof r.scenario === "string");
    const by = Object.fromEntries(results.map((r) => [r.scenario, r]));
    const vendors = (Array.isArray(data.suggestions?.vendors) ? data.suggestions.vendors : []).filter((v) => v && typeof v.name === "string");
    const purposeOf = Object.fromEntries(vendors.map((v) => [vname(v.name), v.purpose]));
    purposeOf["Matomo or Piwik PRO"] = "analytics";
    const classOf = (n) => {
      const p = purposeOf[n];
      if (n === "Matomo or Piwik PRO" || n === "Recognized vendor") return "ambiguous";
      if (ASSET.test(n) || p === "necessary") return "asset";
      return OPTIONAL.includes(p) ? "tracking" : "ambiguous";
    };
    const host = (() => { try { return new URL(data.origin).host; } catch { return String(data.origin || "Unknown site").slice(0, 120); } })();
    const date = new Date(Number.isFinite(data.created) || Number.isFinite(Date.parse(data.created)) ? data.created : Date.now()).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

    // ---------- score + coverage, read from the live report ----------
    const scoreEl = root.querySelector("#scan-score");
    const rawScore = scoreEl?.dataset.score;
    const total = rawScore && /^\d+$/.test(rawScore) ? Number(rawScore) : null;
    const band = (scoreEl?.querySelector(".cr-band")?.textContent || "").trim();
    const status = (key) => {
      const row = by[key];
      if (!row) return "missing";
      if (!row.observed) return "unobserved";
      if (row.recordedChoice === "audience-only" && refusal(key)) return "review";
      const li = root.querySelector('.cr-dev[data-device="' + deviceOf(key) + '"] .cr-check[data-check="' + stepOf(key) + '"]');
      const cls = li && ["pass", "review", "verify", "unsupported"].find((c) => li.classList.contains("is-" + c));
      if (cls) return cls;
      return recs.some((r) => r.scenario === key && r.level === "review") ? "review" : "pass";
    };
    const devPoints = (device) => {
      const t = (root.querySelector('.cr-dev[data-device="' + device + '"] .cr-devpts')?.textContent || "").match(/^(\d+)\/100$/);
      return t ? Number(t[1]) : null;
    };
    const known = ORDER.filter((k) => by[k]);
    const observed = known.filter((k) => by[k].observed);
    const unobserved = known.filter((k) => !by[k].observed);
    const notRun = ORDER.filter((k) => !by[k]);

    // ---------- services ----------
    const stored = new Map(), contacted = new Map(); // name -> Set(scenario)
    const add = (m, n, k) => (m.has(n) ? m : m.set(n, new Set())).get(n).add(k);
    let unknown = 0;
    for (const r of results) {
      if (!r.observed) continue;
      strings(r.storage).map(vname).forEach((n) => add(stored, n, r.scenario));
      strings(r.requests).map(vname).forEach((n) => add(contacted, n, r.scenario));
      unknown = Math.max(unknown, count(r.unknownCookies) + count(r.evidence?.unknownHosts));
    }
    const names = [...new Set([...stored.keys(), ...contacted.keys()])].sort((a, b) => a.localeCompare(b));
    const outside = (n, key) => {
      const s = stepOf(key);
      return ["initial", "reject", "withdraw"].includes(s) || (s === "partial" && purposeOf[n] !== "analytics");
    };
    const whenList = (keys) => list([...new Set(STEPS.filter((s) => keys.some((k) => stepOf(k) === s)).map((s) => WHEN[s]))]);
    const tracking = names.filter((n) => classOf(n) === "tracking").map((n) => {
      const st = [...(stored.get(n) || [])].filter((k) => outside(n, k));
      const google = ["Google Analytics", "Google Ads"].includes(n);
      const ct = [...(contacted.get(n) || [])].filter((k) => outside(n, k) && !st.includes(k));
      const notes = [st.length && "Data present: " + whenList(st), ct.length && (google ? "Request only: " : "Requests: ") + whenList(ct)].filter(Boolean);
      return { n, bad: st.length * 2 + (google ? 0 : ct.length), notes };
    }).sort((a, b) => b.bad - a.bad || a.n.localeCompare(b.n));
    const assets = names.filter((n) => classOf(n) === "asset");
    const unclear = names.filter((n) => classOf(n) === "ambiguous");

    // ---------- issues, grouped from review findings ----------
    const groups = new Map();
    const bump = (id, key, vendorsHere = []) => {
      if (!groups.has(id)) groups.set(id, { id, keys: new Set(), vendors: new Set() });
      const g = groups.get(id);
      if (key) g.keys.add(key);
      vendorsHere.forEach((v) => g.vendors.add(v));
    };
    for (const r of results)
      if (r.observed && r.recordedChoice === "audience-only" && refusal(r.scenario)) bump("audience", r.scenario);
    for (const r of recs) {
      const key = typeof r.scenario === "string" && by[r.scenario] ? r.scenario : null;
      const row = key && by[key];
      if (r.level === "incomplete") { bump("manual", key); continue; }
      if (r.level !== "review") continue;
      const store = strings(row?.storage).map(vname);
      if (r.kind === "storage") bump(stepOf(key) === "initial" ? "early" : "refused", key, store);
      else if (r.kind === "partial") bump("partial", key, store.filter((n) => !["analytics", "necessary"].includes(purposeOf[n])));
      else if (r.kind === "audience") bump("audience", key);
      else if (r.kind === "update") bump(stepOf(key) === "initial" ? "google-first" : "google-refused", key);
      else if (r.kind === "default") bump("google-default", key);
      else if (r.kind === "verify-default") bump("google-verify", key);
      else if (r.kind === "accept") bump("google-accept", key);
      else if (r.kind === "fields") bump("fields", key);
      else if (r.kind === "attempt") bump("attempt", key, strings(row?.requests).map(vname).filter((n) => classOf(n) === "tracking" && outside(n, key)));
      else bump("other", key);
    }
    // One named example keeps the detail concrete without vendor lists.
    const example = (g) => [...g.vendors][0] || null;
    const kind = (g) => ([...g.vendors].some((n) => purposeOf[n] === "marketing") ? "Marketing storage match" : [...g.vendors].some((n) => purposeOf[n] === "replay") ? "Session replay storage" : "Storage");
    const refusalWord = (g) => ([...g.keys].every((k) => stepOf(k) === "withdraw") ? "withdrawal" : "refusal");
    // Google consent granted where the visitor had not agreed: names the exact signals.
    function googleIssue(g, lead, when) {
      const keys = [...g.keys];
      const updated = [...new Set(keys.flatMap((k) => SIGNALS.filter((x) => by[k]?.google?.update?.[x] === "granted" || (by[k]?.google?.update?.[x] == null && by[k]?.google?.default?.[x] === "granted"))))];
      const gcs = keys.flatMap((k) => (Array.isArray(by[k]?.hits) ? by[k].hits : []).map((h) => h?.gcs)).filter((x) => typeof x === "string" && /^G1[01-]{2}$/.test(x));
      const viaRequest = [gcs.some((x) => x[2] === "1") && "ad_storage", gcs.some((x) => x[3] === "1") && "analytics_storage"].filter(Boolean);
      const names = list((updated.length ? updated : viaRequest).map((x) => SIGNAL_NAME[x])) || "storage";
      const first = when === "before any choice";
      return [updated.length ? "Google consent allows " + names + " " + when : "A Google request indicated " + names + " permission " + when,
        first ? "Check that Google tags wait for the visitor’s choice" : "Check the order of Google consent updates",
        updated.length
          ? lead + ", the Google consent setting granted " + names + ". Ask whoever manages your Google tags to keep it denied until the visitor agrees."
          : lead + ", a Google request indicated " + names + " permission. " + (first ? "Ask whoever manages your Google tags to check what sets it." : "It may have been sent before the choice was saved, so ask whoever manages your Google tags to check the timing.")];
    }
    // [headline, action, detail]
    const ISSUE = {
      audience: (g) => ["Audience measurement stays on after " + refusalWord(g),
        "Ask your analytics lead why audience measurement stays on after " + refusalWord(g),
        "The banner saved audience measurement as enabled. Check which cookies it uses."],
      early: (g) => [kind(g) + " found before visitors choose",
        "Check which tags start on arrival",
        (example(g) ? "Storage matching " + example(g) + " was" : "Optional data was") + " present on the first visit. Ask your web team to delay optional tags until visitors agree."],
      refused: (g) => [kind(g) + " still present after " + refusalWord(g),
        "Make " + refusalWord(g) + " stop optional activity",
        (example(g) ? "Storage matching " + example(g) + " was" : "Optional data was") + " still present. Ask your web team whether it was left over or written again after the visitor said no."],
      "google-refused": (g) => googleIssue(g, refusalWord(g) === "withdrawal" ? "During withdrawal" : "After refusal", "after " + refusalWord(g)),
      "google-first": (g) => googleIssue(g, "Before any choice", "before any choice"),
      "google-default": () => ["Check Google’s starting consent settings",
        "Check when Google receives permission",
        "Check that the consent default runs before Google tags and that each permission matches the visitor’s choice."],
      partial: (g) => ["Check the analytics-only choice",
        "Keep “analytics only” limited to analytics",
        example(g) ? "Test in a fresh browser. Check why data matching " + example(g) + " appeared when only analytics was allowed." : "Advertising signals were on or other storage was present after the visitor allowed only analytics."],
      attempt: (g) => ["Check requests outside the visitor’s choice",
        "Check what tags send before consent",
        (example(g) ? "For example, " + example(g) + " requests were attempted. " : "") + "A plain script load can carry no personal data, so confirm what was sent."],
      "google-accept": () => ["Accepting does not switch Google signals on",
        "Check that “Accept” turns on the matching Google signals",
        "After acceptance, no Google consent update allowing tracking was seen."],
      "google-verify": () => ["Google’s starting consent setting was not captured",
        "Confirm Google tags start with tracking switched off",
        "Google tags ran, but this check could not read their starting consent setting."],
      fields: () => ["Check possible identifier fields",
        "Ask your tag owner what these fields contain",
        "A field name suggests an ID, email or custom dimension. Check the value locally. The name alone cannot identify anyone."],
      other: () => ["Some journeys need a closer look",
        "Review the flagged journeys in the online report",
        "This check flagged activity that needs a closer look."],
      manual: () => ["Some choices could not be tested",
        "Test these choices by hand",
        "Our test browser could not find the banner button for these steps, so they were not checked."],
    };
    const RANK = ["audience", "fields", "early", "refused", "google-refused", "google-first", "google-default", "partial", "attempt", "google-accept", "google-verify", "other"];
    const issues = RANK.filter((id) => groups.has(id));
    const actions = [...issues, ...(groups.has("manual") ? ["manual"] : [])];
    const shown = actions.slice(0, MAX_ACTIONS);

    // ---------- summary ----------
    const tested = observed.length + " of " + ORDER.length + " visitor journeys";
    let headline, lede, tone;
    if (!observed.length) {
      tone = "warn"; headline = "The check could not complete any visitor journey";
      lede = "No page visit finished, so this run says nothing about how " + host + " handles consent. Run the check again.";
    } else if (issues.length) {
      tone = "bad"; headline = ISSUE[issues[0]](groups.get(issues[0]))[0];
      lede = "We visited " + host + " as a new visitor and checked the banner on desktop and phone: " + tested + " completed, " +
        plural(issues.length, "item", "items") + " to verify." + (issues.length > MAX_ACTIONS ? " Start with the three below." : "");
    } else if (band === "Verification needed") {
      tone = "warn"; headline = "Check the consent settings behind these requests";
      lede = tested + " completed. Google can measure events without analytics cookies. Verify the four consent signals in Tag Assistant.";
    } else if (!names.length) {
      tone = "warn"; headline = "No tracking tools were recognized";
      lede = tested + " completed with no recognized analytics, advertising or replay tools. Tools loaded from your own server or after page interaction are not visible to this check.";
    } else if (unobserved.length || notRun.length) {
      tone = "warn"; headline = "No issues seen, but some journeys were not checked";
      lede = tested + " completed with no activity outside the visitor’s choice. Test the rest by hand before relying on this result.";
    } else if (total == null) {
      tone = "warn"; headline = "The evidence is incomplete";
      lede = tested + " completed. Confirm the missing activity on each device before drawing conclusions.";
    } else {
      tone = "ok"; headline = "Visitor choices held in every journey tested";
      lede = "All " + tested + " completed. No recognized tool’s data or tracking signal appeared outside the visitor’s choice.";
    }

    // ---------- build ----------
    const head = el("div", { class: "crp-head" },
      el("div", { class: "crp-brand" }, mark(), el("b", null, "ConsentUI"), el("span", null, "Inspector")),
      el("div", { class: "crp-meta" }, sample && el("span", { class: "crp-sample" }, "Synthetic sample"), el("span", null, "Consent brief · " + date)));

    const dots = el("div", { class: "crp-dots", "aria-hidden": "true" }, DEVICES.map(([d, name]) =>
      el("div", { class: "crp-dotrow" }, el("span", null, name), STEPS.map((s) => el("i", { class: "is-" + CELL[status(keyFor(d, s))][0] })))));
    const score = el("div", { class: "crp-score" + (total == null ? " is-none" : "") },
      el("span", { class: "crp-kicker" }, "Technical score"),
      el("p", { class: "crp-num" }, el("b", null, total != null ? String(total) : "—"), el("span", null, total != null ? "/100" : "not scored")),
      el("p", { class: "crp-band" }, total != null
        ? [band, DEVICES.map(([d, name]) => name + " " + (devPoints(d) ?? "—")).join(" · ")].filter(Boolean).join(" · ")
        : band === "Verification needed" ? "Verify consent signals and storage before scoring." : "A score needs all 10 journeys with recognized activity."),
      dots,
      el("p", { class: "crp-cov" }, tested + " completed"));

    const hero = el("div", { class: "crp-hero is-" + tone },
      el("div", { class: "crp-herotext" },
        el("p", { class: "crp-site" }, host),
        el("h1", null, headline),
        el("p", { class: "crp-lede" }, lede)),
      score);

    const todo = shown.length ? el("div", { class: "crp-sec" },
      el("h2", null, issues.length ? "Start with these" : "Next step"),
      el("ol", { class: "crp-actions" }, shown.map((id, i) => {
        const g = groups.get(id);
        const [, action, seen] = ISSUE[id](g);
        return el("li", { class: "crp-action" + (id === "manual" ? " is-manual" : "") },
          el("span", { class: "crp-n" }, String(i + 1)),
          el("div", null,
            el("h3", null, action),
            el("p", null, seen),
            where([...g.keys]) && el("p", { class: "crp-where" }, where([...g.keys]))));
      })),
      actions.length > shown.length && el("p", { class: "crp-more" }, "+" + plural(actions.length - shown.length, "more item", "more items") + " with evidence and fixes in the online report."))
      : null;

    const hasRecorded = results.some((r) => r.observed && RECORDED[r.recordedChoice]);
    const acrossDevices = (s, format) => {
      const rows = DEVICES.map(([d]) => by[keyFor(d, s)]).filter(r => r?.observed).map(format);
      return rows.length === 2 && rows[0][1] !== rows[1][1] ? ["warn", "Devices differ"] : rows[0] || ["none", "—"];
    };
    const journeys = el("div", { class: "crp-sec crp-journeys" },
      el("h2", null, "What each choice did"),
      el("table", null,
        el("thead", null, el("tr", null, el("th", { scope: "col" }, "Visitor"), DEVICES.map(([, n]) => el("th", { scope: "col" }, n)),
          el("th", { scope: "col" }, "Google signals"), hasRecorded && el("th", { scope: "col" }, "Site recorded"))),
        el("tbody", null, STEPS.map((s) => {
          const [sc, st] = acrossDevices(s, signalText);
          return el("tr", null, el("th", { scope: "row" }, JOURNEY[s]),
            DEVICES.map(([d]) => { const [c, t] = CELL[status(keyFor(d, s))]; return el("td", null, el("span", { class: "crp-pill is-" + c }, t)); }),
            el("td", { class: "crp-sig is-" + sc }, st),
            hasRecorded && (() => { const [c, t] = acrossDevices(s, recordedText); return el("td", { class: "crp-sig is-" + c }, t); })());
        }))));

    const services = el("div", { class: "crp-sec crp-services" },
      el("h2", null, "Services seen"),
      tracking.length ? el("ul", { class: "crp-svc" }, tracking.slice(0, MAX_SERVICES).map(({ n, notes, bad }) =>
        el("li", { class: bad ? "is-bad" : notes.length ? "is-neutral" : "is-ok" },
          el("b", null, n), el("span", { class: "crp-purpose" }, PURPOSE[purposeOf[n]] || "Purpose unclear"),
          el("span", { class: "crp-when" }, notes.length ? notes.join(" · ") : "Seen in allowed steps"))))
        : el("p", { class: "crp-empty" }, "No analytics, advertising or replay tools recognized."),
      tracking.length > MAX_SERVICES && el("p", { class: "crp-more" }, "+" + (tracking.length - MAX_SERVICES) + " more in the online report."),
      (assets.length || unclear.length || unknown) ? el("dl", { class: "crp-other" },
        assets.length > 0 && el("div", null, el("dt", null, "Content, tag managers"), el("dd", null, list(assets.slice(0, 4)) + (assets.length > 4 ? " +" + (assets.length - 4) : ""))),
        unclear.length > 0 && el("div", null, el("dt", null, "Purpose unclear"), el("dd", null, list(unclear.slice(0, 4)) + (unclear.length > 4 ? " +" + (unclear.length - 4) : ""))),
        unknown > 0 && el("div", null, el("dt", null, "Unrecognized"), el("dd", null, plural(unknown, "cookie or outside server", "cookies or outside servers") + ", counted, not named"))) : null);

    const p = data.profile && typeof data.profile === "object" ? data.profile : null;
    const pstr = (x) => (typeof x === "string" && x.trim() ? x.trim().slice(0, 40) : null);
    const gaps = [...unobserved, ...notRun];
    const limits = [
      gaps.length && "Not checked: " + gapText(gaps) + ".",
      Number(data.skipped) > 0 && plural(Number(data.skipped), "request", "requests") + " not replayed (form posts, beacons).",
      "Fresh visits" + (pstr(p?.locale) ? " (" + [pstr(p.locale), pstr(p.timezoneId)].filter(Boolean).join(", ") + (p.gpc === true ? ", privacy signal on" : "") + ")" : "") + " from one location.",
      results.some(r => r.observed && r.hits?.some(h => h?.gcs === "G100")) && "Google can count events without analytics cookies. A denied ping does not establish anonymity.",
      "Storage names suggest a service, not a new write. Technical review only.",
    ].filter(Boolean);

    const foot = el("div", { class: "crp-foot" },
      el("p", null, el("b", null, "Limits. "), limits.join(" ")),
      el("p", { class: "crp-fine" }, sample ? "Synthetic sample · " : "References · ",
        el("a", { href: "https://support.google.com/google-ads/answer/13802165?hl=en" }, "Google consent behavior"),
        " · ", el("a", { href: "https://developers.google.com/tag-platform/security/guides/consent-debugging" }, "Verify in Tag Assistant"),
        " · ", el("a", { href: "https://www.simoahava.com/analytics/consent-mode-v2-google-tags/" }, "Community code mapping")));

    root.append(el("article", { class: "crp", id: "scan-print", "aria-hidden": "true", "data-tone": tone },
      head, hero, todo, el("div", { class: "crp-grid" }, journeys, services), foot));
  }

  window.renderCheckerPrint = render;
})();
