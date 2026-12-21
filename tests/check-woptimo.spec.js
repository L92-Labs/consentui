import { test, expect } from "@playwright/test";
import { detectWoptimo, woptimoAction, wallPersistence } from "../server/check-woptimo.mjs";

async function wall(page) {
  await page.setContent(`
    <div id="ckieBnr_banner">
      <div id="btn_option_deny_banner"><p>Continuer sans accepter</p></div>
      <button id="btn_accept_banner">Tout accepter</button>
      <button id="btn_custom_banner">Voir le détail, finalité par finalité</button>
    </div>
    <button id="trigger-cookie-banner">Gestion des cookies</button>
    <div hidden id="ckieBnr_customize">
      <button id="btn_register_customize">Enregistrer</button>
    </div>
    <script>
      const menu = document.getElementById("ckieBnr_customize");
      const banner = document.getElementById("ckieBnr_banner");
      const keys = ["mandatory","audience","personalization","ads","linkCrm","screenRecord"];
      const inputs = keys.map((k,i) => {
        const row = document.createElement("div");
        row.id = "switch_p_" + k;
        row.innerHTML = '<label class="switch"><input type="checkbox"></label>';
        menu.append(row);
        const field = row.querySelector("input");
        field.checked = field.disabled = i < 2;
        return field;
      });
      window.dataLayer = [];
      function commit(all) {
        const saved = all === undefined;
        if (!saved) inputs.forEach((field,i) => field.checked = i < 2 || all);
        const purposes = Object.fromEntries(keys.map((k,i) => ["p_"+k,saved ? String(inputs[i].checked) : inputs[i].checked]));
        banner.hidden = menu.hidden = true;
        window.dataLayer.push({event:saved ? "consent_registered" : "consentRegistered", purposes});
      }
      document.getElementById("btn_accept_banner").onclick = () => commit(true);
      document.getElementById("btn_option_deny_banner").onclick = () => commit(false);
      document.getElementById("btn_register_customize").onclick = () => commit();
      document.getElementById("btn_custom_banner").onclick = document.getElementById("trigger-cookie-banner").onclick = () => {
        banner.hidden = true;
        menu.hidden = false;
      };
    </script>`);
}

test("cookie wall records audience measurement after refusal and analytics-only save", async ({
  page,
}) => {
  for (const action of ["reject", "partial"]) {
    await wall(page);
    expect(await detectWoptimo(page)).toBe(true);
    const records = [];
    expect(await woptimoAction(page, action, state => records.push(state))).toBe(true);
    expect(records).toEqual(["audience-only"]);
    expect(
      await page.evaluate(() =>
        Object.values(dataLayer.at(-1).purposes).map(String),
      ),
    ).toEqual(["true", "true", "false", "false", "false", "false"]);
    await page.goto("about:blank");
  }
});

test("phone acceptance, reopening and withdrawal verify all recorded purposes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await wall(page);
  for (const action of ["accept", "reopen", "withdraw"])
    expect(await woptimoAction(page, action)).toBe(true);
  expect(
    await page.evaluate(() =>
      dataLayer.map((entry) => String(entry.purposes.p_ads)),
    ),
  ).toEqual(["true", "false"]);
});

test("a stale event, hidden wall or extra purpose cannot confirm a decision", async ({
  page,
}) => {
  for (const issue of ["stale", "missing", "unknown", "wrong", "open"]) {
    await wall(page);
    await page.evaluate((issue) => {
      const actual = dataLayer.push.bind(dataLayer);
      if (issue === "stale") {
        commit(false);
        document.getElementById("ckieBnr_banner").hidden = false;
      }
      dataLayer.push = (item) => {
        if (issue === "stale") return;
        if (issue === "missing") delete item.purposes.p_ads;
        if (issue === "unknown") item.purposes.p_extra = true;
        if (issue === "wrong") item.purposes.p_linkCrm = true;
        if (issue === "open")
          document.getElementById("ckieBnr_banner").hidden = false;
        actual(item);
      };
    }, issue);
    expect(await woptimoAction(page, "reject")).toBe(false);
    await page.goto("about:blank");
  }
});

test("age gates, duplicate controls, forms, links and unknown controls fail closed", async ({
  page,
}) => {
  for (const issue of ["age", "duplicate", "form", "a", "label", "dialog"]) {
    await wall(page);
    await page.evaluate((issue) => {
      const wall = document.getElementById("ckieBnr_banner");
      const button = wall.querySelector("button");
      if (issue === "age") wall.append("Avez-vous 18 ans ?");
      else if (issue === "duplicate") wall.append(button.cloneNode(true));
      else if (issue === "label") button.textContent = "Continue";
      else if (issue === "dialog")
        wall.insertAdjacentHTML(
          "beforeend",
          '<div role="dialog">Other banner</div>',
        );
      else wall.appendChild(document.createElement(issue)).append(button);
    }, issue);
    expect(await woptimoAction(page, "accept")).toBe(false);
    expect(await page.evaluate(() => dataLayer.length)).toBe(0);
    await page.goto("about:blank");
  }
});

test("cookie wall persistence needs one complete registration on return",async({page})=>{
  await wall(page);
  expect(await wallPersistence(page,"all")).toBeNull();
  expect(await woptimoAction(page,"reject")).toBe(true);
  expect(await wallPersistence(page,"audience-only")).toBe(true);
  expect(await wallPersistence(page,"all")).toBe(false);
  await page.evaluate(()=>window.dataLayer.push(window.dataLayer[0]));
  expect(await wallPersistence(page,"all")).toBeNull();
});

test("restored settings can be read without a new registration or another save",async({page})=>{
  for (const action of ["reject","accept","partial"]) {
    await wall(page);
    expect(await woptimoAction(page,action)).toBe(true);
    await page.evaluate(()=>{window.dataLayer=[]});
    if (action === "accept") expect(await woptimoAction(page,"reopen")).toBe(true);
    expect(await wallPersistence(page,action==="accept"?"all":"audience-only",{opened:action==="accept"})).toBe(true);
    expect(await page.evaluate(()=>window.dataLayer.length)).toBe(0);
    await page.goto("about:blank");
  }
});

test("restored switch mismatch is detected and ambiguous settings never pass",async({page})=>{
  for (const invalid of [false,true]) {
    await wall(page);
    expect(await woptimoAction(page,"reject")).toBe(true);
    await page.evaluate(bad=>{
      window.dataLayer=[];
      document.querySelector("#switch_p_ads input").checked=true;
      if (bad) document.querySelector("#switch_p_linkCrm").remove();
    },invalid);
    expect(await wallPersistence(page,"audience-only")).toBe(invalid?null:false);
    await page.goto("about:blank");
  }
});
