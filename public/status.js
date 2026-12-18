async function check() {
  const button = document.querySelector("#retry");
  button.disabled = true;
  let message = "Could not verify service readiness";
  try {
    const r = await fetch("/api/health", {
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    const result = await r.json();
    if (r.ok && result.status === "ready")
      message = "Operational · v" + result.version;
  } catch {}
  document.querySelector("#state").textContent = message;
  document.querySelector("#checked").textContent =
    "Last checked " + new Date().toLocaleString();
  button.disabled = false;
}
document.querySelector("#retry").onclick = check;
check();
