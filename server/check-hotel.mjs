// Dataguard CMP adapter (API & You, e.g. https://www.api-and-you.com/).
// Real clicks on the CMP's own controls only: never sets cookies, never calls
// CMP functions, never injects a choice. Every action is verified against the
// CMP's first-party consent cookie and its visible UI; anything missing,
// ambiguous or unverifiable returns false (fail closed).
//
// Contract (from the CMP's own script.min.js + templates/model.html):
//   banner  #dataguardBanner  -> #btnBannerRefuseAll #btnBannerCustomize #btnBannerAcceptAll
//   modal   #dataguardModal   -> #toggleAnalytics #toggleAds
//                                #btnModalRefuseAll #btnModalAcceptAll #btnModalSavePreferences
//   reopen  [data-dataguard='openModal'] (footer "Gestion des cookies")
//   saved   cookie dataguard_user_consent =
//           encodeURIComponent({"preferences":{"necessary":true,"analytics":b,"ads":b}})

const APPEAR = 6000; // GTM -> script -> JSON + template -> CSS can be slow
const STEP = 2500; // per-click cap (ms)
const SETTLE = 2000; // max wait for the cookie/UI to reflect a click
const EVIDENCE = 800; // minimum wait after a decision so evidence can land

const BANNER = "#dataguardBanner";
const MODAL = "#dataguardModal";
const B_REFUSE = "#btnBannerRefuseAll";
const B_CUSTOMIZE = "#btnBannerCustomize";
const B_ACCEPT = "#btnBannerAcceptAll";
const M_REFUSE = "#btnModalRefuseAll";
const M_ACCEPT = "#btnModalAcceptAll";
const M_SAVE = "#btnModalSavePreferences";
const T_ANALYTICS = "#toggleAnalytics";
const T_ADS = "#toggleAds";
const REOPEN = "[data-dataguard='openModal']";
const COOKIE = "dataguard_user_consent";
const MARKER =
  'html[data-dataguard-model], script[src*="assets-dataguard"][src*="/dist/script.min.js"]';

const OWN = `${BANNER}, ${MODAL}, #dataguardBackdrop`;
// Anything modal that is not the CMP's own UI, or an age/region gate.
const CONFLICT =
  'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"], ' +
  '[id*="age-gate" i], [class*="age-gate" i], [id*="agegate" i], [class*="agegate" i], ' +
  '[id*="age-verif" i], [class*="age-verif" i], [id*="ageverif" i], [class*="ageverif" i]';

const ACTIONS = ["accept", "reject", "reopen", "withdraw", "partial"];

async function shown(page, selector) {
  try {
    return (await page.locator(selector).filter({ visible: true }).count()) === 1;
  } catch {
    return false;
  }
}

async function waitShown(page, selector, ms) {
  try {
    await page.locator(selector).filter({ visible: true }).first()
      .waitFor({ state: "visible", timeout: ms });
    return shown(page, selector);
  } catch {
    return false;
  }
}

async function waitHidden(page, selector, ms) {
  try {
    await page.locator(selector).first().waitFor({ state: "hidden", timeout: ms });
    return true;
  } catch {
    return false;
  }
}

async function conflicting(page) {
  try {
    return await page.locator(CONFLICT).evaluateAll(
      (nodes, own) =>
        nodes.some((n) => n.getClientRects().length && !n.closest(own)),
      OWN,
    );
  } catch {
    return true;
  }
}

// A plain control owned by the CMP: no link, no form, nothing that submits
// or navigates. `scope` is the CMP container the control must sit in.
async function plain(target, scope, tags) {
  return target.evaluate(
    (n, [scope, tags]) =>
      tags.includes(n.tagName) &&
      !n.closest("a, form") &&
      !n.hasAttribute("form") &&
      !n.hasAttribute("formaction") &&
      !n.querySelector("a") &&
      (!scope || !!n.closest(scope)),
    [scope, tags],
  );
}

