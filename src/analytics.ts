import type { Choice } from "./index.js";

type PostHogClient = {
  opt_in_capturing(): void;
  opt_out_capturing(): void;
  startSessionRecording(): void;
  stopSessionRecording(): void;
};
type Providers = {
  /** Return an initializer, so a late import cannot initialize after withdrawal. */
  posthog?: () => Promise<() => PostHogClient>;
  ga4?: { measurementId: string; start: () => void; clear: () => void };
  onError: (error: unknown) => void;
};

/** Bind a single PostHog client and GA4 property to the same analytics purpose.
 * PostHog replay requires BOTH permissions. Initialize recording disabled.
 */
export function analyticsConsent({ posthog, ga4, onError }: Providers) {
  let client: PostHogClient | undefined;
  let generation = 0;
  let enabled: boolean | undefined;
  let recording = false;
  let desiredReplay = false;
  function attempt(action: () => void) {
    try {
      action();
    } catch (error) {
      onError(error);
    }
  }
  function updateRecording() {
    if (!client || recording === desiredReplay) return;
    if (desiredReplay) client.startSessionRecording();
    else client.stopSessionRecording();
    recording = desiredReplay;
  }
  return (choice: Choice) => {
    desiredReplay = choice.analytics && choice.replay;
    if (enabled === choice.analytics) {
      attempt(updateRecording);
      return;
    }
    const token = ++generation;
    enabled = choice.analytics;
    if (ga4) {
      Object.assign(window, { ["ga-disable-" + ga4.measurementId]: !enabled });
      attempt(enabled ? ga4.start : ga4.clear);
    }
    if (!enabled) {
      attempt(updateRecording);
      attempt(() => client?.opt_out_capturing());
      return;
    }
    if (posthog) {
      void (async () => {
        if (!client) {
          const initialize = await posthog();
          if (token !== generation) return;
          client = initialize();
        }
        client.opt_in_capturing();
        updateRecording();
      })().catch(onError);
    }
  };
}
