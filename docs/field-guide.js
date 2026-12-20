// Field guide chrome: chapter search, phone chapter picker, quickstart tabs + copy.
// External file (CSP-safe). Theme toggling stays in theme.js (#theme).
(() => {
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  function filter(query) {
    const q = query.trim().toLowerCase();
    const matches = new Set();
    for (const link of $$(".fg-rail [data-chapter]")) {
      const hit =
        !q ||
        link.textContent.toLowerCase().includes(q) ||
        (link.dataset.keywords || "").includes(q);
      link.hidden = !hit;
      if (hit) matches.add(link.getAttribute("href"));
    }
    for (const cap of $$(".fg-rail .fg-cap")) {
      let next = cap.nextElementSibling;
      let any = false;
      while (next && !next.classList.contains("fg-cap")) {
        if (next.matches("[data-chapter]") && !next.hidden) any = true;
        next = next.nextElementSibling;
      }
      cap.hidden = !any;
    }
    const empty = document.querySelector(".fg-empty");
    if (empty) empty.hidden = matches.size > 0;
    for (const option of $$(".fg-smallnav option[data-chapter]")) {
      option.hidden = !matches.has(option.value);
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    // Self-hosted installs must copy their own workspace origin.
    const workspace = document.body.dataset.workspace || location.origin;
    for (const code of $$(".fg-code code")) {
      code.textContent = code.textContent.replaceAll(
        "https://consentui-beta.loiu92.workers.dev",
        workspace,
      );
    }
    const inputs = $$(".fg-search input");
    for (const input of inputs) {
      input.addEventListener("input", () => {
        for (const other of inputs)
          if (other !== input) other.value = input.value;
        filter(input.value);
      });
      input.addEventListener("keydown", (e) => {
        if (e.isComposing) return;
        if (e.key === "Enter") {
          const first = $$(".fg-rail [data-chapter]").find((a) => !a.hidden);
          if (first) location.href = first.href;
        }
        if (e.key === "Escape") {
          for (const other of inputs) other.value = "";
          filter("");
          input.blur();
        }
      });
    }

    document.addEventListener("keydown", (e) => {
      if (e.isComposing || e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey)
        return;
      const t = e.target;
      if (t.closest && t.closest("input,textarea,select,[contenteditable]"))
        return;
      const visible = inputs.find((i) => i.offsetParent !== null);
      if (!visible) return;
      e.preventDefault();
      visible.focus();
    });

    const picker = document.querySelector(".fg-smallnav select");
    if (picker)
      picker.addEventListener("change", () => (location.href = picker.value));

    for (const box of $$(".fg-code")) {
      const tabs = $$("[data-code]", box);
      const panes = $$("pre", box);
      for (const tab of tabs) {
        tab.addEventListener("click", () => {
          for (const t of tabs)
            t.setAttribute("aria-pressed", String(t === tab));
          for (const p of panes) p.hidden = p.dataset.pane !== tab.dataset.code;
        });
      }
      const copy = box.querySelector(".fg-copy");
      if (copy) {
        copy.addEventListener("click", async () => {
          const pane = panes.find((p) => !p.hidden);
          if (!pane) return;
          try {
            await navigator.clipboard.writeText(pane.textContent);
            copy.textContent = "Copied";
          } catch {
            const range = document.createRange();
            range.selectNodeContents(pane);
            getSelection().removeAllRanges();
            getSelection().addRange(range);
            copy.textContent = "Selected";
          }
          setTimeout(() => (copy.textContent = "Copy"), 1600);
        });
      }
    }
  });
})();
