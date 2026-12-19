// Shared by the workspace and status page. Apply before first paint.
(() => {
  const system = matchMedia("(prefers-color-scheme: dark)");
  let saved;
  try {
    saved = localStorage.getItem("consentui-theme");
  } catch {}
  function apply() {
    const dark = saved === "dark" || (saved !== "light" && system.matches);
    document.body.classList.toggle("night", dark);
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
    const button = document.getElementById("night");
    if (!button) return;
    button.setAttribute("aria-pressed", String(dark));
    button.title = dark ? "Switch to light theme" : "Switch to dark theme";
  }
  apply();
  system.addEventListener("change", apply);
  document.addEventListener("DOMContentLoaded", () => {
    apply();
    const toggle = document.getElementById("night");
    if (!toggle) return;
    toggle.onclick = () => {
      saved = document.body.classList.contains("night") ? "light" : "dark";
      try {
        localStorage.setItem("consentui-theme", saved);
      } catch {}
      apply();
    };
  });
})();
