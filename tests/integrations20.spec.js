import { test, expect } from "@playwright/test";
import { buildSync } from "esbuild";

const bundle = (format) =>
  buildSync({
    entryPoints: ["src/integrations.ts"],
    bundle: true,
    write: false,
    format,
    globalName: format === "iife" ? "ConsentIntegrations" : undefined,
    target: "es2022",
  }).outputFiles[0].text;
const sdk = await import(
  "data:text/javascript," + encodeURIComponent(bundle("esm"))
);
const {
  createIntegrations,
  allows,
  ga4,
  gtm,
  posthog,
  datadog,
  sentry,
  meta,
  clarity,
  segment,
  matomo,
  googleConsentDefaults,
  googleConsentState,
  matomoDefaults,
} = sdk;

const none = {
  analytics: false,
  replay: false,
  preferences: false,
  marketing: false,
};
const choose = (on) => ({ ...none, ...on });
const until = async (check) => {
  for (let i = 0; i < 200 && !check(); i++)
    await new Promise((r) => setTimeout(r));
  expect(check()).toBe(true);
};
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((a, b) => ((resolve = a), (reject = b)));
  return { promise, resolve, reject };
};

test("registration is purpose-aware, vendor-scoped and validated", async () => {
  const log = [];
  const sdk = createIntegrations({
    onState: (e) => log.push(e.id + ":" + e.state),
  });
  const spy = (id, extra = {}) => ({
    id,
    purposes: ["analytics"],
    ...extra,
    start: (ctx) => {
      log.push("start:" + id);
      return (reason) => log.push("stop:" + id + ":" + reason);
    },
  });
  sdk.register(spy("a"));
  sdk.register(spy("both", { purposes: ["analytics", "replay"] }));
  sdk.register(spy("any", { purposes: ["replay", "marketing"], match: "any" }));
  sdk.register(spy("never", { purposes: [] }));
  sdk.register(spy("vend", { vendor: "acme" }));
  await sdk.settled();
  expect(log).toEqual([]);
  expect(sdk.states()).toEqual({
    a: "idle",
    both: "idle",
    any: "idle",
    never: "idle",
    vend: "idle",
  });

  await sdk.apply(choose({ analytics: true }), { acme: false });
  expect(sdk.states()).toEqual({
    a: "active",
    both: "idle",
    any: "idle",
    never: "idle",
    vend: "idle",
  });
  await sdk.apply(choose({ analytics: true, replay: true }));
  expect(sdk.states()).toEqual({
    a: "active",
    both: "active",
    any: "active",
    never: "idle",
    vend: "active",
  });
  expect(log.filter((l) => l.startsWith("start:"))).toEqual([
    "start:a",
    "start:both",
    "start:any",
    "start:vend",
  ]);
  log.length = 0;
  await sdk.apply(choose({ analytics: true }), { a: false });
  for (const id of ["a", "both", "any"])
    expect(log.filter((l) => l.split(":").includes(id))).toEqual([
      id + ":stopping",
      "stop:" + id + ":revoked",
      id + ":idle",
    ]);
  expect(log).toHaveLength(9);
  expect(sdk.state("vend")).toBe("active");

  expect(
    allows({ id: "x", purposes: ["marketing"] }, choose({ marketing: true }), {
      x: false,
    }),
  ).toBe(false);
  expect(() => sdk.register(spy("a"))).toThrow(/already registered/);
  expect(() => sdk.register(spy("bad id"))).toThrow(/ids/);
  expect(() => sdk.register({ id: "nostart", purposes: [] })).toThrow(/start/);

  const unregister = sdk.register(spy("late"));
  await sdk.settled();
  expect(sdk.state("late")).toBe("active");
  await unregister();
  expect(sdk.state("late")).toBeUndefined();
  expect(log).toContain("stop:late:unregistered");
  log.length = 0;
  await sdk.destroy();
  expect(log).toEqual(["vend:stopping", "stop:vend:destroyed", "vend:idle"]);
  expect(() => sdk.register(spy("z"))).toThrow(/destroyed/);
  await sdk.apply(choose({ analytics: true }));
  expect(sdk.states()).toEqual({});
});

