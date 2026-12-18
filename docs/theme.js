// Run before first paint. A saved choice takes precedence over the OS setting.
(() => {
  const root = document.documentElement;
  const system = matchMedia("(prefers-color-scheme: dark)");
  let saved;
  try {
    saved = localStorage.getItem("consentui-theme");
  } catch {}

  function apply() {
    const dark = saved ? saved === "dark" : system.matches;
    root.classList.toggle("night", dark);
    const button = document.getElementById("theme");
    if (!button) return;
    button.title = dark ? "Light mode" : "Dark mode";
    button.setAttribute("aria-label", button.title);
    root.dispatchEvent(new Event("themechange"));
  }

  apply();
  system.addEventListener("change", apply);
  document.addEventListener("DOMContentLoaded", () => {
    apply();
    document.getElementById("theme").onclick = () => {
      saved = root.classList.contains("night") ? "light" : "dark";
      try {
        localStorage.setItem("consentui-theme", saved);
      } catch {}
      apply();
    };
  });
})();
