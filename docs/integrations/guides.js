const snippets = [...document.querySelectorAll("figure code")];
const originals = snippets.map((code) => code.textContent);
const input = document.querySelector("article input");
if (input) {
  input.parentElement.hidden = false;
  input.addEventListener("input", () => {
    const uuid = input.value.trim();
    const valid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(uuid);
    snippets.forEach((code, i) => {
      code.textContent = valid
        ? originals[i].replaceAll("YOUR_PROJECT_UUID", uuid.toLowerCase())
        : originals[i];
    });
    const invalid = Boolean(uuid && !valid);
    input.setAttribute("aria-invalid", String(invalid));
    input.nextElementSibling.textContent = invalid
      ? "Check the UUID format."
      : valid
        ? "Example updated."
        : "";
  });
}
for (const code of snippets) {
  const button = code.closest("figure").querySelector("button");
  if (!navigator.clipboard?.writeText) continue;
  button.hidden = false;
  button.setAttribute("aria-live", "polite");
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(code.textContent);
      button.textContent = "Copied";
    } catch {
      button.textContent = "Select code to copy";
      code.parentElement.focus();
    }
    setTimeout(() => (button.textContent = "Copy code"), 2500);
  };
}
