const byId = (id) => document.getElementById(id);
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
byId("retry").onclick = () => {
  void check();
  void regionalChecks();
};
check();

async function regionalChecks() {
  const panel = byId("regions");
  if (!panel) return;
  try {
    const response = await fetch("/api/regions", {
      credentials: "omit",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return;
    const results = await response.json();
    if (!Array.isArray(results) || !results.length) return;
    for (const row of panel.querySelectorAll("[data-result]")) row.remove();
    for (const { name, data, updated, attempted } of results) {
      const p = document.createElement("p");
      p.dataset.result = "";
      const state =
        !updated || updated < attempted
          ? "Pending or unavailable"
          : Date.now() - updated > 12 * 3600000
            ? "Overdue"
            : data?.state === "pass"
              ? "Passed"
              : "Needs review";
      p.textContent = [
        { EU: "Europe", ASIA: "Asia", US: "United States" }[name],
        data?.location || "Unknown",
        state,
        updated ? new Date(updated).toLocaleString() : "",
      ]
        .filter(Boolean)
        .join(" · ");
      panel.append(p);
    }
    panel.hidden = false;
  } catch {}
}
void regionalChecks();
