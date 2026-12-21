// Partial consent for the isolated replay: grant analytics, refuse every other
// optional purpose, through the CMP's own controls. Only structural, CMP-owned
// selectors are used (no text matching), so translated and mobile banners take
// the same path. Anything unsupported, ambiguous or unverifiable returns false.

const STEP = 1500; // per-action cap (ms)
const SETTLE = 800; // wait after save so evidence reflects the new state
const APPEAR = 3000; // how long a banner may take to mount

const PURPOSES = ["analytics", "replay", "preferences", "marketing"];

const CUI = ".consentui";
const CUI_EDIT =
  ".cu-actions:not(:has(.cu-accept)) > button:nth-child(3),.cu-actions:has(.cu-accept) > button:nth-child(2)";
const CUI_SAVE = ".cu-actions > button:nth-child(4)";

const CB = "#CybotCookiebotDialog";
const CB_LEVEL = "#CybotCookiebotDialogBodyLevelButton";
const CB_CATEGORIES = ["Statistics", "Preferences", "Marketing"];
const CB_CUSTOMIZE = "#CybotCookiebotDialogBodyLevelButtonCustomize";
const CB_SAVE = "#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowallSelection";

// CookieYes and Complianz: fixed category ids, verified through the CMP's own
// consent cookie, which states each category explicitly.
const CKY = ".cky-consent-container,.cky-preference-center,.cky-modal";
const CKY_CUSTOMIZE = ".cky-consent-container .cky-btn-customize";
const CKY_SAVE = ".cky-preference-center .cky-btn-preferences,.cky-modal .cky-btn-preferences";
const CKY_CATS = { analytics: true, advertisement: false, functional: false, performance: false };
const CMPLZ = ".cmplz-cookiebanner";
const CMPLZ_VIEW = ".cmplz-cookiebanner .cmplz-view-preferences";
const CMPLZ_SAVE = ".cmplz-cookiebanner .cmplz-save-preferences";
const CMPLZ_CATS = { statistics: true, preferences: false, marketing: false };

const sleep = (page, ms) => page.waitForTimeout(ms);
const attr = (v) => JSON.stringify(String(v));

async function visible(locator) {
  const all = locator.filter({ visible: true });
  return { all, count: await all.count() };
}

// Refuses anything inside a link or form, and non-button/checkbox targets.
async function safe(locator) {
  return locator.evaluate((e) => {
    if (e.closest("a,form,[role=link]")) return false;
    if (e.tagName === "BUTTON") return !e.form;
    return e.tagName === "INPUT" && e.type === "checkbox";
  });
}

async function press(locator) {
  if (!(await safe(locator))) return false;
  await locator.click({ timeout: STEP });
  return true;
}

async function setBox(locator, want) {
  if (!(await safe(locator))) return false;
  const state = await locator.evaluate((e) => ({ on: e.checked, off: e.disabled }));
  if (state.on === want) return true;
  if (state.off) return false;
  await locator.setChecked(want, { timeout: STEP });
  return (await locator.isChecked()) === want;
}

async function detect(page) {
  const end = Date.now() + APPEAR;
  for (;;) {
    const roots = await page.locator(`${CUI}:has(> dialog)`).count();
    const cb = (await visible(page.locator(CB))).count;
    const cky = (await visible(page.locator(CKY))).count;
    const cmplz = (await visible(page.locator(CMPLZ))).count;
    if (roots > 1 || cb > 1 || cmplz > 1) return null;
    const open = (await visible(page.locator(`${CUI} > dialog[open]`))).count;
    const kinds = [open && "consentui", cb && "cookiebot", cky && "cookieyes", cmplz && "complianz"].filter(Boolean);
    if (kinds.length > 1) return null;
    if (kinds.length) return kinds[0];
    if (Date.now() >= end) {
      // Choice already stored: only the launcher shows.
      const launcher = (await visible(page.locator(`${CUI}:has(> dialog) > button`))).count;
      return roots === 1 && launcher === 1 ? "consentui" : null;
    }
    await sleep(page, 250);
  }
}

