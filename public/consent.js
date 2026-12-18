(() => {
  const script = document.currentScript;
  if (window.ConsentUI?.ready) return;
  const { project, tags, shareDomain } = script.dataset;
  const url = (file) => new URL(file, script.src).href;
  const ready = (async () => {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = url("./style.css");
    document.head.append(css);
    const [{ connect }, { consentTags }, { center }] = await Promise.all(
      ["client", "tags", "center"].map((k) => import(url("./" + k + ".js"))),
    );
    if (document.readyState === "loading")
      await new Promise((resolve) =>
        document.addEventListener("DOMContentLoaded", resolve, { once: true }),
      );
    const config = tags ? JSON.parse(decodeURIComponent(tags)) : {};
    const preview = location.hash === "#consentui-preview=" + project;
    const start = preview ? () => {} : consentTags(config);
    let notice;
    const instance = await connect(
      project,
      (choice, permissions) => {
        if (preview) return;
        start(choice, permissions);
        const safe = { ...choice };
        for (const [id, allowed] of Object.entries(permissions || {}))
          if (!allowed) {
            if (id === "meta") safe.marketing = false;
            else safe.analytics = safe.replay = false;
          }
        window.dispatchEvent(
          new CustomEvent("consentui:change", { detail: Object.freeze(safe) }),
        );
        window.dispatchEvent(
          new CustomEvent("consentui:permissions", {
            detail: permissions || {},
          }),
        );
      },
      console.error,
      { preview, shareDomain, onConfig: (value) => (notice = value) },
    );
    if (!preview) center(project, instance, notice, config);
    return instance;
  })();
  window.ConsentUI = {
    ready,
    open: async () => (await ready).open(),
    destroy: async () => (await ready).destroy(),
  };
  ready.catch((error) =>
    window.dispatchEvent(new CustomEvent("consentui:error", { detail: error })),
  );
})();