test("revocation aborts pending starts and serializes async transitions", async () => {
  const sdk = createIntegrations();
  const gates = [];
  const signals = [];
  const stops = [];
  sdk.register({
    id: "slow",
    purposes: ["analytics"],
    start: async ({ signal }) => {
      signals.push(signal);
      const gate = deferred();
      gates.push(gate);
      await gate.promise;
      return (reason) => stops.push(reason);
    },
  });
  void sdk.apply(choose({ analytics: true }));
  await until(() => gates.length === 1);
  expect(sdk.state("slow")).toBe("starting");
  void sdk.apply(none);
  // aborted synchronously, before the load resolves
  expect(signals[0].aborted).toBe(true);
  void sdk.apply(choose({ analytics: true }));
  gates[0].resolve();
  await until(() => gates.length === 2);
  expect(stops).toEqual(["revoked"]);
  expect(gates).toHaveLength(2);
  expect(sdk.state("slow")).toBe("starting");
  gates[1].resolve();
  await sdk.settled();
  expect(sdk.state("slow")).toBe("active");
  expect(signals[1].aborted).toBe(false);

  // a start that rejects after revocation is a quiet idle, not a failure
  const errors = [];
  const other = createIntegrations({ onError: (e, id) => errors.push(id) });
  const gate = deferred();
  let begun = false;
  other.register({
    id: "reject",
    purposes: ["marketing"],
    start: () => ((begun = true), gate.promise),
  });
  void other.apply(choose({ marketing: true }));
  await until(() => begun);
  void other.apply(none);
  gate.reject(new Error("aborted"));
  await other.settled();
  expect(other.state("reject")).toBe("idle");
  expect(errors).toEqual([]);
});

test("failures are reported, retried on the next opt-in and isolated", async () => {
  const errors = [];
  const events = [];
  const sdk = createIntegrations({
    onError: (error, id) => errors.push(id + ":" + error.message),
  });
  const off = sdk.subscribe((e) => events.push(e));
  let attempts = 0;
  const updates = [];
  sdk.register({
    id: "flaky",
    purposes: ["analytics"],
    start: () => {
      if (++attempts === 1) throw new Error("boom");
    },
  });
  sdk.register({
    id: "updating",
    purposes: ["analytics"],
    start: () => undefined,
    update: ({ choice }) => {
      updates.push(choice.replay);
      if (choice.replay) throw new Error("update");
    },
  });
  sdk.subscribe(() => {
    throw new Error("listener");
  });
  await sdk.apply(choose({ analytics: true }));
  expect(sdk.states()).toEqual({ flaky: "failed", updating: "active" });
  expect(events.find((e) => e.state === "failed").error.message).toBe("boom");
  await sdk.apply(choose({ analytics: true, replay: true }));
  expect(sdk.states()).toEqual({ flaky: "active", updating: "failed" });
  await sdk.apply(choose({ analytics: true }));
  expect(sdk.states()).toEqual({ flaky: "active", updating: "active" });
  expect(updates).toEqual([true]);
  expect(errors).toContain("flaky:boom");
  expect(errors).toContain("updating:update");
  expect(errors.some((e) => e.endsWith(":listener"))).toBe(true);
  off();
  const count = events.length;
  await sdk.apply(none);
  expect(events.length).toBe(count);
  expect(sdk.states()).toEqual({ flaky: "idle", updating: "idle" });

  const bad = createIntegrations({ onError: (e) => errors.push(e.message) });
  bad.register({
    id: "td",
    purposes: ["analytics"],
    start: () => () => {
      throw new Error("teardown");
    },
  });
  await bad.apply(choose({ analytics: true }));
  await bad.apply(none);
  expect(bad.state("td")).toBe("failed");
  expect(errors).toContain("teardown");
});