async function consentui(page) {
  const root = page.locator(`${CUI}:has(> dialog)`).first();
  const dialog = root.locator(":scope > dialog");
  if (!(await dialog.evaluate((d) => d.open))) {
    // Choice already stored: the launcher reopens straight into customize.
    const launcher = root.locator(":scope > button").first();
    if (!(await launcher.isVisible()) || !(await press(launcher))) return false;
    await sleep(page, 200);
  }
  const fields = dialog.locator(".cu-fields");
  if (!(await fields.isVisible())) {
    const edit = dialog.locator(CUI_EDIT);
    if ((await edit.count()) !== 1 || !(await edit.isVisible())) return false;
    if (await edit.evaluate((e) => e.classList.contains("cu-cancel"))) return false;
    if (!(await press(edit))) return false;
    await fields.waitFor({ state: "visible", timeout: STEP });
  }

  const boxes = await dialog.evaluate((d) =>
    [...d.querySelectorAll("input")].map((i) => ({
      name: i.name,
      type: i.type,
      inFields: !!i.closest(".cu-fields"),
      label: (i.closest("label")?.textContent ?? "").trim(),
    })),
  );
  if (boxes.some((b) => b.type !== "checkbox" || !b.name)) return false;
  const purposes = boxes.filter((b) => b.inFields);
  if (purposes.some((b) => !PURPOSES.includes(b.name))) return false;
  const analytics = purposes.filter((b) => b.name === "analytics");
  if (analytics.length !== 1 || purposes.length < 2) return false;
  // Confirming an age is a factual claim the replay cannot make.
  if (boxes.some((b) => b.name === "ageConfirmed")) return false;

  // Vendor grants follow their purpose; label is "<id> · <purpose copy> · <basis>".
  const grants = new Set();
  const want = new Map();
  for (const b of boxes) {
    if (b.inFields) want.set(b.name, b.name === "analytics");
    else if (b.name.startsWith("vendor-")) {
      const purpose = b.label.split(" · ")[1];
      const id = b.name.slice(7);
      const on = purpose !== undefined && purpose === analytics[0].label;
      if (on) grants.add(id);
      want.set(b.name, on);
    } else if (!b.name.startsWith("transfer-")) return false;
  }
  for (const b of boxes)
    if (b.name.startsWith("transfer-")) want.set(b.name, grants.has(b.name.slice(9)));

  for (const [name, on] of want) {
    const box = dialog.locator(`input[name=${attr(name)}]`);
    if ((await box.count()) !== 1 || !(await setBox(box, on))) return false;
  }

  const save = dialog.locator(CUI_SAVE);
  if ((await save.count()) !== 1 || !(await save.isVisible())) return false;
  if (await save.evaluate((e) => e.matches(".cu-cancel,.cu-accept"))) return false;
  if (!(await press(save))) return false;
  await sleep(page, SETTLE);

  if (await dialog.evaluate((d) => d.open)) return false;
  for (const [name, on] of want) {
    const box = dialog.locator(`input[name=${attr(name)}]`);
    if ((await box.isChecked()) !== on) return false;
  }
  return true;
}

async function cookiebotBoxes(page) {
  const found = {};
  for (const cat of CB_CATEGORIES) {
    const loc = page.locator(`${CB_LEVEL}${cat}Inline,${CB_LEVEL}${cat}`);
    found[cat] = await visible(loc);
  }
  return found;
}

