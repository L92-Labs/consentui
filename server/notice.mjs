const keys = ["ga4", "gtm", "posthog", "meta", "clarity", "plausible"];
export function notice(d, check, site, text) {
  const out = {};
  if (d.services?.length) {
    check(Array.isArray(d.services) && d.services.length <= keys.length);
    const seen = new Set();
    out.services = d.services.map((s) => {
      check(keys.includes(s?.id) && !seen.has(s.id));
      seen.add(s.id);
      check(["consent", "contract", "legitimate interest"].includes(s.basis));
      return {
        id: s.id,
        purpose: s.id === "meta" ? "marketing" : "analytics",
        basis: s.basis,
        ...(s.destination ? { destination: text(s.destination, 100) } : {}),
      };
    });
  }
  if (d.privacyEmail) {
    check(
      /^[a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(d.privacyEmail),
    );
    out.privacyEmail = text(d.privacyEmail, 200);
  }
  if (d.minimumAge) {
    check(
      Number.isInteger(d.minimumAge) &&
        d.minimumAge >= 13 &&
        d.minimumAge <= 21,
    );
    out.minimumAge = d.minimumAge;
  }
  for (const key of [
    "reportCountry",
    "experiment",
    "reportDevice",
    "reportFunnel",
  ])
    if (d[key] === true) out[key] = true;
  if (d.catalog) out.catalog = text(d.catalog, 24);
  if (d.copy) {
    check(Object.keys(d.copy).length <= 40);
    out.copy = Object.fromEntries(
      Object.entries(d.copy).map(([locale, v]) => {
        check(/^[a-z]{2,3}(-[A-Za-z]{2,8})?$/.test(locale) && v);
        return [
          locale,
          { title: text(v.title, 120), intro: text(v.intro, 500) },
        ];
      }),
    );
  }
  return out;
}
export function evidence(c, d, choice, check) {
  const out = {};
  if (c.experiment) {
    check(["panel", "bar"].includes(d.variant));
    out.variant = d.variant;
  }
  if (c.minimumAge) {
    out.ageConfirmed = d.ageConfirmed === true;
    check(out.ageConfirmed || !Object.values(choice).some(Boolean));
  }
  if (c.services) {
    out.permissions = {};
    out.transfers = {};
    for (const s of c.services) {
      const grant = d.permissions?.[s.id] === true;
      check(
        !grant || (choice[s.purpose] && (s.id !== "clarity" || choice.replay)),
      );
      if (s.destination) {
        out.transfers[s.id] = d.transfers?.[s.id] === true;
        check(out.transfers[s.id] === grant);
      }
      out.permissions[s.id] = grant;
    }
  }
  return out;
}
export function insights(recent) {
  const counts = (fn) =>
    recent.reduce((o, d) => {
      const k = fn(d);
      if (k) o[k] = (o[k] || 0) + 1;
      return o;
    }, {});
  return {
    total: recent.length,
    decisions: counts((d) =>
      Object.values(d.choice).some(Boolean) ? "granted" : "denied",
    ),
    outcomes: counts((d) => d.outcome || "Legacy"),
    languages: counts((d) => d.locale),
    devices: counts((d) => d.device),
    withdrawals: counts((d) =>
      d.withdrew ? new Date(d.created).toISOString().slice(0, 10) : null,
    ),
    markets: counts((d) => d.market),
    layouts: counts(
      (d) =>
        d.variant &&
        d.variant +
          " " +
          (Object.values(d.choice).some(Boolean) ? "granted" : "denied"),
    ),
    purposes: Object.fromEntries(
      ["analytics", "marketing", "preferences", "replay"].map((k) => [
        k,
        recent.filter((d) => d.choice[k]).length,
      ]),
    ),
  };
}
