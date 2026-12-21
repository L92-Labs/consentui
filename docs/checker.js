import { profiles } from "./check-profiles.js";
// ConsentUI consent checker. Everything runs in this tab: evidence is parsed,
// reduced to catalog names and consent states, and the raw input is dropped.
// The evidence path only fetches the bundled directory (detectors.json). The
// hosted scan below contacts the scanner API only when a scan is started.
(() => {
  const $ = (id) => document.getElementById(id);
  const SIGNALS = [
    "ad_storage",
    "analytics_storage",
    "ad_user_data",
    "ad_personalization",
  ];
  const LIMITS = { file: 50 * 1024 * 1024, paste: 5 * 1024 * 1024, hits: 200 };
  // Paths a catalog host must match, so pages, logins and assets on the same
  // host do not count as tracking.
  const PATHS = {
    "www.facebook.com": (p) => p === "/tr" || p.startsWith("/tr/"),
    "s.pinimg.com": (p) => p.startsWith("/ct/"),
    "www.redditstatic.com": (p) => p === "/ads/pixel.js",
    "youtube.com": (p) => p.startsWith("/embed/"),
    "youtube-nocookie.com": (p) => p.startsWith("/embed/"),
    "player.vimeo.com": (p) => p.startsWith("/video/"),
    "open.spotify.com": (p) => p.startsWith("/embed/"),
  };
  // Storage keys that need a stricter format than a plain prefix.
  const KEYS = {
    _ga: /^_ga(?:_|$)/,
    mp_: /^mp_.+_mixpanel$/,
    ph_: /^ph_.+_posthog(?:_|$)/,
    AMP_: /^AMP_(?:MKTG_)?[a-f0-9]{10}$/i,
  };
  const EXACT = new Set(["_dd_s", "_dd_s_v2", "awc", "afUserId", "__kla_id", "__zlcmid"]);
  // gcd letters as documented by community research (not by Google).
  const GCD = {
    l: ["not set", "not set"],
    p: ["denied", "not set"],
    q: ["denied", "denied"],
    r: ["denied", "granted"],
    t: ["granted", "not set"],
    u: ["granted", "denied"],
    v: ["granted", "granted"],
    m: ["not set", "denied"],
    n: ["not set", "granted"],
  };
  const PURPOSE = {
    analytics: "Analytics",
    marketing: "Marketing",
    replay: "Session replay",
    review: "Manual review",
  };

  let catalog = [];
  let report = null;
  const ready = fetch("detectors.json", { credentials: "omit", cache: "force-cache" })
    .then((r) => (r.ok ? r.json() : Promise.reject(Error(String(r.status)))))
    .then((data) => {
      catalog = Array.isArray(data?.entries) ? data.entries : [];
      if (!catalog.length) throw Error("empty");
    });

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === "class") node.className = v;
      else node.setAttribute(k, v);
    }
    for (const child of children.flat())
      if (child != null && child !== false)
        node.append(typeof child === "string" ? child : child);
    return node;
  }

  // ---------- matching ----------
  function hostMatches(host, domain) {
    return host === domain || host.endsWith("." + domain);
  }
  function keyMatches(key, prefix) {
    if (!key.startsWith(prefix)) return false;
    if (EXACT.has(prefix)) return key === prefix;
    if (KEYS[prefix]) return KEYS[prefix].test(key);
    return true;
  }
  function byKey(name) {
    return catalog.filter((e) => e.cookies.some((c) => keyMatches(name, c)));
  }
  function byUrl(url) {
    const host = url.hostname.toLowerCase();
    const path = url.pathname;
    const out = [];
    for (const e of catalog)
      for (const d of e.domains)
        if (hostMatches(host, d) && (!PATHS[d] || PATHS[d](path))) {
          out.push(e);
          break;
        }
    const named = (n) => catalog.find((e) => e.name === n);
    if (hostMatches(host, "googletagmanager.com") && path === "/gtag/js") {
      const id = url.searchParams.get("id") || "";
      if (/^G-[A-Z0-9]+$/i.test(id)) out.push(named("Google Analytics"));
      if (/^AW-\d+$/i.test(id)) out.push(named("Google Ads"));
    }
    if (host === "www.google.com") {
      if (path.startsWith("/pagead/1p-conversion/")) out.push(named("Google Ads"));
      if (path.startsWith("/maps/embed")) out.push(named("Google Maps"));
    }
    return out.filter(Boolean);
  }

  function emptyReport(kind) {
    return {
      kind,
      origin: "",
      vendors: new Map(), // name -> { entry, signals:Set }
      cookies: new Map(), // catalog cookie name -> vendor name
      unknownCookies: 0,
      requests: 0,
      gcm: {
        default: {},
        update: {},
        network: {},
        region: false,
        waitForUpdate: false,
        malformed: [],
        order: null,
      },
      hits: [],
      findings: [],
      scanState: null,
    };
  }
  function addVendor(r, entry, signal) {
    if (!entry) return;
    const row = r.vendors.get(entry.name) || { entry, signals: new Set() };
    row.signals.add(signal);
    r.vendors.set(entry.name, row);
  }
  function addKey(r, raw) {
    const name = String(raw || "").trim().slice(0, 128);
    if (!name || r.cookies.has(name)) return;
    const hits = byKey(name);
    if (!hits.length) {
      r.unknownCookies++;
      return;
    }
    r.cookies.set(name, hits[0].name);
    for (const e of hits) addVendor(r, e, "storage");
  }
  function addUrl(r, raw, signal) {
    let url;
    try {
      url = new URL(raw);
    } catch {
      return null;
    }
    if (!/^https?:$/.test(url.protocol)) return null;
    r.requests++;
    for (const e of byUrl(url)) addVendor(r, e, signal);
    return url;
  }

  // ---------- Google consent ----------
  function decodeGcs(v) {
    const m = /^G1([01-])([01-])$/.exec(v || "");
    if (!m) return null;
    const s = (c) => (c === "1" ? "granted" : c === "0" ? "denied" : "not set");
    return { ad_storage: s(m[1]), analytics_storage: s(m[2]) };
  }
  function decodeGcd(v) {
    if (!/^1[0-9a-z]{8,}$/i.test(v || "")) return null;
    const out = {};
    SIGNALS.forEach((sig, i) => {
      const letter = v[2 + i * 2]?.toLowerCase();
      out[sig] = GCD[letter] ? GCD[letter] : ["unrecognized", "unrecognized"];
    });
    return out;
  }
  function googleHit(url) {
    const host = url.hostname;
    const p = url.pathname;
    const gcs = url.searchParams.get("gcs");
    const known =
      ((hostMatches(host, "google-analytics.com") ||
        hostMatches(host, "analytics.google.com")) &&
        /\/collect$/.test(p)) ||
      hostMatches(host, "doubleclick.net") ||
      hostMatches(host, "googleadservices.com") ||
      (host === "www.google.com" && /^\/(pagead|ccm)\//.test(p));
    // First-party or server-side endpoints: only with a well-formed gcs value.
    if (!known && !(decodeGcs(gcs) && /\/(g\/)?collect$/.test(p))) return null;
    return {
      endpoint: (known ? host : "first-party host") + p.slice(0, 60),
      firstParty: !known,
      gcs: decodeGcs(gcs),
      gcd: decodeGcd(url.searchParams.get("gcd")),
      npa: url.searchParams.get("npa"),
    };
  }
  const VALUE = /^(['"])(granted|denied)\1$/;
  function parseConsent(source, r) {
    const text = source.slice(0, LIMITS.paste);
    const re =
      /['"]consent['"]\s*,\s*['"](default|update)['"]\s*,\s*\{([^{}]{0,2000})\}/g;
    let m;
    let firstDefault = -1;
    while ((m = re.exec(text))) {
      const kind = m[1];
      if (kind === "default" && firstDefault < 0) firstDefault = m.index;
      const pair = /['"]?([a-z_]+)['"]?\s*:\s*(\[[^\]]*\]|['"][^'"]*['"]|[\w.]+)/gi;
      let p;
      while ((p = pair.exec(m[2]))) {
        const key = p[1];
        if (key === "region") {
          if (kind === "default") r.gcm.region = true;
          continue;
        }
        if (key === "wait_for_update") {
          r.gcm.waitForUpdate = true;
          continue;
        }
        if (!/_storage$|^ad_user_data$|^ad_personalization$/.test(key)) continue;
        const v = VALUE.exec(p[2]);
        if (!v) {
          r.gcm.malformed.push(key);
          continue;
        }
        // Keep the first default and the last update for each signal.
        if (kind === "default" && !(key in r.gcm.default)) r.gcm.default[key] = v[2];
        if (kind === "update") r.gcm.update[key] = v[2];
      }
    }
    if (r.gcm.region) r.gcm.default = {};
    const tag = text.search(
      /['"](config|event)['"]\s*,|googletagmanager\.com\/(gtm|gtag)\/js|['"]gtm\.start['"]/,
    );
    if (tag >= 0) r.gcm.order = firstDefault < 0 ? "missing" : firstDefault < tag ? "before" : "after";
  }

  // ---------- inputs ----------
  function fromSource(text) {
    const r = emptyReport("page source");
    const urls = text
      .slice(0, LIMITS.paste)
      .match(/(?:https?:)?\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:\/[^\s"'<>`\\)]*)?/gi) || [];
    for (const raw of new Set(urls.slice(0, 5000)))
      addUrl(r, raw.startsWith("//") ? "https:" + raw : raw.replace(/&amp;/g, "&"), "source");
    parseConsent(text, r);
    return r;
  }
  function fromHar(data) {
    const r = emptyReport("HAR");
    const entries = data.log.entries;
    if (entries.length > 100000) throw Error("This HAR has too many requests. Export a single page load.");
    const sorted = [...entries].sort((a, b) =>
      String(a?.startedDateTime).localeCompare(String(b?.startedDateTime)),
    );
    const page = data.log.pages?.[0]?.title;
    try {
      if (page) r.origin = new URL(page).origin;
    } catch {}
    for (const entry of sorted) {
      const url = addUrl(r, entry?.request?.url, "request");
      for (const c of entry?.request?.cookies || []) addKey(r, c?.name);
      for (const c of entry?.response?.cookies || []) addKey(r, c?.name);
      for (const h of entry?.response?.headers || [])
        if (/^set-cookie$/i.test(h?.name))
          for (const line of String(h.value).split("\n")) addKey(r, line.split("=")[0]);
      if (!url) continue;
      if (!r.origin && entry?.request?.method === "GET" && /html/.test(entry?.response?.content?.mimeType || ""))
        r.origin = url.origin;
      const hit = googleHit(url);
      if (hit && r.hits.length < LIMITS.hits) r.hits.push(hit);
      // Inline page bodies may carry the consent commands themselves.
      const body = entry?.response?.content;
      if (body?.text && /html|javascript/.test(body.mimeType || "") && body.encoding !== "base64")
        parseConsent(String(body.text), r);
    }
    for (const hit of r.hits)
      for (const sig of SIGNALS) {
        const v = hit.gcs?.[sig];
        if (v) r.gcm.network[sig] = v;
      }
    return r;
  }
  function scanSource(data) {
    for (const candidate of [data, data?.scanner, data?.scan, data?.import])
      if (candidate?.suggestions && typeof candidate.origin === "string") return candidate;
    return null;
  }
  function fromScan(data) {
    const scan = scanSource(data);
    const r = emptyReport("ConsentUI scan");
    try {
      r.origin = new URL(scan.origin).origin;
    } catch {}
    const known = new Map(catalog.map((e) => [e.name, e]));
    for (const v of Array.isArray(scan.suggestions.vendors) ? scan.suggestions.vendors : [])
      addVendor(r, known.get(String(v?.name)), "scan");
    for (const c of Array.isArray(scan.suggestions.cookies) ? scan.suggestions.cookies : [])
      addKey(r, c?.name);
    r.scanState = {
      review: scan.review === true,
      pages: Array.isArray(scan.pages) ? scan.pages.length : 0,
      unavailable: Array.isArray(scan.pages)
        ? scan.pages.filter((p) => p?.state === "unavailable").length
        : 0,
      google:
        typeof scan.verification?.google === "string"
          ? scan.verification.google
          : (Array.isArray(scan.results) ? scan.results : [])
              .map((x) => x?.verification?.google)
              .find((g) => typeof g === "string") || null,
      proxy: Array.isArray(scan.suggestions.proxyIndicators) ? scan.suggestions.proxyIndicators.length : 0,
    };
    return r;
  }
  function analyse(text) {
    let data = null;
    const trimmed = text.trim();
    if (/^[[{]/.test(trimmed)) {
      try {
        data = JSON.parse(trimmed);
      } catch {
        throw Error("This looks like JSON but could not be read. Check that the file is complete.");
      }
    }
    if (data && Array.isArray(data?.log?.entries)) return fromHar(data);
    if (data && scanSource(data)) return fromScan(data);
    if (data) throw Error("Expected a ConsentUI scan (with origin and suggestions) or a HAR export.");
    return fromSource(text);
  }
  function merge(a, b) {
    if (!a) return b;
    a.kind += " + " + b.kind;
    a.origin ||= b.origin;
    for (const [name, row] of b.vendors)
      for (const s of row.signals) addVendor(a, row.entry, s);
    for (const [k, v] of b.cookies) a.cookies.set(k, v);
    a.unknownCookies += b.unknownCookies;
    a.requests += b.requests;
    for (const part of ["default", "update", "network"])
      a.gcm[part] = { ...b.gcm[part], ...a.gcm[part] };
    a.gcm.region ||= b.gcm.region;
    if (a.gcm.region) a.gcm.default = {};
    a.gcm.waitForUpdate ||= b.gcm.waitForUpdate;
    a.gcm.malformed.push(...b.gcm.malformed);
    a.gcm.order ||= b.gcm.order;
    a.hits.push(...b.hits);
    a.scanState ||= b.scanState;
    return a;
  }

  // ---------- findings ----------
  function findings(r) {
    const out = [];
    const add = (level, text) => out.push({ level, text });
    const names = [...r.vendors.keys()];
    const d = r.gcm.default;
    const google =
      names.some((n) => /^Google (Analytics|Ads|Tag Manager)$/.test(n)) ||
      r.hits.length > 0 ||
      r.gcm.order !== null ||
      Object.keys(d).length > 0;
    const s = r.scanState;
    if (s) {
      if (s.review) add("review", "The scan marked this site for review. Open the full report for scenario details.");
      else add("pass", "The scan finished without review items.");
      if (s.unavailable) add("review", s.unavailable + " scanned page(s) could not be loaded. Coverage is incomplete.");
      if (s.google === "review") add("review", "The scanner flagged the Google consent sequence for review.");
      if (s.proxy) add("review", s.proxy + " possible first-party proxy signal(s). Check where those requests go.");
    }
    if (google) {
      const hasDefault = Object.keys(d).length > 0;
      if (r.gcm.region) add("info", "Regional defaults found. Test each region in Tag Assistant. The applicable default is unknown.");
      else if (r.gcm.order === "missing" || (!hasDefault && r.kind.includes("source")))
        add("info", "No Google default command was visible in the supplied evidence. Check Tag Assistant before making changes.");
      else if (r.gcm.order === "after")
        add("review", "The consent default appears after a Google tag or config command. Set the default first.");
      else if (r.gcm.order === "before") add("pass", "The consent default comes before Google tags in this source.");
      if (hasDefault && !r.gcm.region) {
        const missing = SIGNALS.filter((k) => !(k in d));
        if (missing.length) add("review", "Consent Mode v2 needs " + missing.join(" and ") + " in the default.");
        else add("pass", "The default sets all four Consent Mode v2 signals.");
        const granted = SIGNALS.filter((k) => d[k] === "granted");
        if (granted.length)
          add("review", "The default grants " + granted.join(", ") + " before any choice. Opt-in regions usually need denied.");
        if (!Object.keys(r.gcm.update).length && r.kind.includes("source"))
          add("info", "No consent update command found in this source. It may run from the notice script.");
      }
      if (r.gcm.malformed.length)
        add("review", "Values that are not 'granted' or 'denied' (or are set dynamically): " + [...new Set(r.gcm.malformed)].join(", ") + ".");
      const noState = r.hits.filter((h) => !h.gcs && !h.gcd && /collect/.test(h.endpoint));
      if (noState.length) add("info", noState.length + " collection request(s) had no recognized consent encoding. Verify in Tag Assistant.");
      if (r.hits.some(h => h.gcs?.analytics_storage === "denied"))
        add("info", "GA4 can send events with analytics storage denied. Check user_id and custom dimensions separately. A denied signal cannot establish anonymity.");
      const first = r.hits.find((h) => h.gcs);
      if (first?.gcs.analytics_storage === "granted" || first?.gcs.ad_storage === "granted")
        add("info", "The first decoded Google storage signal included a grant. Check whether a choice preceded it.");
      if (r.hits.some((h) => h.gcd && SIGNALS.slice(2).some((k) => h.gcd[k][0] === "not set" && h.gcd[k][1] === "not set")))
        add("info", "The community gcd decoder could not confirm both advertising signals. Verify in Tag Assistant.");
      if (r.hits.some((h) => h.firstParty))
        add("info", "Google requests went to a first-party or server-side endpoint. Server tagging decisions are not visible here.");
      if (names.includes("Google Tag Manager"))
        add("info", "Tag Manager loads other tags. Review each container's tags and consent settings.");
    }
    if (names.includes("Microsoft Clarity"))
      add("info", "Clarity needs both analytics and session replay consent.");
    for (const [, row] of r.vendors)
      if (row.entry.purpose === "replay")
        add("review", row.entry.name + " records sessions. Confirm it waits for replay consent.");
    if (!names.length && !out.length)
      add("info", "No catalog services matched. Unknown services, server-side tagging and later events are not visible here.");
    return out;
  }

  // ---------- rendering ----------
  function render(r) {
    report = r;
    $("summary").replaceChildren(
      ...[
        ["Evidence", r.kind],
        ["Services", String(r.vendors.size)],
        ["Storage names", String(r.cookies.size)],
        ["Google requests", String(r.hits.length)],
      ].map(([k, v]) => el("div", null, el("dt", null, k), el("dd", null, v))),
    );
    const items = findings(r);
    $("findings").replaceChildren(
      ...items.map((f) =>
        el("li", { class: f.level }, el("span", { class: "pill" }, f.level === "pass" ? "Pass" : f.level === "review" ? "Review" : "Note"), " ", f.text),
      ),
    );
    const rows = [...r.vendors.values()].sort((a, b) => a.entry.name.localeCompare(b.entry.name));
    $("vendors").replaceChildren(
      ...(rows.length
        ? rows.map(({ entry, signals }) =>
            el(
              "tr",
              null,
              el("th", { scope: "row" }, el("a", { href: "detectors.html#" + entry.slug }, entry.name)),
              el("td", null, PURPOSE[entry.purpose] || entry.purpose),
              el("td", null, [...signals].join(", ")),
            ),
          )
        : [el("tr", null, el("td", { colspan: "3" }, "No catalog services matched."))]),
    );
    $("cookie-note").textContent =
      (r.cookies.size ? "Catalog storage names: " + [...r.cookies.keys()].slice(0, 40).join(", ") + ". " : "") +
      (r.unknownCookies
        ? r.unknownCookies + " other storage name(s) were counted but not shown or kept."
        : "");
    const cell = (v) => el("td", { class: v ? "v-" + v.replace(/\s/g, "-") : "v-none" }, v || "—");
    $("signals").replaceChildren(
      ...SIGNALS.map((sig) =>
        el("tr", null, el("th", { scope: "row" }, el("code", null, sig)), cell(r.gcm.default[sig]), cell(r.gcm.update[sig]), cell(r.gcm.network[sig])),
      ),
    );
    $("hits-box").hidden = !r.hits.length;
    $("hits").replaceChildren(
      ...r.hits.slice(0, 50).map((h, i) =>
        el(
          "tr",
          null,
          el("td", null, String(i + 1)),
          el("td", null, el("code", null, h.endpoint)),
          el("td", null, h.gcs ? "ad " + h.gcs.ad_storage + " · analytics " + h.gcs.analytics_storage : "—"),
          el(
            "td",
            null,
            h.gcd
              ? SIGNALS.map((k) => k.replace(/_storage$/, "").replace("ad_", "ad ") + ": " + h.gcd[k].join(" → ")).join(" · ")
              : "—",
          ),
        ),
      ),
    );
    $("origin").value = r.origin && /^https:/.test(r.origin) ? r.origin : $("origin").value;
    $("convert-status").textContent = "";
    $("results").hidden = false;
    $("results-title").focus();
  }

  // ---------- evidence form ----------
  async function readFile(input) {
    const file = input.files?.[0];
    if (!file) return null;
    if (file.size > LIMITS.file) throw Error(file.name.slice(0, 60) + " is larger than 50 MB. Export a single page load.");
    return file.text();
  }
  $("evidence-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = $("evidence-status");
    status.textContent = "Checking…";
    try {
      await ready.catch(() => {
        throw Error("The detection directory could not be loaded. Reload the page and try again.");
      });
      let r = null;
      const inputs = [await readFile($("scan-file")), await readFile($("har-file"))];
      const pasted = $("paste").value;
      if (pasted.length > LIMITS.paste) throw Error("Pasted text is larger than 5 MB.");
      if (pasted.trim()) inputs.push(pasted);
      const texts = inputs.filter((t) => t && t.trim());
      if (!texts.length) throw Error("Add a scan, a HAR file or page source first.");
      for (const text of texts) r = merge(r, analyse(text));
      texts.length = 0;
      render(r);
      status.textContent = "Checked " + r.kind + ". " + r.vendors.size + " service(s) matched.";
    } catch (err) {
      status.textContent = err.message;
    }
  });
  $("evidence-form").addEventListener("reset", () => {
    report = null;
    $("results").hidden = true;
    for (const id of ["summary", "findings", "vendors", "signals", "hits"]) $(id).replaceChildren();
    $("evidence-status").textContent = "Cleared.";
  });

  // ---------- dashboard conversion ----------
  function toImport(r, origin) {
    return {
      origin,
      suggestions: {
        vendors: [...r.vendors.values()].map(({ entry }) => ({ name: entry.name, purpose: entry.purpose })),
        cookies: [...r.cookies].map(([name, vendor]) => ({
          name,
          vendor,
          purpose: catalog.find((e) => e.name === vendor)?.purpose || "review",
        })),
        proxyIndicators: [],
        sdkSignals: [],
      },
    };
  }
  function httpsOrigin(value) {
    try {
      const u = new URL(value.trim());
      return u.protocol === "https:" && u.hostname.includes(".") && !u.username && !u.password ? u.origin : null;
    } catch {
      return null;
    }
  }
  $("convert-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const origin = httpsOrigin($("origin").value);
    if (!report) return;
    if (!origin) {
      $("convert-status").textContent = "Enter the HTTPS origin of the site, such as https://www.example.com.";
      $("origin").setAttribute("aria-invalid", "true");
      return;
    }
    $("origin").removeAttribute("aria-invalid");
    const blob = new Blob([JSON.stringify(toImport(report, origin), null, 2)], { type: "application/json" });
    const a = el("a", { href: URL.createObjectURL(blob), download: "consentui-import.json" });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    $("convert-status").textContent = "Downloaded consentui-import.json for " + origin + ". Import it from the dashboard's scanner field.";
  });

  // ---------- command builder ----------
  function scanTarget(value) {
    let u;
    try {
      u = new URL(value.trim());
    } catch {
      return null;
    }
    const local = u.protocol === "http:" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname);
    if (!(u.protocol === "https:" || local) || u.username || u.password) return null;
    return u.origin + u.pathname;
  }
  const quote = (s) => "'" + s.replace(/'/g, "'\\''") + "'";
  $("command-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const status = $("command-status");
    const target = scanTarget($("site").value);
    $("site").toggleAttribute("aria-invalid", !target);
    if (!target) {
      $("command-box").hidden = true;
      status.textContent = "Enter an HTTPS URL, or http://localhost for a local build.";
      return;
    }
    if (!$("approved").checked) {
      $("command-box").hidden = true;
      status.textContent = "Confirm that you operate this site or have approval to scan it.";
      return;
    }
    const env = [];
    const mode = $("google-mode").value;
    if (mode !== "auto") env.push("CONSENTUI_GOOGLE_MODE=" + mode);
    if ($("reload").checked) env.push("CONSENTUI_CHECK_RELOAD=true");
    const scan = [
      ...env,
      "npx consentui scan " + quote(target),
      ...($("discover").checked ? ["--discover --max-pages 3"] : []),
      "--output consentui-scan.json",
    ].join(" ");
    $("command").textContent = "npm install --no-save https://consentui-beta.loiu92.workers.dev/downloads/consentui-1.9.0.tgz playwright\nnpx playwright install chromium --only-shell\n" + scan;
    $("command-box").hidden = false;
    status.textContent = "Run this in a terminal, then add consentui-scan.json below. Existing files are never overwritten.";
  });
  $("copy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("command").textContent);
      $("command-status").textContent = "Command copied.";
    } catch {
      $("command-status").textContent = "Copy failed. Select the command and copy it manually.";
    }
  });

  // ---------- Consent Mode playground ----------
  function simulate() {
    const allowed = new Set([...$("sim").querySelectorAll("input:checked")].map((i) => i.value));
    const state = (k) => (allowed.has(k) ? "granted" : "denied");
    const body = SIGNALS.map((k) => "  " + k + ": '" + state(k) + "'").join(",\n");
    $("sim-code").textContent =
      "// Before any tag loads\ngtag('consent', 'default', {\n" +
      SIGNALS.map((k) => "  " + k + ": 'denied'").join(",\n") +
      ",\n  wait_for_update: 500\n});\n\n// After the visitor chooses\ngtag('consent', 'update', {\n" +
      body +
      "\n});";
    const bit = (k) => (allowed.has(k) ? "1" : "0");
    const gcd = SIGNALS.map((k) => (allowed.has(k) ? "r" : "q")).join("3");
    $("sim-out").textContent =
      "Expected gcs=G1" + bit("ad_storage") + bit("analytics_storage") +
      " · gcd letters " + gcd.replace(/3/g, " ") +
      (allowed.has("ad_storage") && !allowed.has("ad_user_data")
        ? " · Ads can store cookies but cannot receive user data for measurement."
        : "") +
      (!allowed.size ? " · Under advanced mode Google may still receive cookieless pings." : "");
  }
  $("sim").addEventListener("change", simulate);
  simulate();
})();

// Hosted scan. Nothing leaves this tab until the person starts a scan: then the
// target URL (and a challenge token, if required) goes to the ConsentUI scanner
// API, which loads the page in an isolated cloud browser and returns a summary.
(() => {
  const $ = (id) => document.getElementById(id);
  const api = location.origin;
  for (const { id, label } of Object.values(profiles))
    $("scan-region").add(new Option(label, id));
  const SIGNALS = ["ad_storage", "analytics_storage", "ad_user_data", "ad_personalization"];
  const SCENARIOS = {
    initial: ["Before any choice", "Desktop, first load"],
    reject: ["After reject", "Desktop, reject clicked"],
    accept: ["After accept", "Desktop, accept clicked"],
    withdraw: ["After withdrawal", "Desktop, reopened and rejected after accepting"],
    partial: ["Analytics only", "Desktop, only analytics selected"],
    mobile: ["Phone, first load", "390 × 844, before any choice"],
    "mobile-reject": ["Phone · Reject", "390 × 844, reject clicked"],
    "mobile-accept": ["Phone · Accept", "390 × 844, accept clicked"],
    "mobile-withdraw": ["Phone · Withdraw", "390 × 844, reopened and rejected after accepting"],
    "mobile-partial": ["Phone · Analytics only", "390 × 844, only analytics selected"],
  };
  const ERRORS = {
    url: "Enter a public HTTPS address without a port, user name or password.",
    redirect: "The page redirected to another site or did not say where to go.",
    page: "The address did not return an HTML page.",
    budget: "The page needed more requests or data than one scan allows.",
    timeout: "The scan took too long and was stopped.",
  };
  let config = null;
  let scan = null;
  let controller = null;

  $("scan-api").textContent = new URL(api).host;

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === "class") node.className = v;
      else node.setAttribute(k, v);
    }
    for (const c of children.flat()) if (c != null && c !== false) node.append(c);
    return node;
  }
  const list = (a) => (a.length ? a.join(", ") : "none");
  const status = (text) => ($("scan-status").textContent = text);

  function target(value) {
    let u;
    try {
      const raw = value.trim();
      if (!raw || /[\\\s]/.test(raw) || raw.startsWith("/")) return null;
      u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : "https://" + raw);
    } catch {
      return null;
    }
    if (u.protocol !== "https:" || u.port || u.username || u.password ||
        !/^(?:[a-z0-9][a-z0-9-]{0,62}\.)+[a-z]{2,63}$/.test(u.hostname) ||
        /\.(localhost|internal|local|lan|home|arpa|onion|invalid)$/.test(u.hostname)) return null;
    u.search = "";
    u.hash = "";
    return u.href.length <= 2048 ? u.href : null;
  }
  function trusted(value) {
    try {
      const u = new URL(value);
      if (u.username || u.password) return null;
      if (u.protocol === "https:" || (u.protocol === "http:" && ["127.0.0.1", "localhost"].includes(u.hostname)))
        return u.href.replace(/[#?].*$/, "").replace(/\/+$/, "");
    } catch {}
    return null;
  }

  // Optional AI guidance: only fixed provider names, scenario IDs and tip codes are accepted.
  const AI_PROVIDERS = ["L92 Labs AI Smart Router","Anthropic","OpenAI","OpenRouter"];
  const AI_TIPS = ["verify-storage", "check-google", "verify-controls", "inspect-requests", "test-withdrawal"];
  function aiView(requested, cfg, data) {
    if (!requested) return null;
    const off = (provider) => ({ provider, status: "unavailable", actions: [], tips: [] });
    if (!cfg?.ai) return off("");
    const ai = data?.ai;
    if (!ai || typeof ai !== "object" || ai.provider !== cfg.ai.provider || !["assisted", "unavailable", "unused"].includes(ai.status))
      return off(cfg.ai.provider);
    const ids = new Set((data.results || []).map((r) => r?.scenario));
    const pick = (list, ok) => [...new Set((Array.isArray(list) ? list : []).filter((v) => typeof v === "string" && ok(v)))].slice(0, 8);
    const assisted = ai.status === "assisted";
    return {
      provider: cfg.ai.provider,
      status: ai.status,
      ...(assisted && ["agreed","disputed","unavailable"].includes(ai.review) ? {
        review: ai.review, reviewedScenarios: pick(ai.reviewedScenarios, v => ids.has(v))
      } : {}),
      checks: assisted && Array.isArray(ai.checks) ? ai.checks.filter(c => c && ids.has(c.scenario) && AI_TIPS.includes(c.tip)).slice(0,5) : [],
      actions: assisted ? pick(ai.actions, (v) => ids.has(v)) : [],
      tips: assisted ? pick(ai.tips, (v) => AI_TIPS.includes(v)) : [],
    };
  }

  async function loadConfig(signal) {
    if (config) return config;
    const res = await fetch(api + "/api/check", { credentials: "omit", cache: "no-store", signal });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || typeof data !== "object") throw Error("The scanner is not available right now. Try again later or use the local scanner below.");
    config = {
      runners: Array.isArray(data.runners) ? data.runners : [],
      siteKey: typeof data.siteKey === "string" && data.siteKey ? data.siteKey : null,
      dashboard: typeof data.dashboard === "string" ? trusted(data.dashboard) : null,
      ai: data.ai && typeof data.ai === "object" && data.ai.available === true && AI_PROVIDERS.includes(data.ai.provider)
        ? { provider: data.ai.provider }
        : null,
    };
    return config;
  }

  function challenge(signal) {
    return new Promise((resolve, reject) => {
      const box = $("scan-challenge");
      const frame = el("iframe", {
        src: api + "/api/check/challenge",
        title: "Human check",
        referrerpolicy: "no-referrer",
      });
      const done = () => {
        removeEventListener("message", onMessage);
        signal.removeEventListener("abort", onAbort);
        frame.remove();
        box.hidden = true;
      };
      const onMessage = (event) => {
        if (event.source !== frame.contentWindow || event.origin !== api) return;
        const d = event.data;
        if (!d || d.type !== "consentui-token" || typeof d.token !== "string" || !d.token || d.token.length > 2048) return;
        done();
        resolve(d.token);
      };
      const onAbort = () => {
        done();
        reject(signal.reason);
      };
      addEventListener("message", onMessage);
      signal.addEventListener("abort", onAbort, { once: true });
      box.append(frame);
      box.hidden = false;
      box.scrollIntoView({block:"center"});
      status("Waiting for the human check…");
    });
  }

  function valid(data, url, profile) {
    try {
      const origin = new URL(data.origin);
      const host = (u) => u.hostname.replace(/^www\./, "");
      if (host(origin) !== host(new URL(url))) return false;
      if (origin.protocol !== "https:" || origin.origin !== data.origin || origin.port) return false;
    } catch {
      return false;
    }
    const names = (arr) => Array.isArray(arr) && arr.every((item) => typeof item?.name === "string");
    const rows = data.results;
    const expected = data.profile ? Object.keys(SCENARIOS) : ["initial", "reject", "accept", "withdraw", "mobile"];
    if (data.profile ? !Object.keys(profile).every((k) => data.profile[k] === profile[k]) : profile.id !== "default" || profile.gpc) return false;
    return Array.isArray(rows) && rows.length === expected.length &&
      new Set(rows.map((r) => r?.scenario)).size === rows.length &&
      rows.every((r) => r && typeof r.scenario === "string" && expected.includes(r.scenario) &&
        typeof r.observed === "boolean" && Array.isArray(r.requests) && Array.isArray(r.storage) &&
        Array.isArray(r.hits) && r.requests.concat(r.storage).every((v) => typeof v === "string")) &&
      names(data.suggestions?.vendors) && names(data.suggestions?.cookies);
  }
  const strings = (a) => (Array.isArray(a) ? a.filter((v) => typeof v === "string").slice(0, 100) : []);

  // ---------- recommendations ----------
  function recommend(data) {
    const out = [];
    const add = (level, text, scenario, kind, advisory = false) => out.push({ level, text, scenario, kind, advisory });
    for (const row of data.results) {
      const { scenario: key, google, observed } = row;
      const action = key.replace(/^mobile-/, "");
      const prefix = key.startsWith("mobile") ? "Phone · " : "";
      const note = (text, kind, advisory = false) => add("review", prefix + text, key, kind, advisory);
      const info = text => add("info", prefix + text, key);
      if (!observed) {
        const message = {
          reject: "No recognized reject button was clicked. Check the banner by hand.",
          accept: "No recognized accept button was clicked, so the accepted state was not checked.",
          withdraw: "The notice could not be reopened and withdrawn with a recognized button.",
        };
        add("incomplete", prefix + (action === "partial" ? "Could not confirm an analytics-only choice. Test the individual controls manually." : message[action] || "The initial visit was not observed."), key, "action");
        continue;
      }
      const storage = strings(row.storage);
      const attempted = row.evidence?.regionalDefaults || row.hits.some(h => h?.gcs || h?.gcd) ||
        row.requests.some(name => ["Google Analytics", "Google Ads", "Google Tag Manager"].includes(name));
      const def = google?.default || {};
      const googleSeen = attempted || SIGNALS.some(k => def[k] || google?.update?.[k]);
      const upd = SIGNALS.filter((k) => google?.update?.[k] === "granted");
      const before = key === "initial" || key === "mobile";
      if (row.recordedChoice === "audience-only" && ["reject", "withdraw"].includes(action))
        note((action === "reject" ? "After refusal" : "After withdrawal") + ", the banner still recorded audience measurement as on. In France, limited measurement may be exempt. Check the actual configuration.", "audience", true);
      if (row.observations?.fields?.some(f => ["uid","user_id","email","custom_dimension"].includes(f.kind)))
        note("A request used a possible identifier or custom dimension field. Check its purpose and value locally. A field name alone does not prove identification or delivery.", "fields", true);
      if (action !== "accept") {
        const outside = row.requests.filter(name => {
          const purpose = data.suggestions.vendors.find(v => v.name === name)?.purpose;
          return ["marketing", "replay", "analytics"].includes(purpose) &&
            !(action === "partial" && purpose === "analytics") && !["Google Analytics", "Google Ads"].includes(name);
        });
        if (outside.length) note("Check attempted requests outside the current choice · " + list(outside) + ". A library load may be cookieless. Verify what was sent.", "attempt", true);
      }
      if (before) {
        if (row.evidence?.regionalDefaults)
          info("Regional defaults found. Language and time zone cannot establish which default applied. Verify from the target region in Tag Assistant.");
        const sequence = Array.isArray(row.evidence?.commands) ? row.evidence.commands.slice(-250) : [];
        const firstTag = sequence.findIndex((cmd) => ["config", "event"].includes(cmd));
        if (firstTag >= 0 && sequence.indexOf("default") > firstTag && !row.evidence.truncated)
          note("A Google configuration or event appeared before the consent default in the data layer. Verify the initialization order.", "default");
        if (storage.length) note("Storage matching " + list(storage) + " was present before any choice. Confirm its source and purpose.", "storage", true);
        const granted = SIGNALS.filter((k) => def[k] === "granted");
        const missing = SIGNALS.filter((k) => !def[k]);
        if (attempted && missing.length === SIGNALS.length) {
          const denied = row.hits.length && row.hits.every(h => h?.gcs === "G100");
          const message = denied
            ? "All captured Google pings indicated denied ad and analytics storage (G100). This does not establish the default timing or the other two signals."
            : "The scanner did not capture a Consent Mode default. Check the initial state and timing in Tag Assistant.";
          info(message);
        }
        if (granted.length) note("The Consent Mode default grants " + list(granted) + " before the visitor chooses.", "default");
        if (missing.length && missing.length < SIGNALS.length) info("No default was captured for " + list(missing) + ". Verify in Tag Assistant.");
      }
      if (row.hits.some(h => h?.gcs === "G100") && !before)
        info("G100 indicates storage denied for ads and analytics. Advanced Consent Mode can send cookieless events in this state.");
      if (action === "partial" || action === "accept") {
        const mismatch = row.hits.some(h => /^G1[01]{2}$/.test(h?.gcs) &&
          ["ad_storage","analytics_storage"].some((k,i) => {
            const state = google?.update?.[k] ?? def[k];
            return ["granted","denied"].includes(state) && (state === "granted") !== (h.gcs[i+2] === "1");
          }));
        if (mismatch) info("A Google request differs from the latest consent settings. Check whether the request preceded the update in Tag Assistant.");
      }
      if (action === "partial") {
        const extra = SIGNALS.filter((k) => k !== "analytics_storage" && (google?.update?.[k] ?? def[k]) === "granted");
        const other = storage.filter((name) => name !== sharedStorage && !["analytics", "necessary"].includes(data.suggestions.vendors.find((v) => v.name === name)?.purpose));
        if (extra.length) note("Analytics only · " + list(extra) + " still shows granted.", "partial");
        if (other.length) note("Analytics only · storage matching other optional purposes was present: " + list(other) + ".", "partial", true);
        if (row.hits.some((hit) => /^G11[01-]$/.test(hit?.gcs)))
          note("Analytics only · a Google request signaled granted ad storage. Check its timing.", "partial", true);
        if (googleSeen && google?.update?.analytics_storage !== "granted")
          info("Analytics only · no granted analytics update was observed. Check the saved choice in Tag Assistant.");
        continue;
      }
      if (action === "accept") {
        if (googleSeen && !upd.length) info("After acceptance, no granted Consent Mode update was seen. Check which purposes were offered.");
        continue;
      }
      const when = before ? "Before any choice" : action === "reject" ? "After reject" : "After withdrawal";
      if (!before && storage.length) note(when + ", storage matching " + list(storage) + " was present. A snapshot cannot establish a new write.", "storage", true);
      const inherited = SIGNALS.filter(k => def[k] === "granted" && google?.update?.[k] == null);
      if (!before && inherited.length) note(when + ", the default still grants " + list(inherited) + " with no overriding update observed.", "update");
      if (upd.length) note(when + ", the latest observed Consent Mode update shows " + list(upd) + " as granted.", "update");
      const grants = row.hits?.some((h) => /^G1(?:1[01-]|[01-]1)$/.test(h?.gcs));
      if (grants) note(when + ", an attempted Google request signaled granted storage (gcs). Check the order of consent updates and requests.", "update", true);
      if (action === "reject" && !row.recordedChoice && !storage.length && !upd.length && !inherited.length && !grants)
        add("info", prefix + "No recognized storage or granted update was observed after rejection.", key);
    }
    if (Number(data.skipped) > 0)
      add("info", data.skipped + " request(s) were skipped: POST requests, beacons, other-origin data calls and failed assets are not replayed, so some trackers can be missed.");
    if (!strings(data.suggestions?.vendors?.map?.((v) => v?.name)).length)
      add("info", "No recognized services were seen. Server-side tagging, POST-only trackers and events after the scan are not visible.");
    if (data.results.some(r => r.requests.includes("Google Fonts")))
      add("info", "Google Fonts is an external font resource. Its presence alone does not show analytics or advertising activity. Self-host the fonts to avoid external font requests.");
    if (data.results.some(r => r.storage.includes(sharedStorage)))
      add("info", "Piwik PRO and Matomo both use _pk_id. and _pk_ses. prefixes. Check the writer before naming a provider. These prefixes are excluded from suggested vendors.");
    return out;
  }

  // ---------- render ----------
  function value(v) {
    return el("span", { class: v ? "v-" + v : "v-none" }, v || "not observed");
  }
  function gcs(v) {
    if (!/^G1[01-]{2}$/.test(v || "")) return "—";
    const s = (c) => (c === "1" ? "granted" : c === "0" ? "denied" : "not set");
    return "ad " + s(v[2]) + ", analytics " + s(v[3]);
  }
  function scenario(r) {
    const [title, sub] = SCENARIOS[r.scenario];
    const card = el("article", { class: "scenario" + (r.observed ? "" : " incomplete"), "data-scenario": r.scenario });
    card.append(
      el("header", null, el("h4", null, title), el("span", { class: "pill" }, r.observed ? "Observed" : "Incomplete")),
      el("p", { class: "hint" }, r.observed ? sub : (r.scenario.startsWith("mobile") ? "Phone" : "Desktop") + " · action unconfirmed"),
    );
    if (!r.observed) {
      card.append(el("p", null, r.scenario.endsWith("partial") ? "No confirmed split between analytics and other optional purposes." : r.scenario.endsWith("withdraw") ? "No recognized button reopened and withdrew consent." : "No recognized consent button was found or clicked, so nothing was recorded."));
      return card;
    }
    if (r.recordedChoice === "audience-only" || r.recordedChoice === "all")
      card.append(el("p", {class:"hint"}, r.recordedChoice === "all"
        ? "Banner record: all six purposes on."
        : "Banner record: essential functions and audience measurement on. Ads, personalization, CRM linking and screen recording off."));
    if (["analytics-and-ads", "analytics-only", "necessary-only"].includes(r.recordedChoice))
      card.append(el("p", {class:"hint"}, "Saved banner choice: " + ({
        "analytics-and-ads": "analytics and advertising on.",
        "analytics-only": "analytics on, advertising off.",
        "necessary-only": "analytics and advertising off."
      })[r.recordedChoice]));
    const google = r.google || {};
    const rows = SIGNALS.map((k) => el("tr", null, el("th", { scope: "row" }, el("code", null, k)), el("td", null, value(google.default?.[k])), el("td", null, value(google.update?.[k]))));
    const hits = Array.isArray(r.hits) ? r.hits.filter((h) => h && (h.gcs || h.gcd)) : [];
    const pings = new Map();
    for (const h of hits) {
      const label = [h.gcs && "gcs=" + h.gcs + " (" + gcs(h.gcs) + ")", h.gcd && "gcd=" + h.gcd].filter(Boolean).join(", ");
      pings.set(label, (pings.get(label) || 0) + 1);
    }
    card.append(
      el("dl", { class: "facts" },
        el("div", null, el("dt", null, "Attempted requests"), el("dd", null, list(strings(r.requests)))),
        el("div", null, el("dt", null, "Storage"), el("dd", null, list(strings(r.storage))))),
      el("div", { class: "table" },
        el("table", null,
          el("thead", null, el("tr", null, el("th", { scope: "col" }, "Google"), el("th", { scope: "col" }, "Default"), el("th", { scope: "col" }, "Update"))),
          el("tbody", null, rows))),
      hits.length ? el("p", { class: "hint" }, "Google pings: " + [...pings].map(([label, n]) => n > 1 ? label + " ×" + n : label).join(" · ")) : "",
    );
    if (hits.some(h => h.gcs === "G100"))
      card.append(el("p", { class: "hint" }, "G100 is consistent with cookieless measurement. It cannot confirm anonymity, the other two consent signals or what the server received."));
    if (r.evidence) {
      const { commands, truncated, unknownHosts, firstParty } = r.evidence;
      const timeline = (Array.isArray(commands) ? commands.slice(-250) : []).filter((k) => ["config", "event", "default", "update"].includes(k));
      if (timeline.length) {
        const order = el("details", { class: "check-order" },
          el("summary", null, "Data layer order · " + timeline.length + (truncated ? " (partial)" : "")),
          el("p", { class: "hint" }, "Queue order at this step, including earlier commands in this visit. Network delivery and timing are unknown."),
          el("ol", null, ...timeline.map((cmd) => el("li", null, cmd))));
        card.append(order);
      }
      if (Number.isInteger(unknownHosts) && unknownHosts > 0)
        card.append(el("p", { class: "hint" }, "Unclassified external hosts · " + unknownHosts + (unknownHosts === 100 ? "+" : "") + ". Review scripts and data calls in your browser."));
      if (strings(firstParty).length)
        card.append(el("p", { class: "hint" }, "Possible first-party measurement · " + list(strings(firstParty)) + ". Path patterns cannot confirm downstream delivery."));
    }
    return card;
  }
  // Older runners label shared _pk_ storage as Matomo Cloud. A matching
  // network request can support a suggestion, a shared prefix alone cannot.
  const sharedStorage = "Matomo or Piwik PRO";
  function distinguishStorage(data) {
    const matomo = "Matomo Cloud";
    const matched = data.results.some(r => r.requests.includes(matomo));
    const suggestions = data.suggestions;
    return {
      ...data,
      results: data.results.map(r => ({
        ...r,
        ...(Array.isArray(r.observations?.storage) ? {observations: {
          ...r.observations, storage: r.observations.storage.map(item =>
            item.vendor === matomo ? {...item, vendor:sharedStorage} : item)
        }} : {}),
        storage: r.storage.map(name => name === matomo ? sharedStorage : name),
      })),
      suggestions: {
        ...suggestions,
        vendors: suggestions.vendors.filter(v => v.name !== matomo || matched),
        cookies: suggestions.cookies.filter(c => c.vendor !== matomo),
      },
    };
  }
  function render(data, sample = false, ai = null) {
    data = distinguishStorage(data);
    // The raw queue includes earlier choices. Keep that history in the replay,
    // but use only the action-specific update for the report and exports.
    data = {...data, results: data.results.map(row => {
      if (!row.observations?.forensics || ["initial", "mobile"].includes(row.scenario)) return row;
      return {...row, google:{...row.google, update:row.observations.actionUpdate}};
    })};
    const root = $("scan-results");
    root.dataset.report = sample ? "sample" : "live";
    const recs = recommend(data);
    window.renderCheckerReport({
      root, data, sample, scenario, recs, dashboard: config?.dashboard, ai,
    });
    if (window.renderDeep10) {
      const detail = el("div", {id:"scan-deep-results"});
      const summary = root.querySelector("#scan-score");
      if (data.deep && summary) {
        summary.before(detail);
        const jump = root.querySelector('.cr-jump a[href="#scan-score"]');
        if (jump) jump.href = "#scan-deep-results";
        const option = root.querySelector('.cr-jump option[value="scan-score"]');
        if (option) option.value = detail.id;
        detail.tabIndex = -1;
        const legacy = el("details",{class:"cr-rubric"},el("summary",{},"Original device rubric and baseline tools"));
        for (const node of summary.querySelectorAll(":scope > h4, :scope > .cr-scorehead, :scope > .cr-devs, :scope > .cr-rubric")) legacy.append(node);
        summary.append(legacy);
      } else summary?.after(detail);
      window.renderDeep10(detail, data, {sample});
    }
    window.renderCheckerEvidence?.({root, data});
    window.renderCheckerVendors?.({root, data});
    window.renderCheckerMarkets?.({root,data});
    window.renderInspector11?.(root, data, {sample, dashboard:config?.dashboard, ai});
    window.renderCheckerPrint?.({root, data, sample, recs, ai});
    scan = sample ? null : data;
    root.hidden = false;
    $("scan-link").hidden = sample;
  }

  // ---------- handoff ----------
  $("scan-results").addEventListener("click", (event) => {
    if (!scan || !event.target.closest("#scan-handoff")) return;
    const vendors = (scan.suggestions?.vendors || []).map((v) => v?.name).filter((n) => typeof n === "string");
    if (config?.dashboard) {
      const href = config.dashboard + "/#scan=" + encodeURIComponent(JSON.stringify({ origin: scan.origin, vendors }));
      window.open(href, "_blank", "noopener");
      return;
    }
    const body = {
      origin: scan.origin,
      suggestions: {
        vendors: scan.suggestions.vendors.map(({ name, purpose }) => ({ name, purpose })),
        cookies: scan.suggestions.cookies.map(({ name, vendor, purpose }) => ({ name, vendor, purpose })),
        proxyIndicators: [],
        sdkSignals: [],
      },
    };
    const a = el("a", { href: URL.createObjectURL(new Blob([JSON.stringify(body, null, 2)], { type: "application/json" })), download: "consentui-scan-suggestions.json" });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    status("Downloaded consentui-scan-suggestions.json.");
  });

  const progress = $("scan-progress");
  const cancel = $("scan-cancel");
  const bar = cancel.parentElement;
  let clock;
  progress.oncancel = (e) => { e.preventDefault(); controller?.abort(); };
  function startProgress(url) {
    $("progress-host").textContent = new URL(url).host;
    progress.querySelector(".progress-bottom").append(cancel);
    const start = performance.now();
    const tick = () => {
      const seconds = Math.floor((performance.now() - start) / 1000);
      $("scan-elapsed").textContent = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
    };
    tick();
    clock = setInterval(tick, 1000);
    progress.showModal();
  }
  function stopProgress() {
    clearInterval(clock);
    if (progress.open) progress.close();
    if (cancel.parentElement !== bar) bar.append(cancel);
  }
  const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
  const reportId = location.pathname.match(/^\/checker\/([^/]+)$/)?.[1];
  function showReport(data, ai, share, saved = false, sample = false) {
    render(data, sample, ai);
    const observed = data.results.filter(r => r.observed).length;
    const count = observed + " of " + data.results.length + " scenarios observed";
    const strip = el("div", {class:"report-strip"}, el("strong",{},count));
    if (uuid.test(share?.id) && Number.isFinite(share.expires)) {
      const href = location.origin + "/checker/" + share.id;
      if (!saved) history.replaceState(null, "", href);
      const copy = el("button", {type:"button"}, "Copy report link");
      const note = el("span", {role:"status"}, (saved ? "Saved report without screenshots. " : "") +
        "Link expires " + new Date(share.expires).toLocaleString());
      copy.onclick = async () => {
        try { await navigator.clipboard.writeText(href); copy.textContent = "Link copied"; }
        catch { note.textContent = href; }
      };
      strip.append(note, copy);
    } else if (share === null) strip.append(el("span",{}, "Link unavailable. This report is only in this tab."));
    if (sample) {
      strip.append(el("span", {}, "Static example · No live scan or AI request."));
      document.title = "Fold Press example report · Consent Inspector";
    }
    const again = el("button", {type:"button"}, sample ? "Check your site" : "New scan");
    again.onclick = () => {
      if (sample) return location.assign("/checker/");
      $("scan-url").focus({preventScroll:true});
      $("scan-form").scrollIntoView({block:"center"});
    };
    strip.append(again);
    const root = $("scan-results");
    root.prepend(strip);
    $("scan-results-title").focus({preventScroll:true});
    root.scrollIntoView({block:"start", behavior:"instant"});
  }
  async function restoreReport(id) {
    const root = $("scan-results");
    root.hidden = false;
    $("scan-link").hidden = true;
    root.textContent = "Opening saved report…";
    root.scrollIntoView({block:"start"});
    const signal = AbortSignal.timeout(12000);
    const attempt = controller = new AbortController();
    try {
      const response = await fetch(api + "/api/check/reports/" + id, {
        signal:AbortSignal.any([attempt.signal,signal]), credentials:"omit",cache:"no-store",
      });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (!valid(data, data.origin, data.profile || profiles.default) || !(data.expires > Date.now())) throw Error();
      if (controller !== attempt) return;
      showReport(data, aiView(!!data.ai, {ai:AI_PROVIDERS.includes(data.ai?.provider) ? data.ai : null}, data), {id, expires:data.expires}, true);
    } catch {
      if (controller !== attempt) return;
      root.replaceChildren(el("p",{role:"alert"},"This report has expired or is unavailable. Start a new scan above."));
    } finally {
      if (controller === attempt) controller = null;
    }
  }

  // ---------- form ----------
  const deepAudit = $("scan-deep");
  let previousExtended = false;
  deepAudit.onchange = () => {
    if (deepAudit.checked) previousExtended = $("scan-extended").checked;
    $("scan-extended").checked = deepAudit.checked || previousExtended;
    $("scan-extended").disabled = deepAudit.checked;
  };
  function busy(on) {
    $("scan-region").disabled = on;
    $("scan-runner").disabled = on;
    $("scan-gpc").disabled = on;
    deepAudit.disabled = on;
    $("scan-pages").disabled = on;
    $("scan-extended").disabled = on || deepAudit.checked;
    $("scan-ai").disabled = on;
    $("scan-share").disabled = on;
    $("scan-url").readOnly = on;
    $("scan-approved").disabled = on;
    $("scan-start").disabled = on;
    $("scan-cancel").hidden = !on;
    $("scan-form").setAttribute("aria-busy", String(on));
  }
  $("scan-url").addEventListener("input", () => {
    $("scan-approved").checked = false;
    $("scan-share").checked = false;
    $("scan-url").removeAttribute("aria-invalid");
  });
  $("scan-cancel").addEventListener("click", () => controller?.abort());
  $("scan-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if ($("scan-start").disabled) return;
    const url = target($("scan-url").value);
    $("scan-url").setAttribute("aria-invalid", String(!url));
    if (!url) return status("Enter a public HTTPS address, such as https://www.example.com/.");
    if (!$("scan-approved").checked) return status("Confirm that you operate this site or have written approval to scan it.");
    const region = $("scan-region").value;
    const runner = $("scan-runner").value || undefined;
    const gpc = $("scan-gpc").checked;
    controller?.abort();
    if (uuid.test(location.pathname.split("/").pop())) history.replaceState(null,"","/checker/");
    const share = $("scan-share").checked;
    const deep = deepAudit.checked;
    const pages = $("scan-pages").checked;
    const extended = deep || $("scan-extended").checked;
    const wantAi = $("scan-ai").checked;
    controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => controller?.abort(new DOMException("The scan timed out. Try again.", "TimeoutError")), deep || pages ? 240000 : 180000);
    let submitted = false;
    busy(true);
    scan = null;
    $("scan-results").hidden = true;
    $("scan-link").hidden = true;
    $("scan-results").replaceChildren();
    try {
      status("Connecting to the scanner…");
      const cfg = await loadConfig(signal);
      signal.throwIfAborted();
      if (runner && !cfg.runners?.includes(runner)) throw Error("This network runner is unavailable.");
      const token = cfg.siteKey ? await challenge(signal) : "";
      status("Scanning " + new URL(url).host + (deep ? " with extra journeys and repeats…" : " in the cloud. This usually takes under a minute…"));
      progress.querySelector(".progress-bottom span").textContent = deep ? "Allow up to four minutes" : extended ? "Allow up to three minutes" : "Usually under a minute";
      $("progress-detail").textContent = deep ? "Testing choices on desktop and phone, checking return visits and repeating selected journeys in fresh browsers." : "Testing desktop and phone visits, from first load through rejection, acceptance, withdrawal and analytics only.";
      startProgress(url);
      submitted = true;
      const res = await fetch(api + "/api/check", {
        method: "POST",
        credentials: "omit",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, approved: true, token, region, runner, gpc, journey: true, ...(pages ? {pages:true} : {}), ...(deep ? {deep:true} : {}), ...(extended ? {extended:true} : {}), ...(share ? {share:true} : {}), ...(wantAi && cfg.ai ? { ai: true } : {}) }),
        signal,
      });
      const data = await res.json().catch(() => null);
      signal.throwIfAborted();
      if (!res.ok || data?.network?.runner !== runner || !valid(data, url, { ...profiles[region], gpc })) {
        if (res.ok) throw Error("The scanner returned an incomplete report. Retry or use local evidence below.");
        const code = typeof data?.error === "string" ? data.error.slice(0, 200) : "";
        throw Error(ERRORS[code] || (code ? "The scan failed: " + code : "The scan failed (HTTP " + res.status + ")."));
      }
      const ai = aiView(wantAi, cfg, data);
      stopProgress();
      showReport(data, ai, share ? data.share ?? null : undefined);
      $("scan-share").checked = false;
      const done = data.results.filter((r) => r.observed).length;
      status("Scan finished: " + done + " of " + data.results.length + " scenarios observed." +
        (ai && ai.status !== "assisted" ? " AI guidance was unavailable, so only the standard checks ran." : ""));
    } catch (err) {
      if (signal.aborted) err = signal.reason;
      status(
        err.name === "AbortError"
          ? submitted ? "Stopped waiting. The server may still finish this scan." : "Scan cancelled."
          : err instanceof TypeError
            ? "The scanner could not be reached. Check your connection or use the local scanner below."
            : err.message || "The scan failed.",
      );
    } finally {
      stopProgress();
      if (!scan) {
        $("scan-status").scrollIntoView({block:"center"});
        $("scan-status").tabIndex = -1;
        $("scan-status").focus({preventScroll:true});
      }
      clearTimeout(timer);
      controller = null;
      busy(false);
    }
  });
  async function demo() {
    const root = $("scan-results");
    document.querySelector(".cs-hero").hidden = true;
    document.querySelector(".cs-tools").hidden = true;
    root.hidden = false;
    root.textContent = "Opening the Fold Press example…";
    root.setAttribute("aria-busy", "true");
    try {
      const response = await fetch("./checker-demo.json", {
        credentials:"omit", mode:"same-origin", redirect:"error", signal:AbortSignal.timeout(12000),
      });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (!valid(data, "https://foldpress.example", profiles.default) || data.results.length !== 10) throw Error();
      const ai = aiView(true, { ai:data.ai }, data);
      showReport(data, ai, undefined, false, true);
    } catch {
      root.replaceChildren(el("p", { role:"alert" }, "The example couldn’t load. ", el("a", {href:"/checker/"}, "Open the Inspector")));
    } finally {
      root.removeAttribute("aria-busy");
    }
  }
  if (reportId === "demo") demo();
  else if (uuid.test(reportId)) restoreReport(reportId);
})();
