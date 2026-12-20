import type { Choice, Purpose } from "./core.js";

/** Per-vendor grants from a decision; `false` blocks that vendor only. */
export type Grants = Readonly<Record<string, boolean>>;
export type IntegrationState =
  "idle" | "starting" | "active" | "stopping" | "failed";
export type IntegrationContext = {
  readonly id: string;
  readonly choice: Choice;
  readonly grants?: Grants;
  /** Aborted as soon as consent no longer allows this integration. */
  readonly signal: AbortSignal;
};
export type StopReason = "revoked" | "unregistered" | "destroyed" | "failed";
export type Teardown = void | ((reason: StopReason) => void | Promise<void>);
export type Integration = {
  id: string;
  /** Purposes this integration needs. An empty list is never started. */
  purposes: readonly Purpose[];
  /** "all" (default) requires every purpose; "any" requires at least one. */
  match?: "all" | "any";
  /** Key checked in grants. Defaults to `id`; `false` there blocks it. */
  vendor?: string;
  /** Called once per opt-in. Return a teardown for revocation. */
  start(context: IntegrationContext): Teardown | Promise<Teardown>;
  /** Called while active when the choice or grants change. */
  update?(context: IntegrationContext): void | Promise<void>;
};
export type IntegrationEvent = {
  id: string;
  state: IntegrationState;
  error?: unknown;
};
export type IntegrationsOptions = {
  onError?: (error: unknown, id: string) => void;
  onState?: (event: IntegrationEvent) => void;
};

const denied: Choice = Object.freeze({
  analytics: false,
  replay: false,
  preferences: false,
  marketing: false,
});
const idPattern = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

type Entry = {
  integration: Integration;
  state: IntegrationState;
  controller?: AbortController;
  teardown?: (reason: StopReason) => void | Promise<void>;
  queue: Promise<void>;
  reason: StopReason;
  removed: boolean;
  /** Consent state a start or update failed under; retry only on another apply(). */
  failedUnder?: readonly [Choice, Grants | undefined];
  /** Consent state last delivered via start or update. */
  seen?: readonly [Choice, Grants | undefined];
};

/** Is the integration permitted by this choice and grants? */
export function allows(
  integration: Pick<Integration, "id" | "purposes" | "match" | "vendor">,
  choice: Choice,
  grants?: Grants,
) {
  const list = integration.purposes;
  if (!list.length) return false;
  const granted = (p: Purpose) => choice[p] === true;
  const purposeOk =
    integration.match === "any" ? list.some(granted) : list.every(granted);
  return purposeOk && grants?.[integration.vendor ?? integration.id] !== false;
}

/**
 * Registry that starts integrations on opt-in and tears them down on
 * revocation. Never performs network requests itself: loading happens only in
 * host callbacks. Transitions per integration are serialized; revocation aborts
 * the signal synchronously, even while a start is still pending.
 */
