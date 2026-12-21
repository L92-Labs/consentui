import { identifierKind, requestKind } from "./check-forensics.mjs";
import { fromKey, requestVendor, scanVendors } from "../public/signals.js";

// _pk_ names are shared across products. Only a network match can
// independently support a Matomo Cloud suggestion.
export function storageLabel(name) {
  const label = fromKey(name)?.name;
  return label === "Matomo Cloud" ? "Matomo or Piwik PRO" : label;
}

const limit = 200;
const google = ["Google Analytics", "Google Ads"];

// Project keys immediately. Never search inside string values, including URLs.
export function fieldKinds(params, body, indicators, identifiers) {
  const kinds = new Set();
  function key(name) {
    if (indicators) {
      if (/^(?:em|user_data|sha256_email_address|sha256_phone_number)$/i.test(name))
        indicators.add("enhanced-conversion-fields");
      if (/^(?:gclid|dclid|gbraid|wbraid|gclaw|gcldc|npa)$/i.test(name))
        indicators.add("advertising-fields");
    }
    name = name.replace(/^(?:ep|up)\./i, "");
    if (identifiers) {
      const kind = identifierKind(name);
      if (kind) identifiers.add(kind);
    }
    if (/^user[_-]?id$/i.test(name)) kinds.add("user_id");
    if (/^uid$/i.test(name)) kinds.add("uid");
    if (/^e[-_]?mail$/i.test(name)) kinds.add("email");
    if (/^(?:cd\d+|dimension\d+|custom[_-]?dimension(?:s|[_-]?\d+)?)$/i.test(name))
      kinds.add("custom_dimension");
  }
  for (const name of params.keys()) key(name);
  if (typeof body === "string" && body.length <= 65536) {
    if (/^\s*[\[{]/.test(body)) {
      try {
        const pending = [JSON.parse(body)];
        while (pending.length) {
          const obj = pending.pop();
          if (obj && typeof obj === "object")
            for (const name of Object.keys(obj)) {
              key(name);
              if (typeof obj[name] === "object") pending.push(obj[name]);
            }
        }
      } catch { /* malformed JSON is not form data */ }
    } else if (body.includes("=") && !body.includes("\0")) {
      for (const name of new URLSearchParams(body).keys()) key(name);
    }
  }
  return [...kinds];
}

// This function also runs serialized in the main document. Only look up a
// nonstandard global when a Google loader explicitly identifies the queue.
export function readGoogleQueues() {
  const queues = new Set(), queueIndicators = new Set();
  const { own } = {
    own(obj, key) { return obj == null ? undefined : Object.getOwnPropertyDescriptor(obj, key)?.value; },
  };
  let standard;
  try { standard = window.dataLayer; } catch { /* inaccessible page global */ }
  if (Array.isArray(standard)) queues.add(standard);
  for (const script of document.querySelectorAll("script[src]")) {
    if (queues.size >= 8) break;
    try {
      const url = new URL(script.src);
      if (url.origin !== "https://www.googletagmanager.com" || url.username || url.password) continue;
      const id = url.searchParams.get("id") || "";
      if (!(url.pathname === "/gtm.js" && /^GTM-[A-Z0-9]{1,32}$/.test(id)) &&
          !(url.pathname === "/gtag/js" && /^(?:(?:G|GT)-[A-Z0-9]{1,32}|AW-\d{1,20})$/.test(id))) continue;
      const key = url.searchParams.get("l");
      if (!key || !/^[A-Za-z_$][\w$]{0,63}$/.test(key)) continue;
      const queue = own(window, key);
      if (Array.isArray(queue)) queues.add(queue);
    } catch { /* unreadable loader or global */ }
  }
  const google = {}, sequence = [];
  let regionalDefaults = false, truncated = false, active = 0, customQueue = false;
  for (const queue of queues) {
    const before = sequence.length;
    try {
      const length = own(queue, "length");
      if (!Number.isSafeInteger(length)) continue;
      if (length > 250) truncated = true;
      for (let i = Math.max(0, length - 250); i < length; i++) {
        const cmd = own(queue, i), kind = own(cmd, 0), phase = own(cmd, 1), args = own(cmd, 2);
        if (kind === "config" || kind === "event") sequence.push(kind);
        if (kind === "set") {
          for (const flag of ["ads_data_redaction", "url_passthrough"]) {
            if ((phase === flag && args === true) || own(phase, flag) === true)
              queueIndicators.add(flag.replaceAll("_", "-"));
          }
        }
        if (kind !== "consent" || !["default", "update"].includes(phase)) continue;
        sequence.push(phase);
        if (phase === "default") {
          if (args && Object.hasOwn(args, "region")) regionalDefaults = true;
          const wait = own(args, "wait_for_update");
          if (Number.isSafeInteger(wait) && wait > 0) queueIndicators.add("wait-for-update");
        }
        for (const key of ["analytics_storage", "ad_storage", "ad_user_data", "ad_personalization"]) {
          const state = own(args, key);
          if (state === "denied" || state === "granted") (google[phase] ??= {})[key] = state;
        }
      }
    } catch { truncated = true; }
    if (sequence.length > before) {
      active++;
      if (queue !== standard) customQueue = true;
    }
  }
  if (regionalDefaults) delete google.default;
  // Snapshots cannot establish ordering or precedence between queues.
  const ambiguous = active > 1;
  return { google: ambiguous ? {} : google, sequence: ambiguous ? [] : sequence,
    regionalDefaults, truncated: truncated || ambiguous, customQueue, queueIndicators: [...queueIndicators] };
}

// Serialized into each main document. All returned data is untrusted.
export function installObserver() {
  if (window !== top) return;
  let jar = false, start = 0, commands = [];
  const reads = new Set(), writes = new Map(), configs = new Set(), events = [];
  const incompleteStores = new Set();
  let duplicateConfig = false;
  const consentClock = [];
  // This marker lives only in this document and is consumed by one checkpoint.
  // Keep an explicit subset of keys, never a reference to the queue payload.
  let actionUpdate;
  Object.defineProperty(window, "__consentAction", {
    value() { actionUpdate = {}; },
  });
  // Method syntax keeps the Worker bundler's function-name helper outside
  // this serialized browser callback. There is no module scope on the page.
  const helpers = {
    config(item) {
      if (item?.[0] !== "config") return;
      const id = item[1];
      if (typeof id !== "string" || !/^(?:(?:G|GT)-[A-Z0-9]{1,32}|AW-\d{1,20}|UA-\d{1,20}-\d{1,10})$/.test(id)) return;
      if (configs.has(id)) duplicateConfig = true;
      else if (configs.size < 200) configs.add(id);
    },
    observe(name, store, action) {
      if (typeof name !== "string" || !name) return;
      if (name.length > 256) {
        incompleteStores.add(store);
        return;
      }
      const item = { name, store, action, ms: performance.now() };
      const script = document.currentScript;
      if (script && typeof script.src === "string") {
        const url = script.src ? new URL(script.src) : null;
        if (!url || url.origin === location.origin) item.firstParty = true;
        else if (url.protocol === "https:" && !url.port) item.host = url.hostname;
      }
      if (events.length < 200) events.push(item);
      else incompleteStores.add(store);
      if (store !== "cookie" || action !== "setter-attempt" || (writes.size >= 200 && !writes.has(name))) return;
      const prior = writes.get(name);
      if (prior && (prior.firstParty !== item.firstParty || prior.host !== item.host))
        writes.set(name, { name });
      else writes.set(name, item);
    },
    remember(set, name) {
      if (typeof name === "string" && name.length <= 256 && set.size < 200)
        set.add(name);
    },
  };
  const cookie = Object.getOwnPropertyDescriptor(Document.prototype, "cookie");
  if (cookie?.configurable && cookie.get && cookie.set) {
    Object.defineProperty(Document.prototype, "cookie", {
      ...cookie,
      get() {
        const value = cookie.get.call(this);
        jar = true;
        return value;
      },
      set(value) {
        cookie.set.call(this, value);
        if (this !== document || typeof value !== "string" || !value.includes("=")) return;
        try {
          helpers.observe(value.slice(0, value.indexOf("=")).trim(), "cookie", "setter-attempt");
        } catch { /* source inspection must not interfere with the page */ }
      },
    });
  }
  if (window.CookieStore) {
    for (const method of ["get", "getAll", "set", "delete"]) {
      const original = CookieStore.prototype[method];
      if (!original) continue;
      CookieStore.prototype[method] = function (...args) {
        const result = original.apply(this, args);
        try {
          const name = typeof args[0] === "string" ? args[0] :
            args[0] && Object.getOwnPropertyDescriptor(args[0], "name")?.value;
          const action = method === "set" ? "setter-attempt" : method === "delete" ? "delete-attempt" : "read";
          if (action === "read") {
            if (name == null) jar = true;
            else helpers.remember(reads, name);
          }
          helpers.observe(name, "cookie", action);
        } catch { /* unreadable options */ }
        return result;
      };
    }
  }

  // Never fetch values, enumerate records or open a database. An open()
  // call alone is not a write. Database existence comes from snapshots.
  for (const [proto, methods] of [
    [window.Storage?.prototype, { getItem: "read", setItem: "setter-attempt", removeItem: "delete-attempt" }],
    [window.IDBFactory?.prototype, { deleteDatabase: "delete-attempt" }],
  ]) {
    for (const [method, action] of Object.entries(methods)) {
      const original = proto?.[method];
      if (typeof original !== "function") continue;
      proto[method] = function (...args) {
        const result = original.apply(this, args);
        try {
          const store = method === "deleteDatabase" ? "indexedDB" :
            this === window.localStorage ? "localStorage" :
            this === window.sessionStorage ? "sessionStorage" : null;
          if (store) helpers.observe(args[0], store, action);
        } catch { /* storage may be restricted */ }
        return result;
      };
    }
  }

  // Observe pushes without creating a queue on pages that do not use Google.
  let queue;
  const wrapped = new WeakSet();
  Object.defineProperty(window, "dataLayer", {
    configurable: true,
    get() { return queue; },
    set(value) {
      const initial = !Array.isArray(queue);
      queue = value;
      if (!Array.isArray(value) || wrapped.has(value) || !Object.isExtensible(value)) return;
      const push = value.push;
      if (push !== Array.prototype.push || Object.hasOwn(value, "push")) return;
      wrapped.add(value);
      try {
        if (initial) for (const item of value.slice(0, 200)) helpers.config(item);
      } catch { /* ignore unreadable queue entries */ }
      Object.defineProperty(value, "push", {
        configurable: true, writable: true,
        value(...items) {
          const ms = performance.now();
          const length = push.apply(this, items);
          if (this !== queue) return length;
          for (const item of items) {
            if (commands.length >= 200) break;
            try {
              helpers.config(item);
              if (item?.[0] === "consent" && ["default", "update"].includes(item[1])) {
                const command = { kind: item[1], ms };
                commands.push(command);
                if (consentClock.length < 200) consentClock.push(command);
                if (actionUpdate && command.kind === "update" && item[2]) {
                  for (const key of ["analytics_storage", "ad_storage", "ad_user_data", "ad_personalization"]) {
                    const state = Object.getOwnPropertyDescriptor(item[2], key)?.value;
                    if (state === "denied" || state === "granted") actionUpdate[key] = state;
                  }
                }
              }
            } catch { /* the observer must not interrupt a push */ }
          }
          return length;
        },
      });
    },
  });

  Object.defineProperty(window, "__consentObservation", {
    value() {
      const resources = [], starts = [];
      for (const entry of performance.getEntriesByType("resource")) {
        if (entry.startTime < start || resources.length >= 200) continue;
        try {
          // No query, path, fragment or credentials cross this boundary.
          const url = new URL(entry.name);
          if (url.protocol !== "https:" || url.port || entry.initiatorType === "link") continue;
          if (starts.length < 200)
            starts.push({ host: url.hostname, script: entry.initiatorType === "script", ms: entry.startTime });
          if (entry.initiatorType === "script") continue;
          const host = url.hostname;
          if (/(^|\.)(google-analytics\.com|analytics\.google\.com|doubleclick\.net|googleadservices\.com|googlesyndication\.com|googletraveladservices\.com)$/.test(host))
            resources.push({ host, ms: entry.startTime });
        } catch { /* non-URL resource */ }
      }
      start = performance.now();
      const sample = { commands, actionUpdate, consentClock: consentClock.slice(), resources, starts, jar, reads: [...reads], writes: [...writes.values()],
        events: events.splice(0), incompleteStores: [...incompleteStores], duplicateConfig };
      incompleteStores.clear();
      duplicateConfig = false;
      commands = [];
      actionUpdate = undefined;
      reads.clear();
      writes.clear();
      jar = false;
      return sample;
    },
  });
}

const list = (value) => Array.isArray(value) ? value.slice(0, limit) : [];
function timeline(sample, attempts) {
  const valid = (item) => Number.isFinite(item?.ms) && item.ms >= 0 && item.ms <= 3600000;
  const result = list(sample.commands)
    .filter((c) => valid(c) && ["default", "update"].includes(c.kind))
    .map(({ kind, ms }) => ({ kind, ms }));
  const times = new Set(result.map(c => Math.round(c.ms)));
  for (const entry of list(sample.resources)) {
    if (!valid(entry) || times.has(Math.round(entry.ms)) || typeof entry.host !== "string") continue;
    const vendor = requestVendor({ hostname: entry.host, pathname: "/" });
    if (google.includes(vendor) && attempts.has(vendor))
      result.push({ kind: "request", ms: entry.ms, vendor });
  }
  return result.sort((a, b) => a.ms - b.ms).slice(0, limit)
    .map(c => ({ ...c, ms: Math.round(c.ms) }));
}

const catalog = new Set(scanVendors.map(v => v.name));

// Restrict field-name hints to measurement attempts, never landing-page
// parameters or unrelated forms. No inference about delivery or payloads.
function measurement(vendor, params, { path, firstParty, kind }, indicators) {
  if (!["fetch", "xhr", "ping", "image", "other"].includes(kind)) return false;
  if (firstParty && /\/(?:g|mp)\/collect\/?$/.test(path) &&
      /^G-[A-Z0-9]{1,32}$/.test(params.get("tid") || "")) {
    indicators.add("first-party-relay");
    return true;
  }
  return google.includes(vendor) && (
    /^\/(?:[gj]\/|mp\/)?collect\/?$/.test(path) ||
    /^\/pagead\/(?:1p-)?(?:viewthrough)?conversion(?:\/|$)/.test(path)
  );
}

const validMs = ms => Number.isFinite(ms) && ms >= 0 && ms <= 3600000;
const webStores = { localStorage: "local", sessionStorage: "session", indexedDB: "idb" };
const stores = ["cookie", ...Object.keys(webStores)];

// Route interception uses a different clock from dataLayer pushes. Compare
// only resource starts observed in the same document. A host shared across
// consent windows cannot tell us which URL belongs to which window.
function projectRequests(details, sample, data, timing, truncated) {
  if (!timing) return [];
  const commands = list(sample.consentClock ?? sample.commands);
  const sequence = Array.isArray(data.sequence) ? data.sequence.slice(0, 250)
    .filter(k => k === "default" || k === "update") : null;
  const reliable = !truncated && !data.truncated && !data.customQueue && !data.regionalDefaults &&
    commands.length > 0 && commands.length < limit && sample.starts?.length < limit &&
    (!sequence || sequence.length === commands.length) &&
    commands.every((c, i) => validMs(c?.ms) && ["default", "update"].includes(c.kind) &&
      (!sequence || sequence[i] === c.kind) && (!i || commands[i - 1].ms <= c.ms));
  const starts = reliable ? list(sample.starts) : [];
  const order = ms => {
    if (!validMs(ms) || commands.some(c => Math.round(c.ms) === Math.round(ms))) return "unknown";
    const last = commands.findLast(c => c.ms < ms);
    if (last) return last.kind === "update" ? "after-update" : "after-default";
    return commands[0].kind === "default" ? "before-default" : "unknown";
  };
  return details.filter(d => d.ms <= timing.elapsedMs).map(({ host, script, ...row }) => {
    const matches = item => typeof host === "string" && item?.host === host && item.script === script;
    const observed = starts.filter(matches);
    const orders = new Set(observed.map(s => order(s.ms)));
    const consentOrder = orders.size === 1 && observed.length === details.filter(matches).length
      ? [...orders][0] : "unknown";
    return { ...row, consentOrder };
  });
}

// A post-action update may cover only some purposes. The whole queue's
// latest state is a consistency check, never a source of the missing keys.
function projectActionUpdate(sample, data, timing) {
  if (!validMs(timing?.actionStartMs) || !sample.actionUpdate || data.truncated ||
      data.customQueue || data.regionalDefaults || !Array.isArray(data.sequence) ||
      !Array.isArray(sample.consentClock) || sample.consentClock.length >= limit ||
      !list(sample.commands).some(command => command?.kind === "update")) return;
  const sequence = data.sequence.slice(0, 250).filter(k => k === "default" || k === "update");
  if (sequence.length !== sample.consentClock.length ||
      !sequence.every((kind, i) => sample.consentClock[i]?.kind === kind)) return;
  const update = {};
  for (const key of ["analytics_storage", "ad_storage", "ad_user_data", "ad_personalization"]) {
    const value = sample.actionUpdate[key];
    if (value !== "granted" && value !== "denied") continue;
    if (data.google?.update?.[key] !== value) return;
    update[key] = value;
  }
  if (Object.keys(update).length) return update;
}

function projectTiming(timing, requests) {
  if (!validMs(timing?.elapsedMs)) return;
  const { elapsedMs, actionStartMs, actionEndMs } = timing;
  const result = {
    elapsedMs: Math.round(elapsedMs),
    requests: requests.filter(r => r.ms <= elapsedMs).map(({ vendor, ms }) => ({ vendor, ms: Math.round(ms) })),
  };
  if (validMs(actionStartMs) && validMs(actionEndMs) && actionStartMs <= actionEndMs && actionEndMs <= elapsedMs) {
    result.actionStartMs = Math.round(actionStartMs);
    result.actionEndMs = Math.round(actionEndMs);
  }
  return result;
}

// Cookie identity stays private to a single browser context. Compare expiry
// metadata and explicit rewrites without saving cookie contents or digests.
export function observations() {
  let previous = new Map(), previousIncomplete = new Set();
  const snapshots = new Map(), requests = [], details = [];
  let truncated = false;
  const fields = new Map(), indicators = new Set(), scripts = new Map();
  return {
    request(vendor = "Unknown", params, body, context = {}) {
      const { kind, host, path, ms } = context;
      if (!catalog.has(vendor)) vendor = "Unknown";
      if (vendor !== "Unknown" && ["fetch", "xhr", "ping", "image", "other"].includes(kind) &&
          validMs(ms) && requests.length < limit) requests.push({ vendor, ms });
      if (kind === "script") {
        if (vendor === "Google Tag Manager" && path === "/gtm.js" &&
            /^GTM-[A-Z0-9]{1,32}$/.test(params.get("id") || "")) indicators.add("gtm");
        // A host can serve multiple products. Ambiguous sources stay unnamed.
        if (typeof host === "string" && (scripts.has(host) || scripts.size < limit)) {
          const label = catalog.has(vendor) ? vendor : undefined;
          scripts.set(host, !scripts.has(host) || scripts.get(host) === label ? label : undefined);
        }
      }
      const hints = measurement(vendor, params, context, indicators) ? indicators : undefined;
      const identifiers = new Set();
      for (const kind of fieldKinds(params, body, hints, identifiers)) {
        identifiers.add(kind);
        if (fields.size < limit) fields.set(vendor + ":" + kind, { vendor, kind });
      }
      if (kind === "document" || (vendor === "Unknown" && !hints && !identifiers.size)) return;
      if (details.length >= 80 || !validMs(ms)) truncated = true;
      else details.push({
        host, script: kind === "script", vendor, ms: Math.round(ms),
        kind: requestKind(vendor, context, !!hints), identifiers: [...identifiers],
      });
    },
    checkpoint(cookies, sample = {}, attempts = new Set(), timing, data = {}) {
      sample ??= {};
      const current = new Map(), storage = new Map(), lifecycle = new Map();
      const browserSample = !!timing || Object.values(webStores).some(key => Object.hasOwn(data, key));
      const incomplete = new Set(list(sample.incompleteStores).filter(store => stores.includes(store)));
      if (sample.events?.length > limit) for (const store of stores) incomplete.add(store);
      if (sample.writes?.length > limit || sample.reads?.length > limit) incomplete.add("cookie");
      // Observations are vendor-level, but compare private identities first.
      // A new key and a removed key for one vendor must not look retained.
      const record = (store, vendor, action, event) => {
        if (!vendor) return;
        const row = { store, vendor, action };
        if (validMs(event?.ms)) {
          row.ms = Math.round(event.ms);
          const writer = event.firstParty === true ? "First party" : scripts.get(event.host);
          if (writer) {
            row.writer = writer;
            row.writerKind = writer === "First party" ? "first-party" :
              writer === "Google Tag Manager" ? "tag-manager" : "vendor";
          }
        }
        const key = JSON.stringify(row);
        if (!lifecycle.has(key) && lifecycle.size >= limit) incomplete.add(store);
        else lifecycle.set(key, row);
      };
      const add = (vendor, action, write) => {
        if (!vendor) return;
        const key = vendor + ":" + action;
        if (!storage.has(key) && storage.size >= limit) {
          incomplete.add("cookie");
          return;
        }
        const entry = { vendor, action };
        const writer = write?.firstParty === true ? "First party" : scripts.get(write?.host);
        if (writer && Number.isFinite(write.ms) && write.ms >= 0 && write.ms <= 3600000) {
          entry.writer = writer;
          entry.ms = Math.round(write.ms);
        }
        // Multiple cookie names may collapse to one row. Avoid attributing
        // the group to a source that wrote only some of them.
        const prior = storage.get(key);
        if (prior && prior.writer !== entry.writer) storage.set(key, { vendor, action });
        else if (!prior || prior.ms > entry.ms) storage.set(key, entry);
      };
      if (sample.jar === true) add("Unknown", "jar-read");
      for (const name of list(sample.reads))
        if (typeof name === "string") add(storageLabel(name), "read");
      const writes = new Map();
      for (const write of list(sample.writes)) {
        if (typeof write === "string") writes.set(write, undefined);
        else if (typeof write?.name === "string") writes.set(write.name, write);
      }
      // Correlate only a single attributable setter with a matching delta.
      // Reads, retention, competing writes and failed setters stay distinct.
      const setters = new Map();
      for (const event of list(sample.events)) {
        if (!stores.includes(event?.store) || typeof event.name !== "string" ||
            event.name.length > 256 || !["setter-attempt", "delete-attempt"].includes(event.action)) continue;
        const key = JSON.stringify([event.store, event.name]);
        setters.set(key, setters.has(key) || event.action !== "setter-attempt" ? null : event);
      }
      const source = (store, name) => {
        if (incomplete.has(store) || previousIncomplete.has(store)) return;
        const event = setters.get(JSON.stringify([store, name]));
        if (!validMs(event?.ms) || (timing && event.ms > timing.elapsedMs) ||
            (event.firstParty !== true && !scripts.get(event.host))) return;
        if (store === "cookie") {
          const write = writes.get(name);
          if (write?.ms !== event.ms || write.host !== event.host || write.firstParty !== event.firstParty ||
              data.responseOverflow || data.responseCookies?.has(name)) return;
        }
        return event;
      };
      // The cookie setter identifies a name, not its resolved domain or path.
      const seen = new Set();
      const jarAvailable = Array.isArray(cookies) && cookies.every(c => typeof c?.name === "string");
      if (!jarAvailable) {
        incomplete.add("cookie");
        cookies = [];
      }
      for (const { name } of cookies) {
        if (seen.has(name)) writes.delete(name);
        else seen.add(name);
      }
      for (const { name, path, domain, partitionKey, expires } of cookies) {
        const vendor = storageLabel(name);
        if (!vendor) continue;
        const id = JSON.stringify([name, path, domain, partitionKey]);
        current.set(id, { vendor, expires });
        if (!previous) continue;
        const before = previous.get(id);
        const extended = Number.isFinite(before?.expires) && before.expires > 0 &&
          Number.isFinite(expires) && expires > before.expires;
        record("cookie", vendor, !before ? "created" : extended ? "expiry-extended" : "retained",
          !before || extended ? source("cookie", name) : undefined);
        // Old callers sent only a writes list and expect the legacy summary.
        // Current samples separate setter attempts from observed extensions.
        const legacyRewrite = !timing && !Array.isArray(sample.events) && writes.has(name);
        const action = !before ? "created" : extended || legacyRewrite ? "renewed" : "retained";
        add(vendor, action, action === "retained" || data.responseOverflow || data.responseCookies?.has(name)
          ? undefined : writes.get(name));
      }
      for (const [id, { vendor }] of (jarAvailable && previous) || []) {
        if (current.has(id)) continue;
        add(vendor, "deleted");
        record("cookie", vendor, "deleted");
      }
      previous = jarAvailable ? current : null;

      for (const [store, field] of Object.entries(webStores)) {
        const names = data[field];
        // Enumeration can fail or be capped. Never infer a deletion from
        // such a sample, or infer when a change occurred across a gap.
        if (!Array.isArray(names) || names.length >= (field === "idb" ? 100 : 300) ||
            names.some(name => typeof name !== "string")) {
          incomplete.add(store);
          snapshots.set(store, null);
          continue;
        }
        const before = snapshots.get(store), now = new Map();
        for (const name of names) {
          const vendor = storageLabel(name);
          if (!vendor) continue;
          now.set(name, vendor);
          if (before !== null) {
            const retained = before?.has(name);
            record(store, vendor, retained ? "retained" : "created",
              retained || store === "indexedDB" ? undefined : source(store, name));
          }
        }
        for (const [name, vendor] of before || [])
          if (!now.has(name)) record(store, vendor, "deleted");
        snapshots.set(store, now);
      }
      for (const event of list(sample.events)) {
        if (typeof event?.name !== "string" || event.name.length > 256 ||
            !stores.includes(event.store) ||
            !["read", "setter-attempt", "delete-attempt"].includes(event.action) ||
            (event.store === "indexedDB" && event.action !== "delete-attempt")) continue;
        record(event.store, storageLabel(event.name), event.action, event);
      }
      if (!Array.isArray(sample.events)) {
        for (const item of list(sample.writes)) {
          const name = typeof item === "string" ? item : item?.name;
          if (typeof name === "string") record("cookie", storageLabel(name), "setter-attempt", item);
        }
        for (const name of list(sample.reads))
          if (typeof name === "string") record("cookie", storageLabel(name), "read");
      }
      if (data.customQueue === true) indicators.add("custom-queue");
      for (const flag of list(data.queueIndicators))
        if (["ads-data-redaction", "url-passthrough", "wait-for-update"].includes(flag)) indicators.add(flag);
      if (sample.duplicateConfig === true) indicators.add("duplicate-config");
      // A delta needs two complete checkpoints. Carry gaps for one interval,
      // without turning older cookie-only callers into browser observations.
      const incompleteStores = browserSample
        ? stores.filter(store => incomplete.has(store) || previousIncomplete.has(store))
        : [];
      previousIncomplete = browserSample ? incomplete : new Set();
      const clock = projectTiming(timing, requests);
      const actionUpdate = projectActionUpdate(sample, data, clock);
      requests.length = 0;
      const forensics = { requests: projectRequests(details, sample, data, clock, truncated), truncated };
      details.length = 0;
      truncated = false;
      const result = {
        ...(clock ? { timing: clock, forensics } : {}),
        ...(actionUpdate ? { actionUpdate } : {}),
        ...(incompleteStores.length ? { incompleteStores } : {}),
        ...(lifecycle.size ? { lifecycle: [...lifecycle.values()] } : {}),
        storage: [...storage.values()], fields: [...fields.values()],
        commands: timeline(sample, attempts), indicators: [...indicators],
      };
      fields.clear();
      indicators.clear();
      scripts.clear();
      return result;
    },
  };
}
