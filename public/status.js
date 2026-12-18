const byId = (id) => document.getElementById(id);
const night = byId("night");
const scheme = matchMedia("(prefers-color-scheme: dark)");
function theme(dark) {
  document.body.classList.toggle("night", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
  night.setAttribute("aria-pressed", String(dark));
  night.title = dark ? "Switch to light theme" : "Switch to dark theme";
}
theme(document.body.classList.contains("night"));
night.onclick = () => {
  const dark = !document.body.classList.contains("night");
  theme(dark);
  try {
    localStorage.setItem("consentui-theme", dark ? "dark" : "light");
  } catch {}
};
scheme.addEventListener("change", ({ matches }) => {
  try {
    if (localStorage.getItem("consentui-theme")) return;
  } catch {}
  theme(matches);
});

function show(state, title, description) {
  byId("readiness").dataset.state = state;
  byId("state").textContent = title;
  byId("summary").textContent = description;
}

async function check() {
  byId("retry").disabled = true;
  show("checking", "Checking service…", "Waiting for the readiness check.");
  try {
    const response = await fetch("/api/health", {
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    const result = await response.json();
    if (response.ok && result.status === "ready") {
      show(
        "ready",
        "Operational",
        "API" +
          (result.version ? " v" + result.version : "") +
          " passed the database and receipt signing checks.",
      );
    } else if (result.status === "unavailable") {
      show(
        "unknown",
        "Service unavailable",
        "The API reported a failed readiness check. Try again in a few minutes.",
      );
    } else throw Error();
  } catch {
    show(
      "unknown",
      "Status unknown",
      "Could not reach the readiness service. Check your connection and try again.",
    );
  } finally {
    const now = new Date();
    byId("checked").dateTime = now.toISOString();
    byId("checked").textContent =
      "Checked " +
      now.toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "medium",
      });
    byId("retry").disabled = false;
  }
}
byId("retry").onclick = check;
check();
