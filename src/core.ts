export const purposes = [
  "analytics",
  "replay",
  "preferences",
  "marketing",
] as const;
export type Purpose = (typeof purposes)[number];
export type Choice = Readonly<Record<Purpose, boolean>>;
export type Service = {
  id: string;
  purpose: Purpose;
  basis: string;
  destination?: string;
};
export type Permissions = {
  permissions?: Record<string, boolean>;
  transfers?: Record<string, boolean>;
  ageConfirmed?: boolean;
};
export type Decision = Permissions & {
  choice: Choice;
  policyVersion: string;
  time: number;
  gpc: boolean;
  withdrew?: boolean;
};
export type ConsentOptions = {
  services?: readonly Service[];
  minimumAge?: number;
  volatile?: boolean;
  gpcSignal?: boolean;
  policyVersion: string;
  storageKey?: string;
  purposes?: readonly Purpose[];
  expiresInDays?: number;
  onDecision?: (decision: Decision) => void;
  onChange: (
    choice: Choice,
    permissions?: Readonly<Record<string, boolean>>,
  ) => void;
};
const denied: Choice = Object.freeze({
  analytics: false,
  replay: false,
  preferences: false,
  marketing: false,
});

/** Browser-only store. Unlisted purposes are always off. */
export function createConsent(options: ConsentOptions) {
  const key = options.storageKey ?? "consentui";
  const version = options.policyVersion;
  const enabled = [
    ...new Set(options.purposes ?? (["analytics", "replay"] as const)),
  ];
  const days = options.expiresInDays ?? 180;
  if (
    !version.trim() ||
    !key.trim() ||
    !enabled.length ||
    enabled.some((p) => !purposes.includes(p))
  )
    throw new Error(
      "Specify a policy version, storage key and supported purposes",
    );
  if (!Number.isSafeInteger(days) || days < 1 || days > 3650)
    throw new Error("expiresInDays must be between 1 and 3650");
  const lifetime = days * 86400000;
  const scope = purposes.filter((p) => enabled.includes(p)).join(",");
  const services = options.services ?? [];
  const guard =
    services.length || options.minimumAge
      ? JSON.stringify([services, options.minimumAge])
      : undefined;
  let grants: Permissions = {};
  function restrict(choice: Choice, input: Permissions = {}) {
    const out: Permissions = {};
    if (options.minimumAge) out.ageConfirmed = input.ageConfirmed === true;
    if (services.length) {
      out.permissions = {};
      out.transfers = {};
      for (const s of services) {
        const allowed =
          choice[s.purpose] &&
          (s.id !== "clarity" || choice.replay) &&
          input.permissions?.[s.id] === true &&
          (!s.destination || input.transfers?.[s.id] === true);
        out.permissions[s.id] = allowed;
        if (s.destination) out.transfers[s.id] = allowed;
      }
    }
    return out;
  }
  const gpc = () =>
    options.gpcSignal === true ||
    (navigator as Navigator & { globalPrivacyControl?: boolean })
      .globalPrivacyControl === true;
  let current = denied;
  let decided = false;
  let disposed = false;
  let timer: number | undefined;
  const listeners = new Set<() => void>();
  function normalize(input: Partial<Choice>) {
    const next = { ...denied };
    for (const p of enabled)
      next[p] = input[p] === true && !(p === "marketing" && gpc());
    return Object.freeze(next);
  }
  function apply(choice: Choice, time?: number, extra?: Permissions) {
    if (disposed) return;
    clearTimeout(timer);
    decided = time !== undefined;
    current = choice;
    grants = restrict(choice, extra);
    if (time !== undefined) {
      const expires = time + lifetime;
      const check = () => {
        const remaining = expires - Date.now();
        if (remaining <= 0) apply(denied);
        else timer = window.setTimeout(check, Math.min(remaining, 2147483647));
      };
      check();
    }
    try {
      listeners.forEach((fn) => fn());
    } finally {
      options.onChange(current, grants.permissions);
    }
  }
  function refresh() {
    if (options.volatile) return apply(denied);
    let saved;
    try {
      saved = JSON.parse(localStorage.getItem(key) ?? "null");
    } catch {
      /* unavailable */
    }
    if (
      saved?.version === version &&
      saved.scope === scope &&
      saved.guard === guard &&
      Number.isSafeInteger(saved.time) &&
      saved.time <= Date.now() &&
      saved.time + lifetime > Date.now() &&
      purposes.every((p) => typeof saved[p] === "boolean")
    ) {
      const choice =
        options.minimumAge && saved.ageConfirmed !== true
          ? denied
          : normalize(saved);
      if (saved.marketing && !choice.marketing)
        persist(choice, saved.time, restrict(choice, saved));
      apply(choice, saved.time, saved);
    } else apply(denied);
  }
  function persist(choice: Choice, time: number, extra: Permissions) {
    if (options.volatile) return;
    try {
      localStorage.setItem(
        key,
        JSON.stringify({ version, scope, time, guard, ...extra, ...choice }),
      );
    } catch {
      try {
        localStorage.removeItem(key);
      } catch {
        /* in-memory only */
      }
    }
  }
  function save(input: Partial<Choice>, details: Permissions = {}) {
    if (disposed) return;
    const choice =
      options.minimumAge && details.ageConfirmed !== true
        ? denied
        : normalize(input);
    const extra = restrict(choice, details);
    const withdrew =
      enabled.some((p) => current[p] && !choice[p]) ||
      Object.entries(grants.permissions ?? {}).some(
        ([id, on]) => on && !extra.permissions?.[id],
      );
    const time = Date.now();
    persist(choice, time, extra);
    try {
      apply(choice, time, extra);
    } finally {
      options.onDecision?.({
        ...extra,
        ...(withdrew ? { withdrew: true } : {}),
        choice,
        policyVersion: version,
        time,
        gpc: gpc(),
      });
    }
  }
  function sync(event: StorageEvent) {
    if (event.key === key || event.key === null) refresh();
  }
  function restore(event: PageTransitionEvent) {
    if (event.persisted) refresh();
  }
  refresh();
  window.addEventListener("storage", sync);
  window.addEventListener("pageshow", restore);
  return {
    purposes: Object.freeze(enabled),
    isMarketingLocked: gpc,
    hasChoice: () => decided,
    getPermissions: () => structuredClone(grants),
    getChoice: () => current,
    save,
    acceptAll: () =>
      save(
        {
          analytics: true,
          replay: true,
          preferences: true,
          marketing: true,
        },
        { permissions: Object.fromEntries(services.map((s) => [s.id, true])) },
      ),
    rejectAll: () => save(denied),
    reset() {
      if (disposed) return;
      if (options.volatile) return apply(denied);
      try {
        localStorage.removeItem(key);
      } catch {
        /* in-memory only */
      }
      apply(denied);
    },
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      clearTimeout(timer);
      listeners.clear();
      window.removeEventListener("storage", sync);
      window.removeEventListener("pageshow", restore);
      current = denied;
      decided = false;
      options.onChange(denied);
    },
  };
}
/** Start each enabled integration once. Abort pending imports and run cleanup on withdrawal. */
export function integrations(
  providers: {
    purpose: keyof Choice;
    vendor?: string;
    start: (signal: AbortSignal) => void;
  }[],
) {
  const active = new Map<(typeof providers)[number], AbortController>();
  return (choice: Choice, grants?: Readonly<Record<string, boolean>>) => {
    const allowed = (provider: (typeof providers)[number]) =>
      choice[provider.purpose] &&
      (provider.vendor
        ? grants?.[provider.vendor] !== false
        : !Object.values(grants ?? {}).includes(false));
    for (const [provider, controller] of active) {
      if (!allowed(provider)) {
        active.delete(provider);
        controller.abort();
      }
    }
    for (const provider of providers) {
      if (allowed(provider) && !active.has(provider)) {
        const controller = new AbortController();
        active.set(provider, controller);
        try {
          provider.start(controller.signal);
        } catch (error) {
          active.delete(provider);
          controller.abort();
          throw error;
        }
      }
    }
  };
}