async function cookiebot(page) {
  let boxes = await cookiebotBoxes(page);
  if (!boxes.Statistics.count) {
    const customize = await visible(page.locator(CB_CUSTOMIZE));
    if (customize.count !== 1 || !(await press(customize.all))) return false;
    await sleep(page, 500);
    boxes = await cookiebotBoxes(page);
  }
  const others = CB_CATEGORIES.slice(1).filter((c) => boxes[c].count);
  if (!boxes.Statistics.count || !others.length) return false;
  for (const cat of CB_CATEGORIES) {
    const { all, count } = boxes[cat];
    for (let i = 0; i < count; i++)
      if (!(await setBox(all.nth(i), cat === "Statistics"))) return false;
  }
  const save = await visible(page.locator(CB_SAVE));
  if (save.count !== 1 || !(await press(save.all))) return false;
  await sleep(page, SETTLE);
  if (await page.locator(CB).isVisible()) return false;
  const consent = await page.evaluate(() => {
    const c = globalThis.Cookiebot?.consent;
    return c && { s: c.statistics, p: c.preferences, m: c.marketing };
  });
  return !!consent && consent.s === true && consent.p !== true && consent.m !== true;
}

async function cookieValue(page, name) {
  const all = await page.context().cookies(page.url());
  const hit = all.filter((c) => c.name === name);
  return hit.length === 1 ? decodeURIComponent(hit[0].value) : null;
}

// Every listed category must exist exactly once; analytics plus one other.
async function setCategories(page, cats, id) {
  const present = [];
  for (const [cat, want] of Object.entries(cats)) {
    const { all, count } = await visible(page.locator(id(cat)));
    if (count > 1) return null;
    if (!count) continue;
    if (!(await setBox(all, want))) return null;
    present.push(cat);
  }
  return present;
}

async function cookieyes(page) {
  const id = (c) => `#ckySwitch${c}`;
  if (!(await visible(page.locator(id("analytics")))).count) {
    const customize = await visible(page.locator(CKY_CUSTOMIZE));
    if (customize.count !== 1 || !(await press(customize.all))) return false;
    await sleep(page, 500);
  }
  const present = await setCategories(page, CKY_CATS, id);
  if (!present?.includes("analytics") || present.length < 2) return false;
  const save = await visible(page.locator(CKY_SAVE));
  if (save.count !== 1 || !(await press(save.all))) return false;
  await sleep(page, SETTLE);
  if ((await visible(page.locator(CKY))).count) return false;
  const v = await cookieValue(page, "cookieyes-consent");
  if (!v) return false;
  const map = Object.fromEntries(v.split(",").map((kv) => kv.split(":")));
  return present.every((c) => map[c] === (CKY_CATS[c] ? "yes" : "no"));
}

async function complianz(page) {
  const id = (c) => `${CMPLZ} input.cmplz-consent-checkbox.cmplz-${c}`;
  if (!(await visible(page.locator(id("statistics")))).count) {
    const view = await visible(page.locator(CMPLZ_VIEW));
    if (view.count !== 1 || !(await press(view.all))) return false;
    await sleep(page, 500);
  }
  const present = await setCategories(page, CMPLZ_CATS, id);
  if (!present?.includes("statistics") || present.length < 2) return false;
  const save = await visible(page.locator(CMPLZ_SAVE));
  if (save.count !== 1 || !(await press(save.all))) return false;
  await sleep(page, SETTLE);
  if ((await visible(page.locator(CMPLZ))).count) return false;
  for (const c of present)
    if ((await cookieValue(page, `cmplz_${c}`)) !== (CMPLZ_CATS[c] ? "allow" : "deny")) return false;
  return true;
}

/**
 * Grant analytics only and refuse every other optional purpose using the
 * page's own consent UI. Returns true only when the split was saved and
 * verified; false for unsupported, ambiguous, analytics-less or unsplittable
 * banners and on any failure.
 * @param {import("@playwright/test").Page} page
 * @returns {Promise<boolean>}
 */
export async function choosePartial(page) {
  try {
    const kind = await detect(page);
    if (kind === "consentui") return await consentui(page);
    if (kind === "cookiebot") return await cookiebot(page);
    if (kind === "cookieyes") return await cookieyes(page);
    if (kind === "complianz") return await complianz(page);
    return false;
  } catch {
    return false;
  }
}
