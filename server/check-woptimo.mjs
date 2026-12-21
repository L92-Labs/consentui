// Woptimo's cookie wall keeps audience measurement enabled even on refusal.
// Only the reduced state and a queue offset leave the page, never event payloads.
const optional = ["personalization", "ads", "linkCrm", "screenRecord"];
const selectors = {
  accept: "#ckieBnr_banner button#btn_accept_banner",
  reject: "#ckieBnr_banner div#btn_option_deny_banner",
  partial: "#ckieBnr_banner button#btn_custom_banner",
  reopen: "button#trigger-cookie-banner",
  save: "#ckieBnr_customize button#btn_register_customize",
};

function inspect({ selectors, optional, since }) {
  const visible = (node) =>
    node.getClientRects().length &&
    getComputedStyle(node).visibility === "visible" &&
    getComputedStyle(node).opacity !== "0";
  const unsafe = "a,form,[role=link],[inert],[hidden],[aria-disabled=true]";
  const unique = (selector) => {
    const nodes = document.querySelectorAll(selector);
    if (nodes.length !== 1) return null;
    const node = nodes[0];
    return visible(node) &&
      !node.closest(unsafe) &&
      !node.form &&
      !node.disabled &&
      !node.querySelector(
        "a,form,[role=link],button,input:not([type=checkbox])",
      )
      ? node
      : null;
  };
  const matches = (key, pattern) =>
    pattern.test(
      unique(selectors[key])?.innerText.trim().replace(/\s+/g, " ") || "",
    );
  const open = [
    ...document.querySelectorAll("#ckieBnr_banner,#ckieBnr_customize"),
  ].filter(visible);
  if (
    open.length > 1 ||
    [
      ...document.querySelectorAll(
        "dialog[open],[role=dialog],[role=alertdialog],#onetrust-banner-sdk,#CybotCookiebotDialog,#didomi-notice,.cmplz-cookiebanner,.cc-window",
      ),
    ].some((n) => !open.includes(n) && visible(n))
  )
    return null;
  const wall = open[0];
  if (
    wall &&
    (wall.closest(unsafe) ||
      wall.querySelector("form,[name=ageConfirmed]") ||
      /\b(?:age verification|confirm your age|date de naissance|date of birth|majeure?s?|\d{2} ans|over \d{2})\b|\d{2}\+/i.test(
        wall.innerText,
      ))
  )
    return null;
  const queue = window.dataLayer;
  if (!Array.isArray(queue)) return null;
  const keys = ["mandatory", "audience", ...optional];
  if (!wall) {
    if (since === undefined)
      return matches("reopen", /^(gestion des cookies|cookie settings)$/i)
        ? { stage: "closed" }
        : null;
    const events = queue
      .slice(since)
      .filter(
        (v) =>
          v?.event === "consentRegistered" || v?.event === "consent_registered",
      );
    if (events.length !== 1) return null;
    const values = events[0].purposes;
    if (!values || Object.keys(values).length !== keys.length) return null;
    const on = (k) => values["p_" + k] === true || values["p_" + k] === "true";
    const off = (k) =>
      values["p_" + k] === false || values["p_" + k] === "false";
    if (keys.every(on)) return { stage: "all" };
    return on("mandatory") && on("audience") && optional.every(off)
      ? { stage: "audience" }
      : null;
  }
  if (wall.id === "ckieBnr_banner") {
    const deny = unique(selectors.reject);
    if (
      !deny ||
      deny.childElementCount !== 1 ||
      !deny.firstElementChild.matches("p:only-child") ||
      !matches(
        "reject",
        /^(continuer sans accepter|continue without accepting)$/i,
      ) ||
      !matches("accept", /^(tout accepter|accept all)$/i) ||
      !matches(
        "partial",
        /^(voir le détail, finalité par finalité|see the details, purpose by purpose)$/i,
      )
    )
      return null;
    return { stage: "banner", offset: queue.length };
  }
  if (
    !matches("save", /^(enregistrer|save)$/i) ||
    wall.querySelectorAll("input").length !== keys.length
  )
    return null;
  const selected = [];
  for (const k of keys) {
    const label = unique("#ckieBnr_customize #switch_p_" + k + " label.switch");
    const input = label?.querySelector("input[type=checkbox]");
    if (!input || input.form || label.control !== input) return null;
    if (!optional.includes(k)) {
      if (!input.checked) return null;
    } else if (input.checked) selected.push(k);
  }
  return { stage: "settings", selected, offset: queue.length };
}

