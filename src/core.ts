export const purposes = [
  "analytics",
  "replay",
  "preferences",
  "marketing",
] as const;
export type Purpose = (typeof purposes)[number];
export type Choice = Readonly<Record<Purpose, boolean>>;
export type Decision = {
  choice: Choice;
  policyVersion: string;
  time: number;
  gpc: boolean;
};
export type ConsentOptions = {
  gpcSignal?: boolean;
  policyVersion: string;
  storageKey?: string;
  purposes?: readonly Purpose[];
  expiresInDays?: number;
  onDecision?: (decision: Decision) => void;
  onChange: (choice: Choice) => void;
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
  function apply(choice: Choice, time?: number) {
    if (disposed) return;
    clearTimeout(timer);
    decided = time !== undefined;
    current = choice;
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
      options.onChange(current);
    }
  }
  function refresh() {
    let saved;
    try {
      saved = JSON.parse(localStorage.getItem(key) ?? "null");
    } catch {
      /* unavailable */
    }
    if (
      saved?.version === version &&
      saved.scope === scope &&
      Number.isSafeInteger(saved.time) &&
      saved.time <= Date.now() &&
      saved.time + lifetime > Date.now() &&
      purposes.every((p) => typeof saved[p] === "boolean")
    ) {
      const choice = normalize(saved);
      if (saved.marketing && !choice.marketing) persist(choice, saved.time);
      apply(choice, saved.time);
    } else apply(denied);
  }
  function persist(choice: Choice, time: number) {
    try {
      localStorage.setItem(
        key,
        JSON.stringify({ version, scope, time, ...choice }),
      );
    } catch {
      try {
        localStorage.removeItem(key);
      } catch {
        /* in-memory only */
      }
    }
  }
  function save(input: Partial<Choice>) {
    if (disposed) return;
    const choice = normalize(input);
    const time = Date.now();
    persist(choice, time);
    try {
      apply(choice, time);
    } finally {
      options.onDecision?.({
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
    getChoice: () => current,
    save,
    acceptAll: () =>
      save({
        analytics: true,
        replay: true,
        preferences: true,
        marketing: true,
      }),
    rejectAll: () => save(denied),
    reset() {
      if (disposed) return;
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
    start: (signal: AbortSignal) => void;
  }[],
) {
  const active = new Map<(typeof providers)[number], AbortController>();
  return (choice: Choice) => {
    for (const [provider, controller] of active) {
      if (!choice[provider.purpose]) {
        active.delete(provider);
        controller.abort();
      }
    }
    for (const provider of providers) {
      if (choice[provider.purpose] && !active.has(provider)) {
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
