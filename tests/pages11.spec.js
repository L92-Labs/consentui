import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { inspectSite, target } from "../server/check-browser.mjs";
import { representativePages, comparePages } from "../server/check-pages.mjs";
const home = target("https://fixture.test/");
test("representative links are public template routes, never cross-origin links, identifiers or arbitrary paths", async()=>{
 const links=["/contact?email=secret","/checkout#token","/checkout/order","https://other.test/about","https://user@fixture.test/services","/de/logout","/fr/contact/","/contact","/fr/chambres/","/booking","/checkout"];
 const pages=await representativePages({evaluate:async()=>links.map(h=>new URL(h,home).href)},home);
 expect(pages.map(p=>p.kind)).toEqual(["contact","product","booking"]);
 const rows=await comparePages(pages,async()=>({status:302,headers:{}}),()=>{throw Error("unexpected visit")},new AbortController().signal);
 expect(rows.every(r=>r.reason==="unavailable")).toBe(true);
 expect(JSON.stringify(rows)).not.toContain("fixture");
});
test("fresh page observations stay out of the ten core results and omit raw URLs",async({playwright})=>{
 test.setTimeout(60000);
 const reads=[];
 const result=await inspectSite(home,{launch:()=>playwright.chromium.launch(),signal:AbortSignal.timeout(55000),journey:true,pages:true,
 read:async url=>{
  reads.push(url.pathname);
  if(url.pathname==="/sdk.js")return new Response(readFileSync("public/index.js"),{headers:{"content-type":"text/javascript"}});
  if(url.pathname==="/booking")return Response.redirect("https://other.test/");
  const html=`<body><a href="/contact">Contact</a><a href="/booking">Book</a><a download href="/products">File</a><form><a href="/blog">Form</a></form>
  <script type="module">import {mountConsent} from "/sdk.js";
  ${url.pathname==="/contact"?'document.cookie="_fbp=PRIVATE; path=/";':''}
  mountConsent({policyVersion:"v1",privacyUrl:"/privacy",vendors:"Example",purposes:["analytics","marketing"],onChange(){}})</script>`;
  return new Response(html,{headers:{"content-type":"text/html"}});
 }});
 expect(result.results).toHaveLength(10);
 expect(result.results[0].storage).not.toContain("Meta Pixel");
 expect(result.pageChecks).toHaveLength(2);
 expect(result.pageChecks[0].initial.writes).toContain("Meta Pixel");
 expect(result.pageChecks[0].reject.writes).toEqual([]);
 expect(result.pageChecks[1].observed).toBe(false);
 expect(JSON.stringify(result.pageChecks)).not.toMatch(/PRIVATE|fixture|\/contact/);
 expect(reads).toEqual(["/","/sdk.js","/contact","/booking"]);
});

test("public comparisons still load when the replay exhausted its asset allowance", async ({playwright})=>{
  test.setTimeout(60_000);
  const reads = [];
  const result = await inspectSite(home,{
    launch:()=>playwright.chromium.launch(), signal:AbortSignal.timeout(55000), journey:true, pages:true,
    read:async url=>{
      reads.push(url.pathname);
      if(url.pathname.startsWith("/asset-")) return new Response("ok");
      const start = url.pathname === "/";
      const html = start
        ? '<a href="/contact">Contact</a><script>for(let i=0;i<104;i++)fetch("/asset-"+i).catch(()=>{})</script>'
        : '<script>document.cookie="_fbp=PRIVATE; path=/";</script>';
      return new Response(html,{headers:{"content-type":"text/html"}});
    }
  });
  expect(result.pageScope).toMatch(/^[a-f0-9]{64}$/);
  expect(reads.filter(s=>s.startsWith("/asset-"))).toHaveLength(99);
  expect(reads.filter(s=>s==="/contact")).toHaveLength(1);
  expect(result.pageChecks[0].initial.writes).toEqual(["Meta Pixel"]);
  expect(result.pageChecks[0].reject).toBeUndefined();
});
