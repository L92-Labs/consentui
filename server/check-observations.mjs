import { fromKey, requestVendor } from "../public/signals.js";

// _pk_ names are shared across products. Only a network match can
// independently support a Matomo Cloud suggestion.
export function storageLabel(name) {
  const label = fromKey(name)?.name;
  return label === "Matomo Cloud" ? "Matomo or Piwik PRO" : label;
}

const limit = 200;
const google = ["Google Analytics", "Google Ads"];

// Project keys immediately. Never search inside string values, including URLs.
export function fieldKinds(params, body) {
  const kinds = new Set();
  function key(name) {
    name = name.replace(/^(?:ep|up)\./i, "");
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

// Serialized into each main document. All returned data is untrusted.
export function installObserver() {
  if (window !== top) return;
  let jar = false, start = 0, commands = [];
  const reads = new Set(), writes = new Set();
  // Method syntax keeps the Worker bundler's function-name helper outside
  // this serialized browser callback. There is no module scope on the page.
  const helpers = {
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
        if (typeof value === "string" && value.includes("="))
          helpers.remember(writes, value.slice(0, value.indexOf("=")).trim());
      },
    });
  }
  if (window.CookieStore) {
    for (const method of ["get", "getAll"]) {
      const original = CookieStore.prototype[method];
      if (!original) continue;
      CookieStore.prototype[method] = function (...args) {
        const result = original.apply(this, args);
        const name = typeof args[0] === "string" ? args[0] :
          args[0] && Object.getOwnPropertyDescriptor(args[0], "name")?.value;
        if (name == null) jar = true;
        else helpers.remember(reads, name);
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
      queue = value;
      if (!Array.isArray(value) || wrapped.has(value) || !Object.isExtensible(value)) return;
      const push = value.push;
      if (push !== Array.prototype.push || Object.hasOwn(value, "push")) return;
      wrapped.add(value);
      Object.defineProperty(value, "push", {
        configurable: true, writable: true,
        value(...items) {
          const ms = performance.now();
          const length = push.apply(this, items);
          if (this !== queue) return length;
          for (const item of items) {
            if (commands.length >= 200) break;
            try {
              if (item?.[0] === "consent" && ["default", "update"].includes(item[1]))
                commands.push({ kind: item[1], ms });
            } catch { /* the observer must not interrupt a push */ }
          }
          return length;
        },
      });
    },
  });

  Object.defineProperty(window, "__consentObservation", {
    value() {
      const resources = [];
      for (const entry of performance.getEntriesByType("resource")) {
        if (entry.startTime < start || resources.length >= 200) continue;
        try {
          // No query, path, fragment or credentials cross this boundary.
          const url = new URL(entry.name);
          if (url.protocol !== "https:" || ["script", "link"].includes(entry.initiatorType)) continue;
          const host = url.hostname;
          if (/(^|\.)(google-analytics\.com|analytics\.google\.com|doubleclick\.net|googleadservices\.com|googlesyndication\.com|googletraveladservices\.com)$/.test(host))
            resources.push({ host, ms: entry.startTime });
        } catch { /* non-URL resource */ }
      }
      start = performance.now();
      const sample = { commands, resources, jar, reads: [...reads], writes: [...writes] };
      commands = [];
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

// Cookie identity stays private to a single browser context. Compare expiry
// metadata and explicit rewrites without saving cookie contents or digests.
export function observations() {
  let previous = new Map();
  const fields = new Map();
  return {
    request(vendor = "Unknown", params, body) {
      for (const kind of fieldKinds(params, body))
        if (fields.size < limit) fields.set(vendor + ":" + kind, { vendor, kind });
    },
    checkpoint(cookies, sample = {}, attempts = new Set()) {
      const current = new Map(), storage = new Map();
      const add = (vendor, action) => {
        if (vendor && storage.size < limit) storage.set(vendor + ":" + action, { vendor, action });
      };
      if (sample.jar === true) add("Unknown", "jar-read");
      for (const name of list(sample.reads))
        if (typeof name === "string") add(storageLabel(name), "read");
      const writes = new Set(list(sample.writes));
      for (const { name, path, domain, partitionKey, expires } of cookies) {
        const vendor = storageLabel(name);
        if (!vendor) continue;
        const id = JSON.stringify([name, path, domain, partitionKey]);
        const before = previous.get(id);
        current.set(id, { vendor, expires });
        add(vendor, !before ? "created" :
          writes.has(name) || expires > before.expires ? "renewed" : "retained");
      }
      for (const [id, { vendor }] of previous)
        if (!current.has(id)) add(vendor, "deleted");
      previous = current;
      const result = { storage: [...storage.values()], fields: [...fields.values()], commands: timeline(sample, attempts) };
      fields.clear();
      return result;
    },
  };
}
