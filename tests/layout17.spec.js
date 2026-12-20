import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { local } from "../server/local.mjs";
test("welcome and project toolbar alignment across mobile, tablet and desktop", async ({
  browser,
}) => {
  test.setTimeout(120000);
  const env = {
    WORKSPACE_KEY: randomBytes(32).toString("hex"),
    SIGNING_KEY: randomBytes(32).toString("hex"),
    PUBLIC_SIGNUP: "true",
    DB_PATH: ":memory:",
  };
  const server = local(env);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = (env.PUBLIC_URL = "http://localhost:" + server.address().port);
  const page = await browser.newPage({
    hasTouch: true,
    isMobile: true,
    reducedMotion: "reduce",
  });
  try {
    for (const [width, height] of [
      [320, 640],
      [390, 844],
      [412, 706],
      [600, 820],
      [768, 1024],
      [901, 720],
      [1280, 800],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto(base);
      await page.locator("#sample").waitFor();
      await page.evaluate(() => document.fonts.ready);
      const gaps = await page.evaluate(() => {
        const bar = document.querySelector(".topbar").getBoundingClientRect(),
          theme = document.querySelector("#night").getBoundingClientRect();
        return [theme.top - bar.top, bar.bottom - theme.bottom];
      });
      expect(Math.min(...gaps), String(width)).toBeGreaterThanOrEqual(6);
      expect(Math.abs(gaps[0] - gaps[1])).toBeLessThanOrEqual(2);
      await page.click("#night");
      await page.click("#sample");
      await page.locator("#browseLooks").waitFor();
      for (const mode of width < 600 ? ["editor", "canvas"] : ["editor"]) {
        if (mode === "canvas") await page.click("#canvasToggle");
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
        for (const id of width < 600
          ? ["browseLooks", "canvasToggle"]
          : ["browseLooks"]) {
          const offset = await page.locator("#" + id).evaluate((button) => {
            const range = document.createRange(),
              walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
            let node;
            while ((node = walker.nextNode()))
              if (
                node.textContent.trim() &&
                node.parentElement.getBoundingClientRect().width
              )
                break;
            range.selectNodeContents(node);
            const text = range.getBoundingClientRect(),
              box = button.getBoundingClientRect();
            return Math.abs(
              text.top + text.height / 2 - box.top - box.height / 2,
            );
          });
          expect(offset, [width, mode, id].join(" ")).toBeLessThanOrEqual(2.5);
        }
      }
    }
  } finally {
    await page.close();
    server.close();
  }
});

test("guided setup uses the domain and selected design without contacting the site",async({page})=>{
 const key=randomBytes(32).toString("hex");
 const server=local({WORKSPACE_KEY:key,SIGNING_KEY:randomBytes(32).toString("hex"),DB_PATH:":memory:"});
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 try{
 const calls=[];
 page.on("request",r=>{if(new URL(r.url()).hostname==="stay.example")calls.push(r.url())});
 await page.goto("http://127.0.0.1:"+server.address().port);
 await page.fill("#token",key);
 await page.click("#login button");
 await page.locator("[name=name]").waitFor();
 await page.fill("[name=origin]","stay.example");
 await page.selectOption("#starterLook","Orselle");
 await page.click("#prepareSite");
 await expect(page.locator("[name=origin]")).toHaveValue("https://stay.example");
 await expect(page.locator("[name=privacyUrl]")).toHaveValue("https://stay.example/privacy");
 await expect(page.locator("#layout")).toHaveValue("concierge");
 await expect(page.locator("#starterCommand")).toContainText("https://stay.example/");
 expect(calls).toEqual([]);
 }finally{server.close()}
});