// One user click that must not navigate the top-level page.
async function clickInPlace(page, target) {
  const before = page.url().split("#")[0];
  let moved = false;
  const onNav = (frame) => {
    if (frame === page.mainFrame()) moved = true;
  };
  page.on("framenavigated", onNav);
  try {
    await target.click({ timeout: STEP, noWaitAfter: true });
    await page.waitForTimeout(150);
  } finally {
    page.off("framenavigated", onNav);
  }
  return !moved && page.url().split("#")[0] === before;
}

// Exactly one visible, enabled CMP button, clicked as a user would.
async function press(page, selector, scope = OWN, beforeFinal) {
  if (await conflicting(page)) return false;
  const target = page.locator(selector).filter({ visible: true });
  if ((await target.count()) !== 1) return false;
  if (!(await target.isEnabled())) return false;
  if (!(await plain(target, scope, ["BUTTON"]))) return false;
  await beforeFinal?.();
  return clickInPlace(page, target);
}

const settle = (page) => page.waitForTimeout(EVIDENCE);

async function hasCookie(page) {
  const jar = await page.context().cookies(page.url());
  return jar.some((c) => c.name === COOKIE);
}

// The CMP's saved choice, parsed strictly. null = absent or malformed.
async function saved(page) {
  const jar = await page.context().cookies(page.url());
  const hits = jar.filter((c) => c.name === COOKIE);
  if (hits.length !== 1) return null;
  try {
    const top = JSON.parse(decodeURIComponent(hits[0].value));
    if (!top || typeof top !== "object" || Array.isArray(top)) return null;
    if (Object.keys(top).join() !== "preferences") return null;
    const p = top.preferences;
    if (
      !p ||
      typeof p !== "object" ||
      Array.isArray(p) ||
      Object.keys(p).sort().join() !== "ads,analytics,necessary" ||
      p.necessary !== true ||
      typeof p.analytics !== "boolean" ||
      typeof p.ads !== "boolean"
    )
      return null;
    return { analytics: p.analytics, ads: p.ads };
  } catch {
    return null;
  }
}

async function expectSaved(page, want, onSaved) {
  const deadline = Date.now() + SETTLE;
  do {
    const s = await saved(page);
    if (s && s.analytics === want.analytics && s.ads === want.ads) {
      onSaved?.(s.analytics ? (s.ads ? "analytics-and-ads" : "analytics-only") : "necessary-only");
      return true;
    }
    await page.waitForTimeout(150);
  } while (Date.now() < deadline);
  return false;
}

// Banner and modal both gone after a decision.
async function closed(page) {
  return (await waitHidden(page, BANNER, SETTLE)) && (await waitHidden(page, MODAL, SETTLE));
}

async function marked(page) {
  try {
    return (await page.locator(MARKER).count()) > 0;
  } catch {
    return false;
  }
}

async function modalReady(page) {
  return (
    (await shown(page, MODAL)) &&
    (await shown(page, M_REFUSE)) &&
    (await shown(page, M_ACCEPT)) &&
    (await shown(page, M_SAVE))
  );
}

// The checkbox itself, or its <label for> when the switch is styled over.
async function setToggle(page, selector, want) {
  if (await conflicting(page)) return false;
  const box = page.locator(`${MODAL} input[type="checkbox"]${selector}`);
  if ((await box.count()) !== 1 || (await box.isDisabled())) return false;
  if (!(await plain(box, MODAL, ["INPUT"]))) return false;
  if ((await box.isChecked()) === want) return true;
  const label = page
    .locator(`${MODAL} label[for="${selector.slice(1)}"]`)
    .filter({ visible: true });
  let target;
  if (await box.isVisible()) target = box;
  else if ((await label.count()) === 1 && (await plain(label, MODAL, ["LABEL"]))) target = label;
  else return false;
  if (!(await clickInPlace(page, target))) return false;
  return (await box.isChecked()) === want;
}