export function createIntegrations(options: IntegrationsOptions = {}) {
  const entries = new Map<string, Entry>();
  const listeners = new Set<(event: IntegrationEvent) => void>();
  let choice: Choice = denied;
  let grants: Grants | undefined;
  let destroyed = false;

  function emit(entry: Entry, state: IntegrationState, error?: unknown) {
    entry.state = state;
    const event: IntegrationEvent = { id: entry.integration.id, state };
    if (error !== undefined) event.error = error;
    for (const listener of [options.onState, ...listeners])
      try {
        listener?.(event);
      } catch (e) {
        report(e, entry.integration.id);
      }
  }
  function report(error: unknown, id: string) {
    try {
      options.onError?.(error, id);
    } catch {
      /* a failing error handler must not break consent changes */
    }
  }
  function context(entry: Entry, signal: AbortSignal): IntegrationContext {
    return Object.freeze({
      id: entry.integration.id,
      choice,
      grants,
      signal,
    });
  }
  function wanted(entry: Entry) {
    return (
      !destroyed && !entry.removed && allows(entry.integration, choice, grants)
    );
  }
  async function stop(entry: Entry, failure?: { error: unknown }) {
    const teardown = entry.teardown;
    entry.teardown = undefined;
    entry.controller = undefined;
    emit(entry, "stopping");
    try {
      await teardown?.(failure ? "failed" : entry.reason);
      if (failure) emit(entry, "failed", failure.error);
      else emit(entry, "idle");
    } catch (error) {
      report(error, entry.integration.id);
      emit(entry, "failed", error);
    }
  }
  async function reconcile(entry: Entry) {
    const want = wanted(entry);
    const live = entry.state === "active";
    // A new grant cannot revive a controller already aborted by a revoke.
    if (live && (!want || entry.controller?.signal.aborted)) return stop(entry);
    if (live) {
      const seen = entry.seen;
      if (!entry.integration.update || !entry.controller) return;
      if (seen?.[0] === choice && seen[1] === grants) return;
      entry.seen = [choice, grants];
      try {
        await entry.integration.update(context(entry, entry.controller.signal));
      } catch (error) {
        entry.failedUnder = entry.seen;
        entry.controller.abort("failed");
        report(error, entry.integration.id);
        return stop(entry, { error });
      }
      return;
    }
    if (!want || entry.state === "stopping") return;
    const failed = entry.failedUnder;
    if (
      entry.state === "failed" &&
      failed?.[0] === choice &&
      failed[1] === grants
    )
      return;
    // idle or failed: (re)start on a fresh opt-in
    const controller = new AbortController();
    entry.controller = controller;
    entry.seen = [choice, grants];
    emit(entry, "starting");
    if (controller.signal.aborted) return stop(entry);
    let teardown: Teardown;
    try {
      teardown = await entry.integration.start(
        context(entry, controller.signal),
      );
    } catch (error) {
      entry.controller = undefined;
      const revoked = controller.signal.aborted || !wanted(entry);
      if (!controller.signal.aborted) controller.abort("failed");
      if (revoked) return emit(entry, "idle");
      entry.failedUnder = entry.seen;
      report(error, entry.integration.id);
      return emit(entry, "failed", error);
    }
    entry.teardown = typeof teardown === "function" ? teardown : undefined;
    if (controller.signal.aborted || !wanted(entry)) return stop(entry);
    // a later apply() during start is already queued and delivers an update
    emit(entry, "active");
  }
  function schedule(entry: Entry) {
    // A pending load may also consume secondary purposes (e.g. replay).
    // Discard that snapshot and retry with the reduced choice if still eligible.
    const pending = entry.state === "starting" && entry.seen?.[0];
    const narrowed = pending && (Object.keys(denied) as Purpose[]).some(
      (purpose) => pending[purpose] && !choice[purpose],
    );
    if (!wanted(entry) || narrowed) entry.controller?.abort(entry.reason);
    const run = () => reconcile(entry);
    entry.queue = entry.queue.then(run, run);
    return entry.queue;
  }
  function unregister(id: string) {
    const entry = entries.get(id);
    if (!entry) return Promise.resolve();
    entries.delete(id);
    entry.removed = true;
    entry.reason = "unregistered";
    return schedule(entry);
  }

  return {
    /** Register an integration. Returns an unregister function. */
    register(integration: Integration) {
      if (destroyed) throw new Error("Integrations were destroyed");
      if (typeof integration.id !== "string" || !idPattern.test(integration.id))
        throw new Error("Integration ids use 1-64 letters, digits, . _ -");
      if (entries.has(integration.id))
        throw new Error("Integration already registered: " + integration.id);
      if (typeof integration.start !== "function")
        throw new Error("Integration needs a start callback");
      const entry: Entry = {
        integration: Object.freeze({
          ...integration,
          purposes: Object.freeze([...integration.purposes]),
        }),
        state: "idle",
        queue: Promise.resolve(),
        reason: "revoked",
        removed: false,
      };
      entries.set(integration.id, entry);
      void schedule(entry);
      return () =>
        entries.get(entry.integration.id) === entry
          ? unregister(entry.integration.id)
          : Promise.resolve();
    },
    /** Tear down and remove an integration. */
    unregister,
    /** Apply a consent choice. Compatible with `createConsent({ onChange })`. */
    apply(next: Choice, nextGrants?: Grants) {
      if (destroyed) return Promise.resolve();
      choice = Object.freeze({
        analytics: next.analytics === true,
        replay: next.replay === true,
        preferences: next.preferences === true,
        marketing: next.marketing === true,
      });
      grants = nextGrants ? Object.freeze({ ...nextGrants }) : undefined;
      const all = [...entries.values()];
      for (const entry of all) entry.reason = "revoked";
      return Promise.all(all.map(schedule)).then(() => undefined);
    },
    /** Resolve once every queued transition has settled. */
    settled() {
      return Promise.all([...entries.values()].map((e) => e.queue)).then(
        () => undefined,
      );
    },
    state(id: string): IntegrationState | undefined {
      return entries.get(id)?.state;
    },
    states(): Record<string, IntegrationState> {
      const out: Record<string, IntegrationState> = {};
      for (const [id, entry] of entries) out[id] = entry.state;
      return out;
    },
    subscribe(listener: (event: IntegrationEvent) => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Revoke everything and refuse further registrations. */
    destroy() {
      if (destroyed) return Promise.resolve();
      destroyed = true;
      const all = [...entries.values()];
      entries.clear();
      for (const entry of all) {
        entry.removed = true;
        entry.reason = "destroyed";
      }
      return Promise.all(all.map(schedule)).then(() => {
        listeners.clear();
      });
    },
  };
}
export type Integrations = ReturnType<typeof createIntegrations>;

/* ---------------------------------------------------------------- recipes */
/*
 * Recipes translate consent into calls on host-provided functions. They never
 * load scripts, read cookies or send requests themselves: `load` is the only
 * place a vendor may be fetched, and the host writes it.
 */

type Load<T> = (context: IntegrationContext) => T | Promise<T>;
type Base = {
  id?: string;
  vendor?: string;
  purposes?: readonly Purpose[];
  match?: "all" | "any";
  /** Extra host cleanup after the vendor call, e.g. deleting cookies. */
  clear?: (reason: StopReason) => void | Promise<void>;
};
type Gtag = (...args: unknown[]) => void;
type GoogleConsent = Record<
  | "analytics_storage"
  | "ad_storage"
  | "ad_user_data"
  | "ad_personalization"
  | "functionality_storage"
  | "personalization_storage",
  "granted" | "denied"
>;

function recipe(
  defaults: Pick<Integration, "id" | "purposes"> & { match?: "all" | "any" },
  base: Base,
  hooks: {
    load?: Load<void>;
    grant?: (context: IntegrationContext) => void | Promise<void>;
    revoke: () => void | Promise<void>;
    update?: Integration["update"];
  },
): Integration {
  async function cleanup(reason: StopReason) {
    try {
      await hooks.revoke();
    } finally {
      await base.clear?.(reason);
    }
  }
  return {
    id: base.id ?? defaults.id,
    vendor: base.vendor,
    purposes: base.purposes ?? defaults.purposes,
    match: base.match ?? defaults.match,
    update: hooks.update,
    async start(context) {
      try {
        await hooks.load?.(context);
        if (!context.signal.aborted) await hooks.grant?.(context);
      } catch (error) {
        // On withdrawal the registry invokes cleanup with the actual stop reason.
        if (context.signal.aborted) return cleanup;
        try {
          await cleanup("failed");
        } catch (cleanupError) {
          throw new AggregateError([error, cleanupError], "Integration start and cleanup failed");
        }
        throw error;
      }
      return cleanup;
    },
  };
}

/** Google consent-mode signals for a choice. */
export function googleConsentState(choice: Choice): GoogleConsent {
  const s = (on: boolean) => (on ? "granted" : "denied");
  return {
    analytics_storage: s(choice.analytics),
    ad_storage: s(choice.marketing),
    ad_user_data: s(choice.marketing),
    ad_personalization: s(choice.marketing),
    functionality_storage: s(choice.preferences),
    personalization_storage: s(choice.preferences),
  };
}
/** All-denied defaults; push with `gtag("consent", "default", ...)` before any tag. */
export function googleConsentDefaults(): GoogleConsent {
  return googleConsentState(denied);
}

/** GA4 via gtag. `gtag` is a getter so it can be defined by `load`. */
export function ga4(
  options: Base & {
    measurementId: string;
    gtag: () => Gtag | undefined;
    load?: Load<void>;
    /** Object receiving `ga-disable-<id>`. Default `globalThis`. */
    flags?: Record<string, unknown>;
  },
) {
  if (!/^G-[A-Z0-9]+$/.test(options.measurementId))
    throw new Error("GA4 measurement ids look like G-XXXXXXX");
  const flag = "ga-disable-" + options.measurementId;
  const flags = () =>
    options.flags ?? (globalThis as unknown as Record<string, unknown>);
  const push = (choice: Choice) =>
    options.gtag()?.("consent", "update", {
      analytics_storage: choice.analytics ? "granted" : "denied",
    });
  return recipe(
    { id: "ga4", purposes: ["analytics"] },
    options,
    {
      load(context) {
        flags()[flag] = true;
        return options.load?.(context);
      },
      grant({ choice }) {
        flags()[flag] = false;
        push(choice);
      },
      revoke() {
        flags()[flag] = true;
        push(denied);
      },
      update: ({ choice }) => void push(choice),
    },
  );
}

/** Google Tag Manager consent mode and data-layer events. */
export function gtm(
  options: Base & {
    gtag: () => Gtag | undefined;
    dataLayer?: () => unknown[] | undefined;
    load?: Load<void>;
    event?: string;
  },
) {
  const event = options.event ?? "consentui_change";
  const publish = (choice: Choice) => {
    options.dataLayer?.()?.push({
      event,
      consentui_analytics: choice.analytics,
      consentui_marketing: choice.marketing,
      consentui_preferences: choice.preferences,
      consentui_replay: choice.replay,
    });
  };
  const update = ({ choice, signal }: IntegrationContext) => {
    options.gtag()?.("consent", "update", googleConsentState(choice));
    if (!signal.aborted) publish(choice);
  };
  return recipe(
    {
      id: "gtm",
      purposes: ["analytics", "marketing", "preferences"],
      match: "any",
    },
    options,
    {
      load: options.load,
      grant: update,
      revoke() {
        try {
          options.gtag()?.("consent", "update", googleConsentDefaults());
        } finally {
          publish(denied);
        }
      },
      update,
    },
  );
}

export type PostHogLike = {
  opt_in_capturing(): void;
  opt_out_capturing(): void;
  startSessionRecording?(): void;
  stopSessionRecording?(): void;
};
/** PostHog: capture on analytics, recording only with replay too. */
export function posthog(options: Base & { load: Load<PostHogLike> }) {
  let client: PostHogLike | undefined;
  let recording = false;
  const record = (choice: Choice) => {
    const want = choice.analytics && choice.replay;
    if (!client || want === recording) return;
    recording = want;
    if (want) return client.startSessionRecording?.();
    return client.stopSessionRecording?.();
  };
  return recipe(
    { id: "posthog", purposes: ["analytics"] },
    options,
    {
      async load(context) {
        client = await options.load(context);
      },
      async grant({ choice, signal }) {
        await client?.opt_in_capturing();
        if (!signal.aborted) return record(choice);
      },
      async revoke() {
        const current = client;
        try {
          await record(denied);
        } finally {
          recording = false;
          client = undefined;
          await current?.opt_out_capturing();
        }
      },
      update: ({ choice }) => record(choice),
    },
  );
}

export type DatadogRumLike = {
  setTrackingConsent(consent: "granted" | "not-granted"): void;
  startSessionReplayRecording?(): void;
  stopSessionReplayRecording?(): void;
};
/** Datadog RUM: tracking consent on analytics, replay on replay. */
export function datadog(options: Base & { load: Load<DatadogRumLike> }) {
  let rum: DatadogRumLike | undefined;
  let recording = false;
  const record = (choice: Choice) => {
    const want = choice.analytics && choice.replay;
    if (!rum || want === recording) return;
    recording = want;
    if (want) return rum.startSessionReplayRecording?.();
    return rum.stopSessionReplayRecording?.();
  };
  return recipe(
    { id: "datadog", purposes: ["analytics"] },
    options,
    {
      async load(context) {
        rum = await options.load(context);
      },
      async grant({ choice, signal }) {
        await rum?.setTrackingConsent("granted");
        if (!signal.aborted) return record(choice);
      },
      async revoke() {
        const current = rum;
        try {
          await record(denied);
        } finally {
          recording = false;
          rum = undefined;
          await current?.setTrackingConsent("not-granted");
        }
      },
      update: ({ choice }) => record(choice),
    },
  );
}

export type SentryLike = {
  close?(timeout?: number): unknown;
  replay?: { start(): void; stop(options: { flush: false }): unknown };
};
/** Sentry: host decides the purpose (default analytics); replay needs replay too. */
export function sentry(options: Base & { load: Load<SentryLike> }) {
  let client: SentryLike | undefined;
  let recording = false;
  const record = async (choice: Choice) => {
    const want = choice.replay;
    if (!client?.replay || want === recording) return;
    recording = want;
    if (want) await client.replay.start();
    else await client.replay.stop({ flush: false });
  };
  return recipe(
    { id: "sentry", purposes: ["analytics"] },
    options,
    {
      async load(context) {
        client = await options.load(context);
      },
      grant({ choice, signal }) {
        if (!signal.aborted) return record(choice);
      },
      async revoke() {
        const current = client;
        try {
          await record(denied);
        } finally {
          recording = false;
          client = undefined;
          await current?.close?.();
        }
      },
      update: ({ choice }) => record(choice),
    },
  );
}

type Fbq = (...args: unknown[]) => void;
/** Meta Pixel: `fbq("consent", "grant" | "revoke")` on marketing. */
export function meta(
  options: Base & { fbq: () => Fbq | undefined; load?: Load<void> },
) {
  return recipe(
    { id: "meta", purposes: ["marketing"] },
    options,
    {
      load: options.load,
      grant: () => options.fbq()?.("consent", "grant"),
      revoke: () => options.fbq()?.("consent", "revoke"),
    },
  );
}

type ClarityFn = (...args: unknown[]) => void;
/** Microsoft Clarity consent v2 signals; analytics required, ads from marketing. */
export function clarity(
  options: Base & { clarity: () => ClarityFn | undefined; load?: Load<void> },
) {
  const push = (choice: Choice) =>
    options.clarity()?.("consentv2", {
      analytics_Storage: choice.analytics ? "granted" : "denied",
      ad_Storage: choice.marketing ? "granted" : "denied",
    });
  return recipe(
    { id: "clarity", purposes: ["analytics"] },
    options,
    {
      load: options.load,
      grant: ({ choice }) => push(choice),
      revoke() {
        try {
          push(denied);
        } finally {
          options.clarity()?.("consent", false);
        }
      },
      update: ({ choice }) => push(choice),
    },
  );
}

export type SegmentCategories = Readonly<Record<Purpose, boolean>>;
export type SegmentLike = { reset?(): void };
/**
 * Segment: the host loads with categories (e.g. to filter destinations) and
 * is told about later changes. `reset` runs on revocation.
 */
export function segment(
  options: Base & {
    load: (
      context: IntegrationContext,
      categories: SegmentCategories,
    ) => SegmentLike | Promise<SegmentLike>;
    onCategories?: (categories: SegmentCategories) => void | Promise<void>;
  },
) {
  let client: SegmentLike | undefined;
  const categories = (choice: Choice) => Object.freeze({ ...choice });
  return recipe(
    { id: "segment", purposes: ["analytics", "marketing"], match: "any" },
    options,
    {
      async load(context) {
        client = await options.load(context, categories(context.choice));
      },
      revoke() {
        const current = client;
        client = undefined;
        return current?.reset?.();
      },
      update: ({ choice }) => options.onCategories?.(categories(choice)),
    },
  );
}

/** Matomo consent: tracking or cookie consent via `_paq`. */
export function matomo(
  options: Base & {
    paq: () => unknown[] | undefined;
    load?: Load<void>;
    /** "tracking" uses setConsentGiven; "cookies" uses rememberCookieConsentGiven. */
    mode?: "tracking" | "cookies";
  },
) {
  const cookies = options.mode === "cookies";
  return recipe(
    { id: "matomo", purposes: ["analytics"] },
    options,
    {
      load: options.load,
      grant() {
        options.paq()?.push([cookies ? "rememberCookieConsentGiven" : "setConsentGiven"]);
      },
      revoke() {
        options.paq()?.push([cookies ? "forgetCookieConsentGiven" : "forgetConsentGiven"]);
      },
    },
  );
}
/** Commands to push before Matomo tracks anything. */
export function matomoDefaults(mode: "tracking" | "cookies" = "tracking") {
  return [[mode === "cookies" ? "requireCookieConsent" : "requireConsent"]];
}
