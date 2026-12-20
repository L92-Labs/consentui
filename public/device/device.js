// Device QA: real SDK, synthetic choices, local-only evidence. No network calls, no vendor scripts.
import { createConsent } from "/index.js";

const KEY = "consentui-device-qa";
const LOG = "consentui-device-qa-log";
const PENDING = "consentui-device-qa-reload";
const POLICY = "device-qa-1";
const PURPOSES = ["analytics", "replay", "preferences", "marketing"];
const RECIPES = [
  ["ga4", "Google Analytics 4", "ga-disable flag stays true until load; consent update to granted; denied + disable on withdrawal"],
  ["gtm", "Google Tag Manager", "consent default all denied before any tag; update + consentui_change event; all six denied on withdrawal"],
  ["posthog", "PostHog", "opt_in_capturing on grant; recording only with replay; stopSessionRecording + opt_out_capturing on withdrawal"],
  ["datadog", "Datadog RUM", "setTrackingConsent granted; replay follows replay purpose; not-granted on withdrawal"],
  ["sentry", "Sentry", "replay.start only with replay; replay.stop({flush:false}) then close() on withdrawal"],
  ["meta", "Meta Pixel", "fbq consent grant after load; fbq consent revoke on withdrawal"],
  ["clarity", "Microsoft Clarity", "consentv2 analytics/ad signals; both denied + consent(false) on withdrawal"],
  ["segment", "Segment", "load with categories; onCategories on change; reset() on withdrawal"],
  ["matomo", "Matomo", "requireConsent before tracker; setConsentGiven on grant; forgetConsentGiven on withdrawal"],
];
const $ = (s) => document.querySelector(s);
const form = $("#choice");
let consent;

const minute = () => new Date(Math.floor(Date.now() / 60000) * 60000).toISOString();
const readLog = () => { try { return JSON.parse(sessionStorage.getItem(LOG) ?? "[]"); } catch { return []; } };
const pick = (c) => Object.fromEntries(PURPOSES.map((p) => [p, Boolean(c[p])]));
const same = (a, b) => PURPOSES.every((p) => Boolean(a[p]) === Boolean(b[p]));

function stored() {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "null"); } catch { return "unreadable"; }
}
function record(id, pass, detail) {
  const log = readLog().filter((r) => r.id !== id);
  log.push({ id, pass, detail, at: minute() });
  sessionStorage.setItem(LOG, JSON.stringify(log));
  render();
}
function formChoice() {
  return Object.fromEntries(PURPOSES.map((p) => [p, form.elements[p].checked]));
}
function device() {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? "ios"
    : /Android/.test(ua) ? "android" : "other";
  const browser = /EdgA?\//.test(ua) ? "edge" : /FxiOS|Firefox\//.test(ua) ? "firefox"
    : /SamsungBrowser/.test(ua) ? "samsung" : /CriOS|Chrome\//.test(ua) ? "chrome"
    : /Safari\//.test(ua) ? "safari" : "other";
  return { os, browser, touch: navigator.maxTouchPoints > 0, standalone: matchMedia("(display-mode: standalone)").matches };
}
function evidence() {
  return {
    kind: "consentui-device-qa", version: 1, generatedAt: minute(), policyVersion: POLICY,
    device: device(), choice: pick(consent.getChoice()), hasChoice: consent.hasChoice(),
    checks: readLog(),
    vendors: RECIPES.map(([id]) => ({ id, checkedOnStaging: $(`#v-${id}`).checked })),
    note: "Synthetic choices only. Vendor ticks are self-reported; no live vendor validation ran on this page.",
  };
}
function render() {
  const c = consent.getChoice();
  const s = stored();
  $("#state").innerHTML = "";
  const rows = [["Decided", consent.hasChoice() ? "yes" : "no"], ...PURPOSES.map((p) => [p, c[p] ? "granted" : "denied"]),
    ["Stored", s ? "yes" : "no"]];
  for (const [k, v] of rows) $("#state").append(Object.assign(document.createElement("dt"), { textContent: k }),
    Object.assign(document.createElement("dd"), { textContent: v }));
  $("#results").innerHTML = "";
  for (const r of readLog()) {
    const li = Object.assign(document.createElement("li"), { className: r.pass ? "pass" : "fail",
      textContent: `${r.id}: ${r.pass ? "PASS" : "FAIL"} — ${r.detail}` });
    li.dataset.id = r.id;
    $("#results").append(li);
  }
  $("#preview").textContent = JSON.stringify(evidence(), null, 2);
}

function testPersist() {
  const want = { analytics: true, replay: false, preferences: true, marketing: false };
  consent.save(want);
  const s = stored();
  const ok = consent.hasChoice() && same(consent.getChoice(), want) && s && s.version === POLICY && same(s.choice ?? s, want);
  record("persist", Boolean(ok), ok ? "choice saved and read back from storage" : `stored=${JSON.stringify(s)}`);
  return Boolean(ok);
}
function testReload() {
  const want = { analytics: false, replay: true, preferences: false, marketing: true };
  consent.save(want);
  sessionStorage.setItem(PENDING, JSON.stringify(want));
  location.reload();
}
function finishReload() {
  const raw = sessionStorage.getItem(PENDING);
  if (!raw) return;
  sessionStorage.removeItem(PENDING);
  const want = JSON.parse(raw);
  const ok = consent.hasChoice() && same(consent.getChoice(), want);
  record("reload", ok, ok ? "choice restored by a fresh SDK instance after reload" : "choice lost or changed after reload");
}
function testRevoke() {
  if (!consent.hasChoice()) consent.acceptAll();
  consent.reset();
  const c = consent.getChoice();
  const ok = !consent.hasChoice() && PURPOSES.every((p) => !c[p]) && stored() === null;
  record("revoke", ok, ok ? "withdrawal cleared storage and denied every purpose" : "purposes or storage remained after revoke");
  return ok;
}

function boot() {
  consent = createConsent({ policyVersion: POLICY, storageKey: KEY, purposes: PURPOSES, onChange: () => consent && render() });
  const d = device();
  $("#env").textContent = `SDK loaded · ${d.os} / ${d.browser}${d.standalone ? " · standalone" : ""}`;
  for (const p of PURPOSES) form.elements[p].checked = consent.getChoice()[p];
  const list = $("#vendors");
  for (const [id, name, what] of RECIPES) {
    const li = document.createElement("li");
    li.innerHTML = `<label><input type="checkbox" id="v-${id}"> <span></span></label><small></small>`;
    li.querySelector("span").textContent = name;
    li.querySelector("small").textContent = what;
    li.querySelector("input").addEventListener("change", render);
    list.append(li);
  }
  form.addEventListener("submit", (e) => { e.preventDefault(); consent.save(formChoice()); render(); });
  form.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "accept") consent.acceptAll();
    if (act === "reject") consent.rejectAll();
    if (act) for (const p of PURPOSES) form.elements[p].checked = consent.getChoice()[p];
  });
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-test]")?.dataset.test;
    if (t === "persist") testPersist();
    if (t === "revoke") testRevoke();
    if (t === "reload") testReload();
    if (t === "all") { testPersist(); testRevoke(); testReload(); }
  });
  $("#download").addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(evidence(), null, 2)], { type: "application/json" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `consentui-device-${d.os}-${d.browser}.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  $("#clear").addEventListener("click", () => { consent.reset(); sessionStorage.removeItem(LOG); render(); });
  finishReload();
  render();
}
try { boot(); } catch (err) { $("#env").textContent = `SDK failed to start: ${err.message}`; }
