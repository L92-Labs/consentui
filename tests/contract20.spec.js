import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { profiles } from "../docs/check-profiles.js";
import { scanner } from "../server/check-node.mjs";

test("generated checker client sends only approved fields to the local API", async ({
  page,
}) => {
  const calls = [];
  await page.route("**/*", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html>",
      });
    if (path === "/checker.js")
      return route.fulfill({
        contentType: "text/javascript",
        body: readFileSync("dist/checker.js"),
      });
    calls.push([path, route.request().postDataJSON()]);
    return route.fulfill({ json: {} });
  });
  await page.goto("https://checker.example/");
  const blocked = await page.evaluate(async () => {
    const { checkSite, checkerConfig } = await import("/checker.js");
    await checkerConfig();
    let blocked = 0;
    for (const args of [
      { approved: false, url: "https://site.example" },
      { approved: true, url: "http://site.example" },
      { approved: true, url: "https://user@site.example" },
    ])
      try {
        await checkSite(args);
      } catch {
        blocked++;
      }
    await checkSite({
      approved: true,
      url: "https://site.example/checkout?token=private#private",
      region: "tw",
      private: "omitted",
    });
    return blocked;
  });
  expect(blocked).toBe(3);
  expect(calls).toEqual([
    ["/api/check", null],
    [
      "/api/check",
      {
        approved: true,
        url: "https://site.example/checkout",
        region: "tw",
        journey: true,
      },
    ],
  ]);
});

test("checker serves the generated contract with all installed browser profiles", async ({
  request,
}) => {
  const server = scanner({});
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const result = await request.get(
      "http://127.0.0.1:" + server.address().port + "/checker.openapi.json",
    );
    expect(result.ok()).toBeTruthy();
    const contract = await result.json();
    expect(contract.info.version).toBe(
      JSON.parse(readFileSync("package.json")).version,
    );
    expect(
      contract.components.schemas.CheckInput.properties.region.enum,
    ).toEqual(Object.keys(profiles));
  } finally {
    server.close();
  }
});

test("standalone dashboard serves homepage, SDK and help with a separate checker origin", async ({
  request,
}) => {
  const { local } = await import("../server/local.mjs");
  const { randomBytes } = await import("node:crypto");
  const env = {
    WORKSPACE_KEY: randomBytes(32).toString("hex"),
    SIGNING_KEY: randomBytes(32).toString("hex"),
    DB_PATH: ":memory:",
    CHECK_PUBLIC_URL: "https://check.example",
  };
  const app = local(env);
  await new Promise((resolve) => app.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + app.address().port;
  try {
    for (const path of [
      "/home/",
      "/device/",
      "/device/device.js",
      "/device/device.css",
      "/home/home.js",
      "/home/home.css",
      "/docs/",
      "/docs/checker.openapi.json",
      "/docs/markets/",
      "/docs/detectors.json",
      "/downloads/consentui-1.9.0.tgz",
    ])
      expect((await request.get(base + path)).status(), path).toBe(200);
    const location = async () =>
      (await request.get(base + "/checker/", { maxRedirects: 0 })).headers()
        .location;
    expect(await location()).toBe("https://check.example/");
    delete env.CHECK_PUBLIC_URL;
    expect(await location()).toBe("/docs/checker.html");
    expect((await request.get(base + "/docs/checker.html")).status()).toBe(200);
    expect((await request.get(base + "/docs/../server/api.mjs")).status()).toBe(
      404,
    );
  } finally {
    app.close();
  }
});
