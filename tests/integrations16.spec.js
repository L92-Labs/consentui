import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { forwardReceipt } from "../integrations/server/forward.mjs";

const read = (path) => readFileSync("integrations/" + path, "utf8");
const project = "00000000-0000-4000-8000-000000000001";

test("GTM defaults denied, maps boolean choices and handles withdrawal", async ({
  page,
}) => {
  const tpl = read("gtm/template.tpl");
  const section = (name) => tpl.split("___" + name + "___")[1].split("___")[0];
  expect(JSON.parse(section("INFO")).containerContexts).toEqual(["WEB"]);
  expect(JSON.parse(section("TEMPLATE_PARAMETERS"))[0].defaultValue).toBe(
    "default",
  );
  const permissions = JSON.parse(section("WEB_PERMISSIONS"))[0].instance
    .param[0].value.listItem;
  const calls = [];
  let success = 0;
  const execute = (fields) =>
    runInNewContext(section("SANDBOXED_JS_FOR_WEB_TEMPLATE"), {
      require: (name) => (state) => calls.push({ name, state }),
      data: { ...fields, gtmOnSuccess: () => success++ },
    });
  execute({ analytics: true, marketing: true });
  expect(calls[0].name).toBe("setDefaultConsentState");
  expect(permissions.map((p) => p.mapValue[0].string).sort()).toEqual(
    Object.keys(calls[0].state).sort(),
  );
  expect(Object.values(calls[0].state)).toEqual(Array(5).fill("denied"));
  await page.setContent(read("gtm/events.html"));
  const events = await page.evaluate(() => {
    for (const detail of [
      { analytics: true, marketing: "true", preferences: true, replay: true },
      {},
    ])
      dispatchEvent(new CustomEvent("consentui:change", { detail }));
    return window.dataLayer;
  });
  expect(events[0]).toMatchObject({
    event: "consentui_change",
    consentui_replay: true,
    consentui_marketing: false,
  });
  for (const e of events)
    execute({
      mode: "update",
      analytics: e.consentui_analytics,
      marketing: e.consentui_marketing,
      preferences: e.consentui_preferences,
    });
  expect(calls[1]).toMatchObject({
    name: "updateConsentState",
    state: {
      analytics_storage: "granted",
      functionality_storage: "granted",
      ad_storage: "denied",
    },
  });
  expect(calls[2].state).toEqual(calls[0].state);
  expect(success).toBe(3);
});

test("server forwarding matches verified receipts and strips private fields", async () => {
  const created = Date.now();
  const receipt = {
    payload: JSON.stringify({
      project,
      revision: 3,
      created,
      outcome: "Customized",
      choice: { analytics: true },
      id: "private",
    }),
    signature: "signed",
  };
  const config = {
    origin: "https://cmp.example",
    webhook: "https://hook.example/callback",
    project,
    token: "private",
    receipt,
  };
  const calls = [];
  let row = { ...receipt, seq: 17, valid: true };
  const fetcher = async (url, options) => {
    calls.push({ url: url.href, ...options });
    return Response.json([row]);
  };
  await forwardReceipt(config, fetcher);
  expect(calls[0]).toMatchObject({
    url: config.origin + "/api/projects/" + project + "/receipts",
    headers: { Authorization: "Bearer private" },
    redirect: "error",
  });
  expect(calls[1].headers).toEqual({
    "Content-Type": "application/json",
    "Idempotency-Key": project + "-17",
  });
  expect(JSON.parse(calls[1].body)).toEqual({
    project,
    revision: 3,
    created,
    outcome: "Customized",
    withdrew: false,
  });
  await expect(
    forwardReceipt({ ...config, webhook: "http://invalid.example" }, fetcher),
  ).rejects.toThrow();
  await expect(
    forwardReceipt(
      { ...config, receipt: { ...receipt, signature: "other" } },
      fetcher,
    ),
  ).rejects.toThrow();
  row.valid = false;
  await expect(forwardReceipt(config, fetcher)).rejects.toThrow();
  row.valid = true;
  row.payload = JSON.stringify({ project, created: created - 600000 });
  await expect(
    forwardReceipt({ ...config, receipt: row }, fetcher),
  ).rejects.toThrow();
  expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
});

test("framework entry points compile and Shopify embed targets head", () => {
  transformSync(read("next/ConsentUI.tsx"), { loader: "tsx" });
  transformSync(read("nuxt/consentui.client.js"), { loader: "js" });
  const block = read("shopify/blocks/consentui.liquid");
  expect(
    JSON.parse(block.split("{% schema %}")[1].split("{% endschema %}")[0]),
  ).toMatchObject({ target: "head", settings: [{ id: "project" }] });
});