test("vendor recipes call only host callbacks and tear down on revocation", async () => {
  const calls = [];
  const rec =
    (name) =>
    (...args) =>
      calls.push([name, ...args]);
  const flags = {};
  const dataLayer = [];
  const paq = [];
  const cleared = [];
  const client = (name, methods) =>
    Object.fromEntries(methods.map((m) => [m, rec(name + "." + m)]));
  const sdk = createIntegrations({
    onError: (e) => calls.push(["error", e.message]),
  });
  sdk.register(
    ga4({
      measurementId: "G-TEST123",
      gtag: () => rec("gtag"),
      flags,
      load: () => calls.push(["load", "ga4"]),
      clear: (reason) => cleared.push("ga4:" + reason),
    }),
  );
  sdk.register(gtm({ gtag: () => rec("gtm"), dataLayer: () => dataLayer }));
  sdk.register(
    posthog({
      load: async () =>
        client("ph", [
          "opt_in_capturing",
          "opt_out_capturing",
          "startSessionRecording",
          "stopSessionRecording",
        ]),
    }),
  );
  sdk.register(
    datadog({
      load: () =>
        client("dd", [
          "setTrackingConsent",
          "startSessionReplayRecording",
          "stopSessionReplayRecording",
        ]),
    }),
  );
  sdk.register(
    sentry({
      purposes: ["analytics"],
      load: () => ({
        close: rec("sentry.close"),
        replay: client("sentry.replay", ["start", "stop"]),
      }),
    }),
  );
  sdk.register(meta({ fbq: () => rec("fbq") }));
  sdk.register(clarity({ clarity: () => rec("clarity") }));
  const categories = [];
  sdk.register(
    segment({
      load: (_ctx, c) => {
        categories.push(c);
        return { reset: rec("segment.reset") };
      },
      onCategories: (c) => categories.push(c),
    }),
  );
  sdk.register(matomo({ paq: () => paq, mode: "cookies" }));
  expect(() => ga4({ measurementId: "UA-1", gtag: () => undefined })).toThrow(
    /G-/,
  );
  expect(Object.values(googleConsentDefaults())).toEqual(
    Array(6).fill("denied"),
  );
  expect(matomoDefaults()).toEqual([["requireConsent"]]);
  expect(matomoDefaults("cookies")).toEqual([["requireCookieConsent"]]);

  await sdk.apply(choose({ analytics: true }));
  expect(flags["ga-disable-G-TEST123"]).toBe(false);
  expect(calls).toContainEqual(["load", "ga4"]);
  expect(calls).toContainEqual([
    "gtag",
    "consent",
    "update",
    { analytics_storage: "granted" },
  ]);
  expect(calls).toContainEqual([
    "gtm",
    "consent",
    "update",
    googleConsentState(choose({ analytics: true })),
  ]);
  expect(dataLayer.at(-1)).toEqual({
    event: "consentui_change",
    consentui_analytics: true,
    consentui_marketing: false,
    consentui_preferences: false,
    consentui_replay: false,
  });
  expect(calls).toContainEqual(["ph.opt_in_capturing"]);
  expect(calls).not.toContainEqual(["ph.startSessionRecording"]);
  expect(calls).toContainEqual(["dd.setTrackingConsent", "granted"]);
  expect(calls).toContainEqual([
    "clarity",
    "consentv2",
    { analytics_Storage: "granted", ad_Storage: "denied" },
  ]);
  expect(categories[0]).toEqual(choose({ analytics: true }));
  expect(paq).toEqual([["rememberCookieConsentGiven"]]);
  expect(sdk.state("meta")).toBe("idle");
  expect(calls.filter((c) => c[0] === "fbq")).toEqual([]);

  calls.length = 0;
  await sdk.apply(choose({ analytics: true, replay: true, marketing: true }));
  expect(calls).toContainEqual(["ph.startSessionRecording"]);
  expect(calls).toContainEqual(["dd.startSessionReplayRecording"]);
  expect(calls).toContainEqual(["sentry.replay.start"]);
  expect(calls).toContainEqual(["fbq", "consent", "grant"]);
  expect(calls).toContainEqual([
    "clarity",
    "consentv2",
    { analytics_Storage: "granted", ad_Storage: "granted" },
  ]);
  expect(categories.at(-1).marketing).toBe(true);
  expect(dataLayer.at(-1).consentui_marketing).toBe(true);

  calls.length = 0;
  await sdk.apply(choose({ analytics: true, marketing: true }));
  expect(calls).toContainEqual(["ph.stopSessionRecording"]);
  expect(calls).toContainEqual(["dd.stopSessionReplayRecording"]);
  expect(calls).toContainEqual(["sentry.replay.stop", { flush: false }]);
  expect(calls).not.toContainEqual(["ph.opt_out_capturing"]);

  calls.length = 0;
  await sdk.apply(none);
  expect(Object.values(sdk.states())).toEqual(Array(9).fill("idle"));
  expect(flags["ga-disable-G-TEST123"]).toBe(true);
  expect(cleared).toEqual(["ga4:revoked"]);
  for (const call of [
    ["gtag", "consent", "update", { analytics_storage: "denied" }],
    ["gtm", "consent", "update", googleConsentDefaults()],
    ["ph.opt_out_capturing"],
    ["dd.setTrackingConsent", "not-granted"],
    ["sentry.close"],
    ["fbq", "consent", "revoke"],
    [
      "clarity",
      "consentv2",
      { analytics_Storage: "denied", ad_Storage: "denied" },
    ],
    ["clarity", "consent", false],
    ["segment.reset"],
  ])
    expect(calls).toContainEqual(call);
  expect(paq.at(-1)).toEqual(["forgetCookieConsentGiven"]);
  expect(dataLayer.at(-1).consentui_analytics).toBe(false);
  expect(calls.filter((c) => c[0] === "error")).toEqual([]);
});

