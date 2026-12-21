import { test, expect } from "@playwright/test";
import { checker } from "../server/check-api.mjs";
import { publicAddress, scanner } from "../server/check-node.mjs";
import { target } from "../server/check-browser.mjs";
const origin = "https://check.example.org";
const post = (data, headers = {}) =>
  new Request(origin + "/api/check", {
    method: "POST",
    headers: { origin, "content-type": "application/json", ...headers },
    body: JSON.stringify(data),
  });
const valid = { url: "https://shop.example.org/", approved: true };
test("scanner requires confirmed public targets, JSON and an allowed origin before reserving capacity", async () => {
  let count = 0;
  const adapter = {
    reserve: () => {
      count++;
      return false;
    },
  };
  for (const url of [
    "http://local.test",
    "https://localhost",
    "https://host.internal",
    "https://127.0.0.1",
    "https://[::1]",
    "https://website.test:8080",
    "https://user@website.test",
  ]) {
    expect(() => target(url)).toThrow();
    expect((await checker(post({ ...valid, url }), {}, adapter)).status).toBe(
      400,
    );
  }
  expect(
    (await checker(post({ ...valid, approved: false }), {}, adapter)).status,
  ).toBe(400);
  expect(
    (
      await checker(
        post(valid, { origin: "https://elsewhere.test" }),
        {},
        adapter,
      )
    ).status,
  ).toBe(403);
  expect(
    (await checker(post(valid, { "content-type": "text/plain" }), {}, adapter))
      .status,
  ).toBe(403);
  expect(
    (await checker(post({ ...valid, url: "a".repeat(8000) }), {}, adapter))
      .status,
  ).toBe(413);
  expect(
    (await checker(post(valid), { TURNSTILE_SECRET: "test" }, adapter)).status,
  ).toBe(503);
  expect(
    (
      await checker(
        post(valid),
        { TURNSTILE_SITE_KEY: "key", TURNSTILE_SECRET: "test" },
        adapter,
      )
    ).status,
  ).toBe(403);
  expect(count).toBe(0);
  expect((await checker(post(valid), {}, adapter)).status).toBe(429);
  expect(count).toBe(1);
});
test("node checks public routing for each address family", () => {
  for (const address of [
    "127.0.0.1",
    "10.0.0.1",
    "169.254.169.254",
    "100.64.0.1",
    "192.168.0.5",
    "::1",
    "::ffff:127.0.0.1",
    "fe80::1",
    "fd00::1",
    "2001:db8::1",
  ])
    expect(publicAddress(address), address).toBe(false);
  for (const address of ["1.1.1.1", "2606:4700:4700::1111"])
    expect(publicAddress(address)).toBe(true);
});
test("independent scanner serves the local checker with no cloud binding", async ({
  request,
}) => {
  const srv = scanner({ CHECK_DAILY_LIMIT: "0" });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + srv.address().port;
  try {
    expect(await (await request.get(base + "/health")).text()).toBe("ok");
    expect(await (await request.get(base + "/api/check")).json()).toEqual({
      siteKey: null,
      dashboard: null,
    });
    const html = await (await request.get(base + "/checker.html")).text();
    expect(html).toContain('id="scan-form"');
    expect(html).not.toContain("consentui-beta.loiu92.workers.dev");
    for (const path of ["/detectors.html", "/cookies/", "/trackers/33-across.html", "/guide.html"]) {
      const response = await request.get(base + path);
      expect(response.ok(), path).toBeTruthy();
      const doc = await response.text();
      expect(doc).toContain('href="/checker.html"');
      expect(doc).not.toContain('href="/home/');
      expect(doc).not.toContain('href="/"');
    }
    expect(
      (
        await request.post(base + "/api/check", {
          headers: { origin: base },
          data: valid,
        })
      ).status(),
    ).toBe(429);
  } finally {
    srv.close();
  }
});

test("invalid profile values are refused before reserving a browser", async () => {
  let reserved = false;
  for (const props of [{region: "constructor"}, {region: []}, {region: "not-a-market"}, {gpc: "false"}, {journey: 1},{extended: "true"},{extended:true,journey:false}]) {
    const res = await checker(post({...valid, ...props}), {}, {reserve() { reserved = true; return false; }});
    expect(res.status).toBe(400);
  }
  expect(reserved).toBe(false);
});

test("regional profiles use supported locales and explicit GPC headers", async () => {
  const { profiles, profileHeaders } = await import("../docs/check-profiles.js");
  for (const profile of Object.values(profiles)) {
    expect(new Intl.DateTimeFormat(profile.locale, { timeZone: profile.timezoneId }).format(0)).toBeTruthy();
    expect(profileHeaders(profile)["accept-language"]).toContain(profile.locale);
    expect(profileHeaders(profile)["sec-gpc"]).toBeUndefined();
    expect(profileHeaders({...profile, gpc: true})["sec-gpc"]).toBe("1");
  }
});

test("Regional checks require approval, reserve centrally and forward only the sanitized check", async () => {
  let reservations = 0;
  const calls = [];
  const adapter = {
    reserve: () => ++reservations === 1,
    runners: { eu: async (payload) => {
      calls.push(payload);
      return { network: { runner: "eu", colo: "DUB" } };
    }},
  };
  const run = (change) => checker(post({ ...valid, runner: "eu", ...change }), {}, adapter);
  expect((await run({runner:"asia"})).status).toBe(400);
  expect((await run({runner:"constructor"})).status).toBe(400);
  expect((await run({approved:false})).ok).toBe(false);
  expect(reservations).toBe(0);
  const reply = await run({url: valid.url + "test?discard=1#private", token:"private", region:"fr", extended:true, journey:true});
  expect((await reply.json()).network.colo).toBe("DUB");
  expect(calls).toEqual([{url:valid.url + "test",extended:true,journey:true,profile:{
    id:"fr",label:"France",locale:"fr-FR",timezoneId:"Europe/Paris",gpc:false,
  }}]);
  expect((await run({})).status).toBe(429);
  expect(calls).toHaveLength(1);
});

test("regional guidance is opt-in, central, and never mutates evidence on model failure",async()=>{
 const original=globalThis.fetch, calls=[];
 const env={SMART_ROUTER_API_KEY:"fixture",DB:{prepare:()=>({bind:()=>({first:()=>({calls:1}),run:()=>({})})})}};
 const results=[{scenario:"reject",observed:false,requests:[],hits:[],storage:[]}];
 const adapter={reserve:()=>true,runners:{eu:async payload=>{
  expect(payload).not.toHaveProperty("ai");
  return {origin:valid.url,results,network:{runner:"eu",colo:"DUB"}};
 }}};
 try {
  globalThis.fetch=async(_,opts)=>{calls.push(opts.body);return new Response(null,{status:503})};
  const run=ai=>checker(post({...valid,runner:"eu",ai}),env,adapter);
  expect((await run("yes")).status).toBe(400);
  expect(await (await run(false)).json()).not.toHaveProperty("ai");
  expect(calls).toHaveLength(0);
  const got=await (await run(true)).json();
  expect(got.ai.status).toBe("unavailable");
  expect(got.results).toEqual(results);
  expect(calls).toHaveLength(1);
  expect(calls[0]).not.toContain(valid.url);
 }finally{globalThis.fetch=original}
});
