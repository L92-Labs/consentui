import { mountConsent, resolveLocale } from "./visitor.js";
export async function connect(
  project,
  onChange,
  onError = console.error,
  options = {},
) {
  if (!/^[a-f0-9-]{36}$/.test(project)) throw Error("Invalid project ID");
  const endpoint = new URL("/api/public/" + project, import.meta.url);
  const send = async (init = {}) => {
    for (let attempt = 0; ; attempt++) {
      let response;
      try {
        response = await fetch(endpoint, {
          ...init,
          credentials: "omit",
          referrerPolicy: "no-referrer",
          cache: "no-store",
          signal: AbortSignal.timeout(6000),
        });
        if (response.ok) return await response.json();
      } catch (error) {
        if (attempt >= 2) throw error;
      }
      if (response && (attempt >= 2 || response.status < 500))
        throw Error("ConsentUI request failed (" + response.status + ")");
      await new Promise((resolve) => setTimeout(resolve, 250 * 4 ** attempt));
    }
  };
  const config = await send();
  const locale = resolveLocale(config.locale);
  const variant = config.experiment
    ? crypto.getRandomValues(new Uint8Array(1))[0] < 128
      ? "bar"
      : "panel"
    : undefined;
  if (variant)
    config.brand = {
      accent: "#12634b",
      radius: 16,
      font: "system",
      ...config.brand,
      layout: variant,
    };
  options.onConfig?.(config);
  const storageKey = "consentui-" + project;
  const domain = options.shareDomain;
  const shared =
    !options.preview &&
    domain &&
    location.protocol === "https:" &&
    /^[a-z0-9.-]+$/.test(domain) &&
    (location.hostname === domain || location.hostname.endsWith("." + domain));
  let memoryTime;
  const invalidate = () => {
    if (!shared) return false;
    try {
      const revoked = Number(
        document.cookie.match(/(?:^|; )__Secure-cu-revoke=(\d+)/)?.[1],
      );
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (memoryTime <= revoked) {
        memoryTime = undefined;
        return true;
      }
      if (
        saved?.time <= revoked &&
        (saved.analytics ||
          saved.replay ||
          saved.preferences ||
          saved.marketing)
      ) {
        localStorage.removeItem(storageKey);
        return true;
      }
    } catch {
      return true;
    }
    return false;
  };
  invalidate();
  let awaiting = false;
  function count(noticeEvent, choice) {
    // Count once per displayed initial prompt. Never retry unkeyed counters.
    void fetch(endpoint, {
      method: "POST",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        policyVersion: config.policyVersion,
        noticeEvent,
        variant,
        answer:
          variant && choice
            ? Object.values(choice).some(Boolean)
              ? "granted"
              : "refused"
            : undefined,
      }),
    }).catch(() => {});
  }
  const instance = mountConsent({
    ...config,
    locale,
    messages: config.copy?.[locale],
    storageKey,
    volatile: options.preview,

    onChange,
    onDecision(decision) {
      if (options.preview) return;
      if (awaiting) {
        awaiting = false;
        count("answered", decision.choice);
      }
      const device = config.reportDevice
        ? innerWidth < 600
          ? "Mobile"
          : innerWidth < 1024
            ? "Tablet"
            : "Desktop"
        : undefined;
      memoryTime = decision.time;
      if (
        shared &&
        (config.purposes.some((p) => !decision.choice[p]) ||
          Object.values(decision.permissions || {}).includes(false))
      )
        try {
          document.cookie =
            "__Secure-cu-revoke=" +
            (decision.time - 1) +
            "; Domain=" +
            domain +
            "; Max-Age=31536000; Path=/; Secure; SameSite=Lax";
        } catch {}
      const decisionId = crypto.randomUUID();
      // Start keepalive immediately. A slow grant must not block a later withdrawal.
      void send({
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...decision,
          decisionId,
          locale,
          variant,
          device,
        }),
      })
        .then((receipt) =>
          window.dispatchEvent(
            new CustomEvent("consentui:receipt", { detail: receipt }),
          ),
        )
        .catch(onError);
    },
  });
  if (config.reportFunnel && !options.preview && !instance.hasChoice()) {
    awaiting = true;
    count("shown");
  }
  if (shared) {
    const check = () => {
      if (invalidate()) instance.reset();
    };
    window.addEventListener("focus", check);
    window.addEventListener("pageshow", check);
    const destroy = instance.destroy;
    instance.destroy = () => {
      window.removeEventListener("focus", check);
      window.removeEventListener("pageshow", check);
      destroy();
    };
  }
  return instance;
}
