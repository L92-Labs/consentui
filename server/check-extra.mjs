import { detectHotel, hotelAction } from "./check-hotel.mjs";
import { woptimoAction } from "./check-woptimo.mjs";

const STEP = 1600;
const CUI = ".consentui";
const CUI_DIALOG = ".consentui > dialog";
const CB = "#CybotCookiebotDialog";
const HOTEL = "#dataguardBanner";
const HOTEL_MODAL = "#dataguardModal";
const WALL = "#ckieBnr_banner";
const WALL_SETTINGS = "#ckieBnr_customize";
const ROOTS = `${CUI_DIALOG},${CB},${HOTEL},${HOTEL_MODAL},${WALL},${WALL_SETTINGS}`;
const CONFLICT = `${ROOTS},dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true],#onetrust-banner-sdk,#didomi-notice,.cmplz-cookiebanner,.cky-consent-container,.cc-window,[id*=agegate i],[class*=age-gate i]`;
const UNSAFE = "a,form,[role=link],[inert],[hidden],[aria-disabled=true]";
const ACTIONS = ["marketing", "preferences", "accept-restrict", "reject-accept"];
const select = (page, selector) => page.locator(selector);
const visible = (page, selector) => select(page, selector).filter({ visible: true });

async function isolated(page, own) {
  return !(await visible(page, CONFLICT).evaluateAll(
    (nodes, scope) => nodes.some((node) => !node.closest(scope)), own,
  ));
}

async function safeControl(page, selector, tags) {
  const target = select(page, selector);
  if (await target.count() !== 1 || !(await target.isVisible()) || !(await target.isEnabled())) return false;
  return target.evaluate((node, { tags, unsafe }) =>
    tags.includes(node.tagName) && !node.closest(unsafe) && !node.form &&
    !node.matches("[form],[formaction]") &&
    !node.querySelector("a,form,button,[role=link],input:not([type=checkbox])"),
  { tags, unsafe: UNSAFE }, { timeout: STEP });
}

async function press(page, selector, beforeFinal, tags = ["BUTTON"]) {
  if (!(await safeControl(page, selector, tags))) return false;
  const url = page.url();
  if (beforeFinal) await beforeFinal();
  await select(page, selector).click({ timeout: STEP, noWaitAfter: true });
  return page.url() === url;
}

async function closed(page, scopes, proof) {
  await visible(page, scopes).first().waitFor({ state: "hidden", timeout: STEP });
  await page.waitForTimeout(350);
  return await visible(page, scopes).count() === 0 && await isolated(page, scopes) && await proof();
}

// Preflight the entire set before changing any toggle.
async function setBoxes(page, rules) {
  const targets = [];
  for (const { selector, on, label } of rules) {
    const box = select(page, selector);
    if (await box.count() !== 1) return false;
    const data = await box.evaluate((node, unsafe) => ({
      safe: node.matches("input[type=checkbox]") && !node.form &&
        !node.matches("[form]") && !node.closest(unsafe),
      checked: node.checked,
    }), UNSAFE, { timeout: STEP });
    if (!data.safe) return false;
    if (data.checked === on) continue;
    if (!(await box.isEnabled())) return false;
    if (!label && await box.isVisible()) targets.push({ selector, tags: ["INPUT"] });
    else if (label && await safeControl(page, label, ["LABEL"])) {
      const control = select(page, label);
      if (await control.count() !== 1 || !(await control.isVisible()) ||
          !(await control.evaluate((node, id) => node.control?.matches(id) === true, selector, { timeout: STEP })))
        return false;
      targets.push({ selector: label, tags: ["LABEL"] });
    } else if (await box.isVisible()) targets.push({ selector, tags: ["INPUT"] });
    else return false;
  }
  for (const { selector, tags } of targets)
    if (!(await press(page, selector, undefined, tags))) return false;
  for (const { selector, on } of rules)
    if ((await select(page, selector).isChecked({ timeout: STEP })) !== on) return false;
  return true;
}

function expected(keys, purpose) {
  return Object.fromEntries(keys.map((key) => [key, purpose === "all" || key === purpose]));
}

function matches(values, want) {
  return !!values && Object.entries(want).every(([key, value]) => values[key] === value);
}