// A fresh, anonymous first view: CMP present and its banner offering a
// direct refuse and accept.
export async function detectHotel(page) {
  try {
    if (!(await waitShown(page, BANNER, APPEAR))) return false;
    if (!(await marked(page))) return false;
    if (await conflicting(page)) return false;
    return (await shown(page, B_REFUSE)) && (await shown(page, B_ACCEPT));
  } catch {
    return false;
  }
}

// First decisions only: a stored (even malformed) choice is stale input.
async function decide(page, all, onSaved) {
  const want = { analytics: all, ads: all };
  if (await hasCookie(page)) return false;
  if (await shown(page, BANNER)) {
    if (!(await detectHotel(page))) return false;
    if (!(await press(page, all ? B_ACCEPT : B_REFUSE))) return false;
  } else if (await modalReady(page)) {
    if (!(await press(page, all ? M_ACCEPT : M_REFUSE))) return false;
  } else return false;
  await settle(page);
  return (await expectSaved(page, want, onSaved)) && (await closed(page));
}

async function reopen(page) {
  if (!(await marked(page))) return false;
  // Reopen only makes sense once a choice exists and the banner is gone.
  if (!(await saved(page)) || (await shown(page, BANNER))) return false;
  if (await modalReady(page)) return true;
  const links = page.locator(REOPEN).filter({ visible: true });
  if ((await links.count()) !== 1) return false;
  if (!(await press(page, REOPEN, null))) return false;
  if (!(await waitShown(page, MODAL, SETTLE))) return false;
  if (!(await modalReady(page))) return false;
  // The modal must reflect the stored choice it was reopened over.
  const s = await saved(page);
  const a = page.locator(T_ANALYTICS),
    d = page.locator(T_ADS);
  return (
    !!s &&
    (await a.count()) === 1 &&
    (await d.count()) === 1 &&
    (await a.isChecked()) === s.analytics &&
    (await d.isChecked()) === s.ads
  );
}

async function withdraw(page, onSaved, beforeFinal) {
  const before = await saved(page);
  // Withdrawal needs something to withdraw.
  if (!before || !(before.analytics || before.ads)) return false;
  if (!(await modalReady(page)) && !(await reopen(page))) return false;
  if (!(await press(page, M_REFUSE, OWN, beforeFinal))) return false;
  await settle(page);
  return (await expectSaved(page, { analytics: false, ads: false }, onSaved)) && (await closed(page));
}

// Grant analytics, refuse ads, through Customize + toggles + Save.
async function partial(page, onSaved) {
  if (await hasCookie(page)) return false;
  if (!(await modalReady(page))) {
    if (!(await detectHotel(page))) return false;
    if (!(await press(page, B_CUSTOMIZE))) return false;
    if (!(await waitShown(page, MODAL, SETTLE)) || !(await modalReady(page))) return false;
  }
  if (!(await setToggle(page, T_ANALYTICS, true))) return false;
  if (!(await setToggle(page, T_ADS, false))) return false;
  if (!(await press(page, M_SAVE))) return false;
  await settle(page);
  return (await expectSaved(page, { analytics: true, ads: false }, onSaved)) && (await closed(page));
}

export async function hotelAction(page, action, onSaved, beforeFinal) {
  if (!ACTIONS.includes(action)) return false;
  try {
    if (action === "accept") return await decide(page, true, onSaved);
    if (action === "reject") return await decide(page, false, onSaved);
    if (action === "reopen") return await reopen(page);
    if (action === "withdraw") return await withdraw(page, onSaved, beforeFinal);
    return await partial(page, onSaved);
  } catch {
    return false;
  }
}

// Re-read only the narrowly validated preference flags. A visible fresh
// prompt or an unrecognized cookie cannot establish a changed decision.
export async function hotelPersistence(page, choice) {
  if (!await marked(page) || await conflicting(page) || !await closed(page)) return null;
  const p = await saved(page);
  if (!p || !["all", "analytics-and-ads", "necessary-only", "analytics-only"].includes(choice)) return null;
  return p.analytics === (choice !== "necessary-only") &&
    p.ads === (choice === "analytics-and-ads" || choice === "all");
}
