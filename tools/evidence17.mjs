// Inspect only the two first-layer ConsentUI choices. Never return DOM values.
export async function dialogQA(dialog) {
  return dialog.evaluate((root) => {
    const actions = root.querySelector(".cu-actions");
    const reject = actions?.querySelector("button:first-child");
    const accept =
      actions?.querySelector("button.cu-accept") ??
      actions?.querySelector("button:nth-child(2)");
    function named(element) {
      const ids = element.getAttribute("aria-labelledby")?.trim();
      if (ids)
        return ids
          .split(/\s+/)
          .some((id) => document.getElementById(id)?.textContent.trim());
      return Boolean(
        element.getAttribute("aria-label")?.trim() ||
        (element.tagName === "BUTTON" && element.innerText.trim()),
      );
    }
    function usable(button) {
      if (
        !button ||
        button.matches(":disabled") ||
        button.tabIndex < 0 ||
        button.closest('[inert],[aria-hidden="true"],[aria-disabled="true"]') ||
        !button.checkVisibility({
          opacityProperty: true,
          visibilityProperty: true,
        })
      )
        return false;
      const rect = button.getBoundingClientRect();
      return (
        rect.width >= 24 &&
        rect.height >= 24 &&
        rect.right > 0 &&
        rect.bottom > 0 &&
        rect.left < innerWidth &&
        rect.top < innerHeight &&
        getComputedStyle(button).pointerEvents !== "none"
      );
    }
    const both = reject !== accept && usable(reject) && usable(accept);
    const accessible = both && named(root) && named(reject) && named(accept);
    if (!both) return { accessible: false, equalProminence: false };
    const a = getComputedStyle(accept),
      b = getComputedStyle(reject);
    const first = accept.getBoundingClientRect(),
      second = reject.getBoundingClientRect();
    const similar = (x, y) => Math.min(x, y) >= Math.max(x, y) * 0.9;
    const equalProminence =
      similar(first.width, second.width) &&
      similar(first.height, second.height) &&
      [
        "fontSize",
        "fontWeight",
        "backgroundColor",
        "color",
        "opacity",
        "backgroundImage",
      ].every((key) => a[key] === b[key]);
    return { accessible, equalProminence };
  });
}