const CUI_PURPOSES = ["analytics", "replay", "preferences", "marketing"];
const CUI_BUTTON = `${CUI_DIALOG} .cu-actions`;
const CUI_ACCEPT = `${CUI_BUTTON}:not(:has(.cu-accept)) > button:nth-child(2),${CUI_BUTTON} > button.cu-accept`;
const CUI_REJECT = `${CUI_BUTTON} > button:first-child`;
const CUI_EDIT = `${CUI_BUTTON}:not(:has(.cu-accept)) > button:nth-child(3),${CUI_BUTTON}:has(.cu-accept) > button:nth-child(2)`;
const CUI_SAVE = `${CUI_BUTTON} > button:nth-child(4):not(.cu-cancel,.cu-accept)`;

async function cuiControls(page) {
  const dialog = select(page, CUI_DIALOG);
  return dialog.evaluate((node, purposes) => {
    if (node.querySelector("form") || node.querySelectorAll(".cu-fields").length !== 1) return null;
    const inputs = [...node.querySelectorAll("input")];
    const data = inputs.map((input) => ({
      name: input.name, type: input.type, inFields: !!input.closest(".cu-fields"),
      label: (input.closest("label")?.textContent ?? "").trim(),
    }));
    if (new Set(data.map(({ name }) => name)).size !== data.length ||
      data.some(({ name, type, inFields }) => type !== "checkbox" ||
        !(inFields ? purposes.includes(name) : /^(vendor|transfer)-[\w.-]+$/.test(name)))) return null;
    const names = data.filter(({ inFields }) => inFields).map(({ name }) => name);
    const scope = purposes.filter((name) => names.includes(name)).join(",");
    const labels = new Map(data.filter(({ inFields }) => inFields).map(({ name, label }) => [label, name]));
    const vendors = Object.fromEntries(data.filter(({ name }) => name.startsWith("vendor-")).map(
      ({ name, label }) => [name.slice(7), labels.get(label.split(" · ")[1])],
    ));
    const transfers = data.filter(({ name }) => name.startsWith("transfer-")).map(({ name }) => name.slice(9));
    if (!names.length || labels.size !== names.length || Object.values(vendors).includes(undefined) ||
      transfers.some((id) => !Object.hasOwn(vendors, id))) return null;
    return { names, scope, vendors, transfers };
  }, CUI_PURPOSES, { timeout: STEP });
}

async function cuiRecords(page, scope) {
  return page.evaluate(({ scope, purposes }) => {
    const records = [];
    if (localStorage.length > 200) return null;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      const raw = localStorage.getItem(key);
      if (!raw || raw.length > 100_000) continue;
      try {
        const record = JSON.parse(raw);
        if (record?.scope === scope && typeof record.version === "string" && record.version &&
            Number.isSafeInteger(record.time) && purposes.every((p) => typeof record[p] === "boolean")) {
          records.push({ key, time: record.time, values: Object.fromEntries(purposes.map((p) => [p, record[p]])),
            permissions: record.permissions ?? {}, transfers: record.transfers ?? {} });
        }
      } catch { /* unrelated storage */ }
    }
    return records;
  }, { scope, purposes: CUI_PURPOSES });
}

