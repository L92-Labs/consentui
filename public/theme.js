// Applies the saved or system theme before the dashboard renders.
// Classic script: runs synchronously at the start of <body> to avoid a flash.
(() => {
  let saved = null;
  try {
    saved = localStorage.getItem("consentui-theme");
  } catch {}
  const dark =
    saved === "dark" ||
    (saved !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.body.classList.toggle("night", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
})();