test("late loaders never grant, start replay or publish an allowed event after revoke", async () => {
  const sdk = createIntegrations();
  const gate = deferred();
  const loading = [];
  const log = [];
  const flags = {};
  const calls = (id) => (...args) => log.push([id, ...args]);
  const load = async ({ id }) => {
    loading.push(id);
    await gate.promise;
    return {
      opt_in_capturing: calls("capture"),
      opt_out_capturing: calls("opt-out"),
      startSessionRecording: calls("record"),
      startSessionReplayRecording: calls("replay"),
      setTrackingConsent: calls("tracking"),
      replay: { start: calls("start") },
      close: calls("close"),
      reset: calls("reset"),
    };
  };
  const layer = [];
  const queue = [];
  sdk.register(ga4({ measurementId: "G-LATE", flags, gtag: () => calls("ga"), load }));
  sdk.register(gtm({ gtag: () => calls("gtm"), dataLayer: () => layer, load }));
  sdk.register(posthog({ load }));
  sdk.register(datadog({ load }));
  sdk.register(sentry({ load }));
  sdk.register(meta({ fbq: () => calls("meta"), load }));
  sdk.register(clarity({ clarity: () => calls("clarity"), load }));
  sdk.register(segment({ load }));
  sdk.register(matomo({ paq: () => queue, load }));
  void sdk.apply(choose({ analytics: true, replay: true, marketing: true }));
  await until(() => loading.length === 9);
  const before = [log.slice(), queue.slice(), flags["ga-disable-G-LATE"]];
  void sdk.apply(none);
  gate.resolve();
  await sdk.settled();
  expect(before).toEqual([[], [], true]);
  expect(log.sort()).toEqual([
    ["ga", "consent", "update", { analytics_storage: "denied" }],
    ["gtm", "consent", "update", googleConsentDefaults()],
    ["opt-out"],
    ["tracking", "not-granted"],
    ["close"],
    ["meta", "consent", "revoke"],
    ["clarity", "consentv2", { analytics_Storage: "denied", ad_Storage: "denied" }],
    ["clarity", "consent", false],
    ["reset"],
  ].sort());
  expect(queue).toEqual([["forgetConsentGiven"]]);
  expect(layer.map((event) => event.consentui_analytics)).toEqual([false]);
  expect(Object.values(sdk.states())).toEqual(Array(9).fill("idle"));
});

test("partial withdrawal while loading never starts stale replay or ad storage", async () => {
  const sdk = createIntegrations();
  const gate = deferred();
  const log = [];
  let starts = 0;
  sdk.register(posthog({
    load: async () => {
      starts++;
      await gate.promise;
      return {
        opt_in_capturing() {},
        opt_out_capturing() {},
        startSessionRecording: () => log.push("recording"),
      };
    },
  }));
  sdk.register(clarity({
    load: () => { starts++; return gate.promise; },
    clarity: () => (_, state) => {
      if (state.ad_Storage === "granted") log.push("ads");
    },
  }));
  void sdk.apply(choose({ analytics: true, replay: true, marketing: true }));
  await until(() => starts === 2);
  void sdk.apply(choose({ analytics: true }));
  gate.resolve();
  await sdk.settled();
  expect(log).toEqual([]);
  expect(sdk.states()).toEqual({ posthog: "active", clarity: "active" });
});

test("same-tick regrant tears down the aborted instance before starting again", async () => {
  const sdk = createIntegrations();
  const log = [];
  sdk.register({
    id: "active",
    purposes: ["analytics"],
    start: ({ signal }) => {
      log.push(signal.aborted ? "stale" : "start");
      return (reason) => log.push(reason);
    },
  });
  await sdk.apply(choose({ analytics: true }));
  void sdk.apply(none);
  await sdk.apply(choose({ analytics: true }));
  expect(log).toEqual(["start", "revoked", "start"]);
});

