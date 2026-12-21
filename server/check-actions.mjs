// Only real buttons are eligible. Never execute a model-supplied selector or label.
import { cmpControls, cmpRoots, shadowHosts } from "./check-cmp.mjs";

const cui = {
  accept:
    ".consentui .cu-actions:not(:has(.cu-accept)) > button:nth-child(2),.consentui .cu-accept",
  reject: ".consentui .cu-actions > button:first-child",
  reopen: ".consentui > button",
  withdraw: ".consentui .cu-actions > button:first-child",
};
const legacy = {
  accept: ".cc-allow",
  reject: ".cc-deny",
  reopen: "",
  withdraw: "#reject-all-handler",
};
export const controls = Object.fromEntries(
  Object.keys(cui).map((k) => [
    k,
    [cui[k], cmpControls(k), legacy[k]].filter(Boolean).join(","),
  ]),
);

const containers = [
  "dialog[open]",
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[aria-modal="true"]',
  cmpRoots,
  ".cc-window",
  "#ppms_cm_consent_popup",
  ".ppms_cm_popup",
  "#cookie-banner",
  ".cookie-banner",
  "#tarteaucitronAlertBig",
  "#tarteaucitron",
].join(",");

// The browser returns a handle to exactly one vetted button, never page text.
// The planner can recommend the short-label strategy. Its output alone cannot
// identify a button and an absent plan leaves the explicit-label path intact.
function findButton({ key, short, controls, containers, hosts }) {
  // Light DOM plus the open shadow roots of known CMP hosts only.
  const roots = [
    document,
    ...hosts.flatMap((h) =>
      Array.from(document.querySelectorAll(h))
        .map((e) => e.shadowRoot)
        .filter(Boolean),
    ),
  ];
  const all = (sel) => roots.flatMap((r) => Array.from(r.querySelectorAll(sel)));
  const norm = (s) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[’]/g, "'")
      .replace(/\s+/g, " ")
      .trim();
  const age =
    /\b(?:age verification|verify your age|confirm (?:your )?age|date of birth|are you (?:at least|over)|verification d'age|date de naissance|majeure?s?|\d{2} ans|quel age)\b|\b\d{2}\+/;
  const visible = (e) =>
    e.getClientRects().length &&
    getComputedStyle(e).visibility === "visible" &&
    getComputedStyle(e).opacity !== "0";
  const safe = (e) =>
    e.tagName === "BUTTON" &&
    !e.form &&
    !e.disabled &&
    !e.closest("form,a,[role=link],[aria-disabled=true],[inert],[hidden]") &&
    !e.hasAttribute("formaction") &&
    !e.hasAttribute("popovertarget") &&
    visible(e);
  const notices = all(containers).filter(visible);
  if (
    notices.some(
      (box) =>
        age.test(norm(box.innerText)) ||
        box.querySelector('[name="ageConfirmed"]'),
    )
  )
    return null;
  const context = (box) =>
    /\b(?:cookies?|traceurs?|temoins?)\b/.test(norm(box.innerText));
  const accept =
    /^(?:accept all(?: cookies)?|allow all(?: cookies)?|tout accepter|accepter tout|tout autoriser|accepter tous les cookies|accepter et fermer)$/;
  const reject =
    /^(?:reject all(?: cookies)?|refuse all|deny all|decline all|necessary cookies only|tout refuser|refuser tout|refuser tous les cookies|continuer sans accepter)$/;
  const shortAccept = /^(?:accept|agree|accepter|j'accepte)$/;
  const shortReject = /^(?:decline|reject|refuse|refuser|je refuse)$/;
  const reopen =
    /^(?:manage cookies|cookie settings|cookie preferences|gerer les cookies|gestion des cookies|parametres des cookies|preferences cookies|modifier mes choix cookies)$/;
  const requested = key === "withdraw" ? "reject" : key;
  const buttons = all("button").filter(safe);
  if (buttons.length > 500) return null;
  const choices = new Set();
  for (const button of buttons) {
    const text = norm(
      button.innerText || button.getAttribute("aria-label") || "",
    );
    if (age.test(text)) continue;
    if (button.matches(controls[key])) {
      if (
        button.matches(".cc-allow,.cc-deny") &&
        !button.closest(".cc-window") &&
        !(key === "accept"
          ? accept.test(text) || shortAccept.test(text)
          : reject.test(text) || shortReject.test(text))
      )
        continue;
      if (
        button.closest(".consentui") &&
        key !== "reopen" &&
        !button.closest("dialog[open]")
      )
        continue;
      choices.add(button);
      continue;
    }
    if (key === "reopen") {
      if (reopen.test(text)) choices.add(button);
      continue;
    }
    const box = button.closest(containers);
    if (!box || !context(box)) continue;
    const classify = (b) => {
      const label = norm(b.innerText);
      if (accept.test(label) || (short && shortAccept.test(label)))
        return "accept";
      if (reject.test(label) || (short && shortReject.test(label)))
        return "reject";
      return null;
    };
    if (classify(button) !== requested) continue;
    const intents = buttons
      .filter((b) => b.closest(containers) === box)
      .map(classify);
    if (
      intents.filter((i) => i === "accept").length === 1 &&
      intents.filter((i) => i === "reject").length === 1
    )
      choices.add(button);
  }
  return choices.size === 1 ? [...choices][0] : null;
}

async function candidate(page, key, plan) {
  const short = plan.includes("accept") && plan.includes("reject");
  const handle = await page.evaluateHandle(findButton, {
    key,
    short,
    controls,
    containers,
    hosts: shadowHosts,
  });
  const button = handle.asElement();
  if (!button) await handle.dispose();
  return button;
}

export async function click(page, key, plan = []) {
  let button, box, after;
  try {
    button = await candidate(page, key, plan);
    if (!button) return false;
    const before = page.url();
    box = await button.evaluateHandle(
      (b, selector) => b.closest(selector),
      containers,
    );
    if (key === "reopen") {
      const alreadyOpen = await candidate(page, "withdraw", plan);
      if (alreadyOpen) {
        await alreadyOpen.dispose();
        return false;
      }
    }
    await button.click({ timeout: 1800 });
    await page.waitForTimeout(800);
    if (page.url() !== before) return false;
    if (key === "reopen") {
      after = await candidate(page, "withdraw", plan);
      return Boolean(after);
    }
    // Disappearance is evidence of UI completion only. Recording consent,
    // Google state and network behavior are independent checks.
    return await button.evaluate(
      (b, { root, containers, hosts }) => {
        const gone = (e) =>
          !e ||
          !e.isConnected ||
          !e.getClientRects().length ||
          getComputedStyle(e).visibility === "hidden";
        if (!gone(b) || !gone(root)) return false;
        // A CMP can replace the whole dialog to ask for confirmation. The
        // original button disappearing in that transition is not a decision.
        const roots = [
          document,
          ...hosts.flatMap((h) =>
            Array.from(document.querySelectorAll(h))
              .map((e) => e.shadowRoot)
              .filter(Boolean),
          ),
        ];
        return !roots.flatMap((r) => Array.from(r.querySelectorAll(containers))).some(
          (node) =>
            !gone(node) &&
            /\b(?:cookies?|consent|consentement|traceurs?|temoins?)\b/i.test(
              node.innerText,
            ),
        );
      },
      { root: box, containers, hosts: shadowHosts },
    );
  } catch {
    return false;
  } finally {
    for (const h of [button, box, after]) await h?.dispose().catch(() => {});
  }
}

export async function recommend(planControls, summary) {
  let timer;
  try {
    const hints = await Promise.race([
      planControls(summary),
      new Promise((resolve) => {
        timer = setTimeout(resolve, 4600, []);
      }),
    ]);
    if (!Array.isArray(hints)) return [];
    return ["accept", "reject"].filter(
      (intent) =>
        hints.includes(intent) &&
        summary.filter((c) => c.intent === intent).length === 1,
    );
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

// Plan scope is the device and the exact ordered, sanitized control layout.
// Even matched recommendations still pass through findButton on the live DOM.
export function scopedHints(plan, mobile, summary) {
  if (!plan || mobile !== plan.mobile || !summary.length) return [];
  return JSON.stringify(summary) === plan.layout ? plan.hints : [];
}