async function consentUI(page, action, beforeFinal) {
  if (await select(page, CUI).count() !== 1) return false;
  const config = await cuiControls(page);
  if (!config || (await cuiRecords(page, config.scope))?.length !== 0) return false;
  const { names, scope, vendors, transfers } = config;
  const purpose = action === "accept-restrict" ? "analytics" : action;
  if (action !== "reject-accept" && (!names.includes(purpose) || names.length < 2)) return false;
  // Accept all opens an extra confirmation when transfers exist.
  if (transfers.length && ["accept-restrict", "reject-accept"].includes(action)) return false;

  const prove = async (want, previous) => {
    const entries = await cuiRecords(page, scope);
    if (entries?.length !== 1) return false;
    const [record] = entries;
    return (!previous || (record.key === previous.key && record.time > previous.time)) &&
      matches(record.values, Object.fromEntries(CUI_PURPOSES.map((p) => [p, want[p] === true]))) &&
      matches(record.permissions, Object.fromEntries(Object.entries(vendors).map(([id, key]) => [id, want[key] === true]))) &&
      matches(record.transfers, Object.fromEntries(transfers.map((id) => [id, want[vendors[id]] === true])));
  };
  let previous;
  if (action === "accept-restrict" || action === "reject-accept") {
    const all = action === "accept-restrict";
    if (!(await press(page, all ? CUI_ACCEPT : CUI_REJECT)) ||
        !(await closed(page, CUI_DIALOG, () => prove(expected(names, all ? "all" : "none"))))) return false;
    [previous] = await cuiRecords(page, scope);
    if (!(await press(page, `${CUI} > button`)) || !(await isolated(page, CUI_DIALOG))) return false;
    if (action === "reject-accept") {
      return await press(page, CUI_ACCEPT, beforeFinal) &&
        await closed(page, CUI_DIALOG, () => prove(expected(names, "all"), previous));
    }
  } else if (!(await visible(page, `${CUI_DIALOG} .cu-fields`).count()) &&
             !(await press(page, CUI_EDIT))) return false;

  const want = expected(names, purpose);
  const rules = [
    ...Object.entries(want),
    ...Object.entries(vendors).map(([id, key]) => [`vendor-${id}`, want[key]]),
    ...transfers.map((id) => [`transfer-${id}`, want[vendors[id]]]),
  ].map(([name, on]) => ({ selector: `${CUI_DIALOG} input[name="${name}"]`, on }));
  return await isolated(page, CUI_DIALOG) && await safeControl(page, CUI_SAVE, ["BUTTON"]) &&
    await setBoxes(page, rules) &&
    await press(page, CUI_SAVE, beforeFinal) && await closed(page, CUI_DIALOG, () => prove(want, previous));
}

const CB_KEYS = { statistics: "Statistics", preferences: "Preferences", marketing: "Marketing" };
const CB_ACCEPT = `${CB} #CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll,${CB} #CybotCookiebotDialogBodyButtonAccept`;
const CB_REJECT = `${CB} #CybotCookiebotDialogBodyButtonDecline`;
const CB_SAVE = `${CB} #CybotCookiebotDialogBodyLevelButtonLevelOptinAllowallSelection`;
const CB_DETAILS = `${CB} #CybotCookiebotDialogBodyLevelButtonCustomize,${CB} #CybotCookiebotDialogNavDetails`;
const CB_WIDGET = "#CookiebotWidget";

const cbState = (page) => page.evaluate(() => {
  const cb = globalThis.Cookiebot;
  const c = cb?.consent;
  return c && { statistics: c.statistics, preferences: c.preferences,
    marketing: c.marketing, hasResponse: cb.hasResponse };
});

async function cbReopen(page) {
  if (!(await press(page, `${CB_WIDGET} .CookiebotWidget-logo`))) return false;
  if (!(await visible(page, CB).count()) &&
      !(await press(page, `${CB_WIDGET} #CookiebotWidget-btn-change`))) return false;
  await visible(page, CB).waitFor({ state: "visible", timeout: STEP });
  return isolated(page, CB);
}

async function cbBoxes(page) {
  const rules = [];
  for (const [key, label] of Object.entries(CB_KEYS)) {
    const id = `#CybotCookiebotDialogBodyLevelButton${label}`;
    const candidates = [`${CB} ${id}Inline`, `${CB} ${id}`];
    const shown = [];
    for (const selector of candidates) {
      if (await select(page, selector).count() > 1) return null;
      if (await visible(page, selector).count()) shown.push(selector);
    }
    if (shown.length > 1) return null;
    if (shown.length === 1) {
      const selector = shown[0];
      const inputID = selector.slice(selector.lastIndexOf("#") + 1);
      rules.push({ key, selector, label: `${CB} label[for="${inputID}"]` });
    }
  }
  return rules;
}

