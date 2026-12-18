import { mountConsent, resolveLocale } from "./index.js";
export async function connect(project, onChange, onError = console.error) {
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
  let queue = Promise.resolve();
  return mountConsent({
    ...config,
    locale,
    storageKey: "consentui-" + project,
    onChange,
    onDecision(decision) {
      const decisionId = crypto.randomUUID();
      queue = queue
        .then(() =>
          send({
            method: "POST",
            keepalive: true,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...decision, decisionId, locale }),
          }),
        )
        .then((receipt) =>
          window.dispatchEvent(
            new CustomEvent("consentui:receipt", { detail: receipt }),
          ),
        )
        .catch(onError);
    },
  });
}
