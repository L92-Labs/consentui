// ConsentUI consent checker. Everything runs in this tab: evidence is parsed,
// reduced to catalog names and consent states, and the raw input is dropped.
// Only the bundled directory (detectors.json, same origin) is ever fetched.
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
    if (host.endsWith("googletagmanager.com") && path === "/gtag/js") {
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
        const v = hit.gcs?.[sig] ?? (hit.gcd ? hit.gcd[sig][1] !== "not set" ? hit.gcd[sig][1] : hit.gcd[sig][0] : undefined);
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
      if (r.gcm.order === "missing" || (!hasDefault && r.kind.includes("source")))
        add("review", "Google tags appear, but no consent default command was found.");
      else if (r.gcm.order === "after")
        add("review", "The consent default appears after a Google tag or config command. Set the default first.");
      else if (r.gcm.order === "before") add("pass", "The consent default comes before Google tags in this source.");
      if (hasDefault) {
        const missing = ["ad_user_data", "ad_personalization"].filter((k) => !(k in d));
        if (missing.length) add("review", "Consent Mode v2 needs " + missing.join(" and ") + " in the default.");
        else add("pass", "The default sets all four Consent Mode v2 signals.");
        const granted = SIGNALS.filter((k) => d[k] === "granted");
        if (granted.length)
          add("review", "The default grants " + granted.join(", ") + " before any choice. Opt-in regions usually need denied.");
        if (r.gcm.region) add("info", "Regional defaults found. Test each region separately.");
        if (!Object.keys(r.gcm.update).length && r.kind.includes("source"))
          add("info", "No consent update command found in this source. It may run from the notice script.");
      }
      if (r.gcm.malformed.length)
        add("review", "Values that are not 'granted' or 'denied' (or are set dynamically): " + [...new Set(r.gcm.malformed)].join(", ") + ".");
      const noState = r.hits.filter((h) => !h.gcs && !h.gcd && /collect/.test(h.endpoint));
      if (noState.length) add("review", noState.length + " Google collection request(s) carry no consent state (gcs or gcd).");
      const first = r.hits.find((h) => h.gcs);
      if (first?.gcs.analytics_storage === "granted" || first?.gcs.ad_storage === "granted")
        add("review", "The first Google request already reports granted storage. If no choice was made yet, check the default.");
      if (r.hits.some((h) => h.gcd && SIGNALS.slice(2).some((k) => h.gcd[k][0] === "not set" && h.gcd[k][1] === "not set")))
        add("review", "Google requests report ad_user_data or ad_personalization as not set.");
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
