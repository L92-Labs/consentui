import { test, expect } from "@playwright/test";
import { click, recommend, scopedHints } from "../server/check-actions.mjs";
import { inspectSite, target } from "../server/check-browser.mjs";

const panel = (body, attr = 'role="dialog"') =>
  `<section ${attr}>Gestion des cookies ${body}</section>`;
const button = (text) =>
  `<button onclick="this.parentElement.hidden=true">${text}</button>`;
const pair = button("Tout accepter") + button("Continuer sans accepter");

test("paired French controls can be reopened and withdrawn on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.setContent(
    panel(pair, 'id="ppms_cm_consent_popup"') +
      "<button onclick=\"document.querySelector('section').hidden=false\">Gérer les cookies</button>",
  );
  expect(await click(page, "accept")).toBe(true);
  expect(await click(page, "reopen")).toBe(true);
  expect(await click(page, "withdraw")).toBe(true);
});

test("known no-op controls, hidden buttons in a still-open banner and unrelated actions do not prove consent", async ({
  page,
}) => {
  await page.setContent(
    panel('<button class="cc-allow">Tout accepter</button>'),
  );
  await page.evaluate(() => {
    document.querySelector("button").onclick = () => {
      document.querySelector("section").outerHTML =
        '<div role="dialog">Confirm cookie preferences</div>';
    };
  });
  expect(await click(page, "accept")).toBe(false);
  for (const action of ["", "this.hidden=true"]) {
    await page.setContent(
      panel(
        `<button id="didomi-notice-agree-button" onclick="${action}">Tout accepter</button>`,
      ),
    );
    expect(await click(page, "accept")).toBe(false);
  }
  await page.setContent(
    panel(
      '<button id="didomi-notice-disagree-button" onclick="this.parentElement.hidden=true">Tout refuser</button>',
    ),
  );
  expect(await click(page, "reject")).toBe(true);
});

test("labels and model hints cannot authorize unsafe or ambiguous clicks", async ({
  page,
}) => {
  for (const body of [
    pair,
    '<button class="cc-allow">Pay now</button>',
    panel(pair + button("Tout accepter")),
    panel(pair) + panel(pair),
    panel("Vérification d’âge " + pair),
    panel("<form>" + pair + "</form>"),
    panel(
      '<form id="pay"></form><button form="pay" id="onetrust-accept-btn-handler">Tout accepter</button>',
    ),
    panel('<a href="#buy"><button class="cc-allow">Tout accepter</button></a>'),
    panel(button("Accepter la sélection") + button("Refuser")),
    '<div role="dialog">Delete account?' + pair + "</div>",
  ]) {
    await page.setContent(body);
    await page.evaluate(() => {
      document.onclick = () => (window.gotClick = true);
    });
    expect(await click(page, "accept", ["accept", "reject", "button"])).toBe(
      false,
    );
    expect(await page.evaluate(() => window.gotClick)).toBeUndefined();
  }
});

test("advisory failure and ambiguous summaries fail closed", async ({
  page,
}) => {
  const summary = [{ intent: "accept" }, { intent: "reject" }];
  expect(
    await recommend(async () => {
      throw Error("down");
    }, summary),
  ).toEqual([]);
  expect(
    await recommend(
      async () => ["accept", "reject", "delete"],
      [...summary, summary[0]],
    ),
  ).toEqual(["reject"]);
  await page.setContent(panel(button("Accepter") + button("Refuser")));
  expect(await click(page, "accept", ["accept"])).toBe(false);
});

test("planner receives only fixed hints once, and acceptance replay starts at the action", async ({
  playwright,
}) => {
  let calls = 0;
  const browser = await playwright.chromium.launch();
  const result = await inspectSite(target("https://shop.test/"), {
    signal: new AbortController().signal,
    launch: async () => browser,
    read: async (u) =>
      u.hostname === "shop.test"
        ? new Response(
            '<!DOCTYPE html><body><script>document.cookie="_ga=start"</script><img src="https://fonts.gstatic.com/private.png">' +
              panel("PRIVATE " + button("Accepter") + button("Refuser")),
            { headers: { "content-type": "text/html" } },
          )
        : new Response("image"),
    planControls: async (controls) => {
      calls++;
      await browser
        .contexts()[0]
        .pages()[0]
        .evaluate(() => {
          document.cookie = "_fbp=during-plan";
        });
      expect(controls.map((c) => c.intent)).toEqual(["accept", "reject"]);
      for (const row of controls)
        expect(Object.keys(row).sort()).toEqual(["intent", "row", "side"]);
      return ["accept", "reject"];
    },
  });
  expect(calls).toBe(1);
  const [initial, rejected, accepted, withdrawn] = result.results;
  expect(initial.requests).toContain("Google Fonts");
  expect(initial.storage).toEqual(["Google Analytics"]);
  expect(rejected.storage).toContain("Meta Pixel");
  for (const row of [accepted, rejected]) {
    const checkpoint = row.replay.events.find((e) => e.kind === "storage");
    expect(checkpoint.stores.cookie).toContain("Google Analytics");
    expect(checkpoint.added.cookie).toEqual([]);
  }
  expect(accepted.observed).toBe(true);
  expect(rejected.observed).toBe(true);
  expect(accepted.replay.events[0]).toMatchObject({
    kind: "action",
    action: "accept",
    applied: true,
  });
  expect(accepted.replay.events.some((e) => e.vendor === "Google Fonts")).toBe(
    false,
  );
  expect(withdrawn.observed).toBe(false);
});

test("recommendations are bound to the sampled device and ordered control summary", () => {
  const controls = [
    { intent: "accept", row: 0, side: "left" },
    { intent: "reject", row: 0, side: "right" },
  ];
  const plan = {
    mobile: false,
    hints: ["accept", "reject"],
    layout: JSON.stringify(controls),
  };
  expect(scopedHints(plan, false, controls)).toEqual(plan.hints);
  expect(scopedHints(plan, true, controls)).toEqual([]);
  expect(scopedHints(plan, false, [...controls].reverse())).toEqual([]);
  expect(scopedHints(plan, false, [])).toEqual([]);
});