async function cookiebot(page, action, beforeFinal) {
  const initial = await cbState(page);
  const keys = Object.keys(CB_KEYS);
  if (!initial || initial.hasResponse === true || keys.some((key) => initial[key] === true)) return false;
  const rejectAccept = action === "reject-accept";
  if (rejectAccept && initial.hasResponse !== false) return false;
  const prove = async (want) => {
    const state = await cbState(page);
    const responded = rejectAccept ? state?.hasResponse === true : state?.hasResponse !== false;
    return responded && matches(state, want);
  };
  if (action === "accept-restrict" || rejectAccept) {
    const all = action === "accept-restrict";
    if (!(await press(page, all ? CB_ACCEPT : CB_REJECT)) ||
        !(await closed(page, CB, () => prove(expected(keys, all ? "all" : "none")))) ||
        !(await cbReopen(page))) return false;
    if (!all) {
      return await press(page, CB_ACCEPT, beforeFinal) &&
        await closed(page, CB, () => prove(expected(keys, "all")));
    }
  }
  let boxes = await cbBoxes(page);
  if (!boxes) return false;
  if (boxes.length < 2) {
    if (!(await press(page, CB_DETAILS))) return false;
    boxes = await cbBoxes(page);
  }
  const key = action === "accept-restrict" ? "statistics" : action;
  if (!boxes || boxes.length < 2 || !boxes.some((box) => box.key === key)) return false;
  if (action === "accept-restrict") {
    for (const { selector } of boxes)
      if (!(await select(page, selector).isChecked({ timeout: STEP }))) return false;
  }
  const want = expected(keys, key);
  return await isolated(page, CB) &&
    await safeControl(page, CB_SAVE, ["BUTTON"]) &&
    await setBoxes(page, boxes.map((box) => ({ ...box, on: want[box.key] }))) &&
    await press(page, CB_SAVE, beforeFinal) && await closed(page, CB, () => prove(want));
}

const HOTEL_KEYS = ["analytics", "ads"];
const HOTEL_COOKIE = "dataguard_user_consent";
const HOTEL_SCOPES = `${HOTEL},${HOTEL_MODAL},#dataguardBackdrop`;

async function hotelRecord(page) {
  const cookies = (await page.context().cookies(page.url())).filter((cookie) => cookie.name === HOTEL_COOKIE);
  if (cookies.length !== 1) return null;
  const parsed = JSON.parse(decodeURIComponent(cookies[0].value));
  const p = parsed?.preferences;
  return p && Object.keys(parsed).join() === "preferences" &&
    Object.keys(p).sort().join() === "ads,analytics,necessary" && p.necessary === true ? p : null;
}

async function hotel(page, action, beforeFinal) {
  if (action === "preferences" || !(await detectHotel(page))) return false;
  if ((await page.context().cookies(page.url())).some((cookie) => cookie.name === HOTEL_COOKIE)) return false;
  const prove = (want) => async () => matches(await hotelRecord(page), want);
  if (action === "accept-restrict" || action === "reject-accept") {
    if (!(await hotelAction(page, action === "accept-restrict" ? "accept" : "reject")) ||
        !(await hotelAction(page, "reopen"))) return false;
    if (action === "reject-accept") {
      return await isolated(page, HOTEL_SCOPES) &&
        await press(page, `${HOTEL_MODAL} #btnModalAcceptAll`, beforeFinal) &&
        await closed(page, HOTEL_SCOPES, prove(expected(HOTEL_KEYS, "all")));
    }
  } else if (!(await press(page, `${HOTEL} #btnBannerCustomize`))) return false;

  await visible(page, HOTEL_MODAL).waitFor({ state: "visible", timeout: STEP });
  const want = expected(HOTEL_KEYS, action === "marketing" ? "ads" : "analytics");
  const rules = [["analytics", "toggleAnalytics"], ["ads", "toggleAds"]].map(([key, id]) => ({
    selector: `${HOTEL_MODAL} input#${id}`, label: `${HOTEL_MODAL} label[for="${id}"]`, on: want[key],
  }));
  if (await visible(page, HOTEL).count() || !(await isolated(page, HOTEL_SCOPES)) ||
      await select(page, `${HOTEL_MODAL} form,${HOTEL_MODAL} input:not([type=checkbox]),${HOTEL_MODAL} input:not(#toggleAll,#toggleNecessary,#toggleAnalytics,#toggleAds)`).count()) return false;
  const save = `${HOTEL_MODAL} #btnModalSavePreferences`;
  return await safeControl(page, save, ["BUTTON"]) && await setBoxes(page, rules) &&
    await press(page, save, beforeFinal) &&
    await closed(page, HOTEL_SCOPES, prove(want));
}

const WALL_FIXED = ["mandatory", "audience"];
const WALL_OPTIONAL = ["personalization", "ads", "linkCrm", "screenRecord"];
const WALL_SCOPES = `${WALL},${WALL_SETTINGS}`;
const WALL_SAVE = `${WALL_SETTINGS} button#btn_register_customize`;
const WALL_REOPEN = "button#trigger-cookie-banner";

