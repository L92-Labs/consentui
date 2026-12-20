import {test,expect} from "@playwright/test";
import {readFileSync,existsSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {DatabaseSync} from "node:sqlite";
import {observer19,inventoryMap,compareChoices,instrument,families} from "../tools/intelligence.mjs";
import {annotateRun,validVisual} from "../server/monitor19.mjs";
import {validBrand,auditBrand} from "../dist/index.js";

test("alias chains, GTM duplicates, classification and comparisons keep event details local",async({page})=>{
 const tracker=observer19({cnames:{"m.shop.example":"relay.example","relay.example":"us.i.posthog.com"},hostLabels:{"new.example":"marketing"}});
 const request=path=>tracker.request(new URL("https://"+path),undefined,"https://shop.example","script");
 expect(request("m.shop.example/s/?private")).toBe("PostHog Session Replay");
 request("new.example/?private");
 for(let i=0;i<2;i++)tracker.request(new URL("https://www.googletagmanager.com/gtm.js?id=GTM-TEST"),"Google Tag Manager","https://shop.example","script");
 expect(tracker.result()).toMatchObject({unrecognized:[{host:"new.example",category:"marketing"}],tagManager:{containers:1,loads:2,possibleDuplicate:true}});
 expect(JSON.stringify(tracker.result())).not.toMatch(/private|GTM-TEST/);
 tracker.reset();expect(tracker.result().aliasVendors).toHaveLength(0);
 expect(()=>inventoryMap({"wrong/key":"necessary"})).toThrow();
 expect(compareChoices([{scenario:"initial",complete:true,requestMatches:["A","B"]},{scenario:"reject",complete:true,requestMatches:["B","C"]}])).toEqual([{scenario:"reject",firstSeen:["C"],notObserved:["A"],repeated:["B"]}]);
 await instrument(page);await page.goto("data:text/html,<canvas></canvas>");
 await page.evaluate(()=>{document.querySelector("canvas").toDataURL();document.fonts.check("12px sans-serif")});
 expect(await families(page)).toEqual(["canvas","fonts"]);
});
test("monitor compares complete UTC weeks, same-runner scans and validated visual counts",async()=>{
 const sqlite=new DatabaseSync(":memory:");
 try{
  for(const file of ["schema","upgrade-09"])sqlite.exec(readFileSync("server/"+file+".sql","utf8"));
  const db=(sql,...params)=>({all:()=>({results:sqlite.prepare(sql).all(...params)})});
  const site="p";
  for(const days of [2,9])for(let i=0;i<30;i++)sqlite.prepare("INSERT INTO receipts(project,payload,signature,created) VALUES(?,?,?,?)").run(site,JSON.stringify({revision:1,id:days+"-"+i,choice:{analytics:days===9}}),"fixture",Date.now()-days*86400000);
  const report={state:"pass",runner:"fr",checks:[{scenario:"initial",complete:true,matches:[]}]};
  sqlite.prepare("INSERT INTO audits(project,revision,created,report) VALUES(?,?,?,?)").run(site,1,Date.now(),JSON.stringify(report));
  report.checks[0].matches.push("PostHog");
  await annotateRun(db,site,1,report);
  expect(report).toMatchObject({state:"review",newVendorCount:1,rateAnomaly:true});
  expect(validVisual({compared:1,changed:2,missing:0})).toBeFalsy();
  expect(validVisual({compared:1,changed:1,missing:4})).toBeTruthy();
 }finally{sqlite.close()}
});
test("style validation rejects hidden text and incomplete contrast pairs",()=>{
 for(const parts of [{heading:{color:"transparent"}},{primary:{"background-color":"#ffffff"}},{button:{"font-size":"0.01em"}},{heading:{color:"#eeeeee","background-color":"#ffffff"}}]){
  const brand={layout:"panel",accent:"#103455",radius:12,font:"system",parts};
  expect(validBrand(brand)).toBe(false);expect(auditBrand(brand).some(r=>r.level==="fail")).toBe(true);
 }
});
test("indexable guides and downloadable metadata correspond to live catalog",async({page})=>{
 const entries=JSON.parse(readFileSync("docs/detectors.json")).entries;
 const sitemap=readFileSync("docs/sitemap.xml","utf8");
 for(const e of entries){
  const path="trackers/"+e.slug+".html";
  expect(sitemap).toContain("/"+path);
  expect(readFileSync("docs/"+path,"utf8")).toContain('rel="canonical"');
 }
 const locs=[...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map(m=>m[1]);
 expect(sitemap).not.toContain("github.io");
 expect(locs.filter(l=>l==="https://consentui-beta.loiu92.workers.dev/checker/")).toHaveLength(1);
 expect(locs).not.toContain("https://consentui-beta.loiu92.workers.dev/docs/checker.html");
 expect(locs.filter(l=>l==="https://consentui-beta.loiu92.workers.dev/home/")).toHaveLength(1);
 expect(existsSync("public/home/index.html")).toBeTruthy();
 for(const loc of locs){
  if(loc.startsWith("https://consentui-beta.loiu92.workers.dev/home/")){
   expect(existsSync("public"+new URL(loc).pathname+"index.html"),loc).toBeTruthy();
   continue;
  }
  if(loc==="https://consentui-beta.loiu92.workers.dev/checker/")continue;
  expect(loc.startsWith("https://consentui-beta.loiu92.workers.dev/docs/"),loc).toBeTruthy();
  const path=loc.slice("https://consentui-beta.loiu92.workers.dev/docs/".length);
  expect(existsSync("docs/"+path+(path.endsWith("/")||!path?"index.html":"")),path).toBeTruthy();
 }
 for(const e of entries.slice(0,3))expect(readFileSync("docs/trackers/"+e.slug+".html","utf8")).toContain('rel="canonical" href="https://consentui-beta.loiu92.workers.dev/docs/trackers/'+e.slug+'.html"');
 for(const path of ["trackers/datadog-rum.html","cookies/index.html","markets/fr.html","compare/klaro.html"]){
  await page.goto(pathToFileURL("docs/"+path).href);
  await expect(page.locator("h1")).toBeVisible();
  for(const width of [320,768,1280]){
    await page.setViewportSize({width,height:760});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth),path).toBe(width);
  }
 }
});