test("failed loads, grants and updates leave tracking disabled and run host cleanup", async () => {
  const errors = [];
  const sdk = createIntegrations({ onError: (_, id) => errors.push(id) });
  const flags = {};
  const log = [];
  const fail = () => { throw new Error("vendor"); };
  sdk.register(ga4({
    measurementId: "G-FAIL", flags, gtag: () => fail, load: fail,
    clear: (reason) => log.push("ga:" + reason),
  }));
  sdk.register(posthog({
    load: () => ({
      opt_in_capturing() {},
      startSessionRecording: fail,
      stopSessionRecording: fail,
      opt_out_capturing: () => log.push("out"),
    }),
    clear: (reason) => log.push("ph:" + reason),
  }));
  sdk.register(datadog({
    load: () => ({
      setTrackingConsent: (state) => log.push(state),
      startSessionReplayRecording() {},
      stopSessionReplayRecording: fail,
    }),
  }));
  await sdk.apply(choose({ analytics: true, replay: true }));
  expect(flags["ga-disable-G-FAIL"]).toBe(true);
  expect(log).toContain("ga:failed");
  expect(log).toContain("out");
  expect(log).toContain("ph:failed");
  expect(sdk.states()).toEqual({ ga4: "failed", posthog: "failed", datadog: "active" });
  await sdk.apply(choose({ analytics: true }));
  expect(log).toContain("not-granted");
  expect(sdk.state("datadog")).toBe("failed");
  for (const id of ["ga4", "posthog", "datadog"]) expect(errors).toContain(id);
});

test("a rejected recording start still stops recording and opts out", async () => {
  const log = [];
  const sdk = createIntegrations();
  sdk.register(posthog({
    load: () => ({
      opt_in_capturing: () => log.push("in"),
      startSessionRecording: async () => { throw new Error("recording unavailable"); },
      stopSessionRecording: () => log.push("stop"),
      opt_out_capturing: () => log.push("out"),
    }),
  }));
  await sdk.apply(choose({ analytics: true, replay: true }));
  expect(log).toEqual(["in", "stop", "out"]);
  expect(sdk.state("posthog")).toBe("failed");
});

test("Meta and Matomo grant through callbacks installed by load", async () => {
  const sdk = createIntegrations();
  const calls = [];
  let fbq, paq;
  sdk.register(meta({
    fbq: () => fbq,
    load: () => { fbq = (...args) => calls.push(args); },
  }));
  sdk.register(matomo({
    paq: () => paq,
    load: () => { paq = []; },
  }));
  await sdk.apply(choose({ analytics: true, marketing: true }));
  expect(calls).toEqual([["consent", "grant"]]);
  expect(paq).toEqual([["setConsentGiven"]]);
  await sdk.destroy();
  expect(calls.at(-1)).toEqual(["consent", "revoke"]);
  expect(paq.at(-1)).toEqual(["forgetConsentGiven"]);
});

test("the SDK makes no network requests in a browser", async ({ page }) => {
  const requests = [];
  page.on("request", (r) => requests.push(r.url()));
  await page.setContent("<!doctype html><title>t</title>");
  await page.addScriptTag({ content: bundle("iife") });
  const states = await page.evaluate(async () => {
    const I = window.ConsentIntegrations;
    const sdk = I.createIntegrations();
    window.dataLayer = [];
    window.gtag = function () {
      window.dataLayer.push(arguments);
    };
    sdk.register(I.ga4({ measurementId: "G-ABC", gtag: () => window.gtag }));
    sdk.register(
      I.gtm({ gtag: () => window.gtag, dataLayer: () => window.dataLayer }),
    );
    sdk.register(I.meta({ fbq: () => undefined }));
    sdk.register(I.clarity({ clarity: () => undefined }));
    sdk.register(I.matomo({ paq: () => (window._paq ||= []) }));
    await sdk.apply({
      analytics: true,
      marketing: true,
      replay: true,
      preferences: true,
    });
    const on = sdk.states();
    await sdk.apply({
      analytics: false,
      marketing: false,
      replay: false,
      preferences: false,
    });
    return [
      on,
      sdk.states(),
      window["ga-disable-G-ABC"],
      document.scripts.length,
    ];
  });
  expect(Object.values(states[0])).toEqual(Array(5).fill("active"));
  expect(Object.values(states[1])).toEqual(Array(5).fill("idle"));
  expect(states[2]).toBe(true);
  expect(states[3]).toBe(1);
  expect(
    requests.filter((u) => !u.startsWith("about:") && !u.startsWith("data:")),
  ).toEqual([]);
});