const state = (page, since) =>
  page.evaluate(inspect, { selectors, optional, since });

export async function detectWoptimo(page) {
  try {
    // Route ambiguous copies here too, so generic buttons cannot bypass checks.
    return (
      (await page
        .locator("#ckieBnr_banner,#ckieBnr_customize")
        .filter({ visible: true })
        .count()) > 0
    );
  } catch {
    return false;
  }
}

export async function woptimoAction(page, action, onSaved, beforeFinal) {
  try {
    const url = page.url();
    const press = async (selector) => {
      await page.locator(selector).click({ timeout: 1600 });
      await page.waitForTimeout(350);
      if (page.url() !== url) throw Error("navigation");
    };
    let current = await state(page);
    if (action === "reopen") {
      if (current?.stage !== "closed") return false;
      await press(selectors.reopen);
      const settings = await state(page);
      return (
        settings?.stage === "settings" &&
        settings.selected.length === optional.length
      );
    }
    if (action === "withdraw") {
      if (
        current?.stage !== "settings" ||
        current.selected.length !== optional.length
      )
        return false;
    } else {
      if (
        current?.stage !== "banner" ||
        !["accept", "reject", "partial"].includes(action)
      )
        return false;
      if (action === "partial") {
        await press(selectors.partial);
        current = await state(page);
      }
    }
    if (action === "partial" || action === "withdraw") {
      if (current?.stage !== "settings") return false;
      for (const key of optional) {
        if (!current.selected.includes(key)) continue;
        await press("#ckieBnr_customize #switch_p_" + key + " label.switch");
        current = await state(page);
        if (current?.stage !== "settings" || current.selected.includes(key))
          return false;
      }
      if (current.selected.length !== 0) return false;
      if (action === "withdraw") await beforeFinal?.();
      await press(selectors.save);
    } else await press(selectors[action]);
    await page.waitForTimeout(500);
    const result = await state(page, current.offset);
    if (page.url() !== url || result?.stage !== (action === "accept" ? "all" : "audience"))
      return false;
    onSaved?.(result.stage === "all" ? "all" : "audience-only");
    return true;
  } catch {
    return false;
  }
}

// A repeat visit may restore preferences without replaying a registration.
// In that case read the visible switches without changing or saving them.
// The acceptance journey already opens settings for withdrawal.
export async function wallPersistence(page, choice, { opened = false } = {}) {
  if (!["all", "audience-only"].includes(choice)) return null;
  const url = page.url();
  if (!opened) {
    if ((await state(page))?.stage !== "closed") return null;
    const loaded = await state(page, 0);
    if (["all", "audience"].includes(loaded?.stage))
      return loaded.stage === (choice === "all" ? "all" : "audience");
    if (choice === "all" || !await noRegistration(page)) return null;
    await page.locator(selectors.reopen).click({ timeout: 1600 });
    await page.waitForTimeout(350);
  }
  const settings = await state(page);
  if (page.url() !== url || settings?.stage !== "settings" || !await noRegistration(page)) return null;
  return settings.selected.length === (choice === "all" ? optional.length : 0);
}

async function noRegistration(page) {
  return page.evaluate(() => Array.isArray(window.dataLayer) &&
    !window.dataLayer.some(v => ["consentRegistered","consent_registered"].includes(v?.event)));
}