async function wallEvidence(page, offset = 0, want) {
  return page.evaluate(({ offset, want }) => {
    const queue = window.dataLayer;
    if (!Array.isArray(queue)) return null;
    const events = queue.slice(offset).filter((entry) =>
      ["consentRegistered", "consent_registered"].includes(entry?.event));
    const values = events[0]?.purposes;
    return {
      offset: queue.length,
      count: events.length,
      matched: !!want && events.length === 1 && !!values &&
        Object.keys(values).length === Object.keys(want).length &&
        Object.entries(want).every(([key, on]) => [on, String(on)].includes(values[key])),
    };
  }, { offset, want });
}

async function woptimo(page, action, beforeFinal) {
  if (!["accept-restrict", "reject-accept"].includes(action)) return false;
  if ((await wallEvidence(page))?.count !== 0) return false;
  const restrict = action === "accept-restrict";
  if (!(await woptimoAction(page, restrict ? "accept" : "reject"))) return false;
  if (restrict) {
    if (!(await woptimoAction(page, "reopen"))) return false;
  } else {
    const reopen = select(page, WALL_REOPEN);
    if (await reopen.count() !== 1 || !/^(gestion des cookies|cookie settings)$/i.test(
      (await reopen.innerText({ timeout: STEP })).trim().replace(/\s+/g, " "),
    ) || !(await press(page, WALL_REOPEN))) return false;
  }
  await visible(page, WALL_SETTINGS).waitFor({ state: "visible", timeout: STEP });
  if (!(await isolated(page, WALL_SCOPES)) || await visible(page, WALL).count()) return false;
  const keys = [...WALL_FIXED, ...WALL_OPTIONAL];
  const settings = select(page, WALL_SETTINGS);
  if (await settings.count() !== 1 || !(await settings.evaluate((node) =>
    !node.querySelector("form,[name=ageConfirmed]") &&
    !/\b(?:age verification|confirm your age|date de naissance|date of birth|majeure?s?|\d{2} ans|over \d{2})\b|\d{2}\+/i.test(node.innerText),
  null, { timeout: STEP }))) return false;
  const save = select(page, WALL_SAVE);
  if (!(await safeControl(page, WALL_SAVE, ["BUTTON"])) ||
      !/^(enregistrer|save)$/i.test((await save.innerText({ timeout: STEP })).trim()) ||
      await select(page, `${WALL_SETTINGS} input`).count() !== keys.length) return false;

  const rules = keys.map((key) => {
    const label = `${WALL_SETTINGS} #switch_p_${key} label.switch`;
    return { selector: `${label} input[type=checkbox]`, label, on: !restrict || WALL_FIXED.includes(key) };
  });
  for (const { selector } of rules) {
    const field = select(page, selector);
    if (await field.count() !== 1) return false;
  }
  for (const [index, { selector }] of rules.entries()) {
    const initial = restrict || index < WALL_FIXED.length;
    if (await select(page, selector).isChecked({ timeout: STEP }) !== initial) return false;
  }
  if (!(await setBoxes(page, rules))) return false;
  const evidence = await wallEvidence(page);
  if (!evidence) return false;
  const want = Object.fromEntries(keys.map((key, index) => [`p_${key}`, rules[index].on]));
  return await press(page, WALL_SAVE, beforeFinal) && await closed(page, WALL_SCOPES, async () =>
    (await wallEvidence(page, evidence.offset, want))?.matched === true,
  );
}

/** Replay a supported deep consent choice through a known CMP's own UI. */
export async function deepAction(page, action, beforeFinal = async () => {}) {
  if (!ACTIONS.includes(action)) return false;
  let navigated = false;
  const onNavigation = (frame) => { if (frame === page.mainFrame()) navigated = true; };
  page.on("framenavigated", onNavigation);
  try {
    await visible(page, ROOTS).first().waitFor({ state: "visible", timeout: STEP });
    if (await visible(page, ROOTS).count() !== 1) return false;
    for (const [selector, adapter] of [[CUI_DIALOG, consentUI], [CB, cookiebot], [WALL, woptimo], [HOTEL, hotel]]) {
      if (await visible(page, selector).count())
        return await isolated(page, selector) && Boolean(await adapter(page, action, beforeFinal)) && !navigated;
    }
    return false;
  } catch {
    return false;
  } finally {
    page.off("framenavigated", onNavigation);
  }
}
