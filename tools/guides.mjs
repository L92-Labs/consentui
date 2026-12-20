import {markets,translations} from "../dist/index.js";
import {mkdirSync,readFileSync,readdirSync,writeFileSync} from "node:fs";
const root="https://consentui-beta.loiu92.workers.dev/docs/";
const checkerUrl="https://consentui-beta.loiu92.workers.dev/checker/";
const esc=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const a=(url,label)=>'<a href="'+esc(url)+'">'+esc(label)+'</a>';
const compare=[
 ["klaro","Klaro","https://klaro.org/docs/getting-started","Configure services in klaroConfig and mark the scripts or resources they control. Start with a single service that requires an explicit choice.","Match each service to a purpose and check any embedded resources as well as scripts. Test that withdrawing a choice stops the service."],
 ["cookieconsent","CookieConsent","https://cookieconsent.orestbida.com/essential/getting-started.html","Configure categories and language in CookieConsent.run. A script can wait for a choice using a text/plain type and a data-category attribute.","List the scripts in each category and the language used on each route. Confirm that category-level rejection leaves no optional requests behind."],
 ["tarteaucitron","tarteaucitron.js","https://tarteaucitron.io/en/install/","Start with tarteaucitron.init and the service definitions for the tags on the site. Review grouping, language and the position of the privacy controls.","Map each configured service to its actual requests. Test service-level choices and compare what happens when you reopen settings from another page."]
];
const steps={
 analytics:"Start with a page view. Reject optional measurement, then repeat with analytics only. Compare the requests and the storage names left behind.",
 replay:"Allow analytics without replay. Interact with a test form using fictitious details. Check that replay stays off, then test withdrawal after a separate opt-in.",
 marketing:"Compare refusal, analytics only and marketing opt-in. Repeat with Global Privacy Control enabled and inspect the destination of each event.",
 review:"Check the initiator and request purpose. A shared host may serve several functions. Separate essential resources from optional measurement before changing a rule.",
 booking:"Compare the reservation link with the loaded booking widget. Open the booking origin only with permission, then repeat the test with a fresh choice.",
 embed:"Test before scrolling the frame into view, after activating it and again after withdrawal. Distinguish markup from actual network traffic."
};
const logo='<svg viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M1 2h14v14A14 14 0 0 1 1 2M17 2h14a14 14 0 0 1-14 14M1 18h14v14A14 14 0 0 1 1 18M17 18h14a14 14 0 0 1-14 14"/></svg>';
const themeIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path fill="currentColor" d="M12 3a9 9 0 0 1 0 18Z"/></svg>';
// Shared site chrome for generated library pages. Links are root-absolute so every depth matches.
export const siteHeader='<header class="site"><a class="brand" href="/home/">'+logo+'ConsentUI</a><nav aria-label="Primary">'+[["/home/","Home"],["/checker/","Inspector"],["/home/agencies/","Agencies"],["/docs/guide.html","Docs"],["/home/self-host/","Self-host"]].map(([h,t])=>'<a href="'+h+'"'+(t==="Docs"?' aria-current="page"':"")+'>'+t+'</a>').join("")+'</nav><button id="theme" aria-label="Dark mode" type="button">'+themeIcon+'</button><a class="cta" href="/">Workspace</a></header>';
export const siteFooter=links=>'<footer class="sitefoot"><span>ConsentUI · Docs</span><nav aria-label="Library">'+links+'</nav></footer>';
const regions=new Intl.DisplayNames("en",{type:"region"});
export function guides(entries,check){
 const paths=["","detectors.html","product.html","guide.html","developers.html","checker.html",...readdirSync("docs/integrations").filter(f=>f.endsWith(".html")).sort().map(f=>"integrations/"+(f==="index.html"?"":f))];
 const generated=new Set();
 const emit=(path,value)=>{
   if(check){if(readFileSync("docs/"+path,"utf8")!==value)throw Error("Outdated guide "+path);}
   else writeFileSync("docs/"+path,value);
 };
 for(const dir of ["markets","trackers","cookies","compare"])if(!check)mkdirSync("docs/"+dir,{recursive:true});
 function page(path,section,title,summary,body){
   paths.push(path);
   const file=path.endsWith("/")?path+"index.html":path;
   if(generated.has(file))throw Error("Duplicate page "+file);
   generated.add(file);
   emit(file,`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · ConsentUI</title>
<meta name="description" content="${esc(summary)}"><link rel="canonical" href="${root+path}">
<link rel="icon" href="../mark.svg"><link rel="stylesheet" href="../demo.css"><link rel="stylesheet" href="../reference.css"><link rel="stylesheet" href="../library.css"><script src="../theme.js"></script>
</head><body class="library">
<a class="skip" href="#main">Skip to content</a>
${siteHeader}
<main class="reference" id="main"><small>${esc(section)}</small>
<h1>${esc(title)}</h1><p class="lede">${esc(summary)}</p>
${body.replace(/[ \t]+$/gm, "")}
<aside><h2>Test your implementation</h2><p>Use a staging site and synthetic data. Review the evidence before applying suggested changes.</p>
<a href="../checker.html">Open the free checker →</a> · <a href="../integrations/">Installation guides</a> · <a href="https://consentui-beta.loiu92.workers.dev/">Open dashboard</a></aside>
</main>
${siteFooter('<a href="../detectors.html">Directory</a><a href="../cookies/">Cookies</a><a href="../markets/">Markets</a><a href="../compare/">Compare</a><a href="../integrations/">Integrations</a>')}
</body></html>
`);
 }
 const cookies=[];
 for(const e of entries){
   const {name,domains,slug,detail,group,description,retention,url}=e;
   const list=labels=>labels.map(x=>"<code>"+esc(x)+"</code>").join(" ");
   const matches=domains[0]?"Requests to "+domains[0]:"Storage or request patterns";
   const related=entries.filter(x=>x.group===group&&x!==e);
   const offset=related.filter(x=>x.name.localeCompare(name,"en")<0).length;
   page("trackers/"+slug+".html","Detection directory · "+group,name+" consent checks",description||detail||matches+" can indicate "+name+". Check what loads before and after a privacy choice.",`
    <h2>What matches ${esc(name)}?</h2>
    ${domains.length?"<p>Hosts and their subdomains</p>"+list(domains):""}
    ${detail?"<p>"+esc(detail)+"</p>":""}
    ${e.cookies.length?"<h2>Cookie and storage names</h2>"+list(e.cookies)+"<p>Some names are prefixes. Check the full name, scope and expiry in browser storage.</p>":"<p>No dedicated storage key in this rule. This service may still use storage.</p>"}
    <p>${esc(retention||"Retention varies by installation. Inspect the actual expiration and check server retention separately.")}</p>
    <h2>How to test</h2><p>${steps[group]}</p>
    <p>A match identifies a candidate service. It does not establish what data was sent or which legal basis applies.</p>
    ${url?"<p>"+a(url,name+" vendor reference ↗")+"</p>":""}
    <h2>Related checks</h2><p>${related.slice(offset).concat(related.slice(0,offset)).slice(0,3).map(x=>a(x.slug+".html",x.name)).join(" · ")}</p>
    <p>${a("../detectors.html#"+slug,"Back to the directory")} · ${a("../cookies/","Cookie index")}</p>`);
   for(const key of e.cookies)cookies.push({key,e});
 }
 page("cookies/","Reference","Cookie and storage index","Find the service behind a name or prefix. Select the service for testing steps and retention information where available.",'<dl>'+cookies.sort((a,b)=>a.key.localeCompare(b.key,"en")).map(({key,e})=>'<div><dt><code>'+esc(key)+'</code></dt><dd>'+a("../trackers/"+e.slug+".html",e.name)+'</dd></div>').join("")+"</dl>");
 const marketLinks=[];
 for(const m of markets){
   const slug=m.regions[0].toLowerCase(),single=m.regions.length===1;
   const name=m.name.split(" · ")[0];
   const lang=m.locale==="auto"?"Browser language":new Intl.DisplayNames("en",{type:"language"}).of(m.locale);
   const sample=translations[m.locale]||translations.en;
   const codes=m.regions.map(c=>c.includes("-")?c:regions.of(c)+" ("+c+")").join(", ");
   marketLinks.push(a(slug+".html",name));
   page("markets/"+slug+".html","Notice setup · "+m.regions[0],name+" consent guide",m.review,`
    <h2>Configure the notice</h2><p>Open Projects, then Regional overrides. Select ${esc(m.name)}. Check ${single?"the routing code":"the applicable routing codes"} before saving a draft.</p>
    <p>${esc(codes)}</p><p>Template language · ${esc(lang)}. Review the translated policy link and the purpose descriptions with a local reviewer.</p>
    <h2>${m.locale==="auto"?"English fallback":"Example wording"}</h2>
    <blockquote dir="auto" lang="${m.locale==="auto"?"en":m.locale}"><b>${esc(sample.title)}</b><p>${esc(sample.intro)}</p>${esc(sample.reject)} · ${esc(sample.edit)} · ${esc(sample.accept)}</blockquote>
    <h2>Verify the route</h2><p>In Compare, choose ${esc(m.regions[0])}, then switch back to the default region. Test the first visit, refusal and withdrawal. Confirm the result on a real regional runner before rollout.</p>
    <p>This is a product setup guide. Confirm applicability and current local rules with a qualified reviewer.</p>
    <p>${a("./","All markets")}</p>`);
 }
 page("markets/","Reference","Regional notice guides","Choose a market to see its routing codes, language preview and configuration checklist.",'<div class="links">'+marketLinks.join("")+"</div>");
 for(const [slug,name,url,how,steps] of compare){
   page("compare/"+slug+".html","Open-source comparison","ConsentUI vs "+name,"Compare installation and consent behavior on the same staging page before choosing a project.",
    '<h2>'+esc(name)+'</h2><p>'+esc(how)+'</p><p>'+a(url,"Official installation instructions ↗")+'</p><h2>ConsentUI</h2><p>Mount the standalone notice or install the dashboard snippet. Map services to purposes and enable optional measurement only after a grant. The hosted workflow adds versioned drafts, signed records and scheduled checks.</p><h2>Run a side-by-side trial</h2><p>'+esc(steps)+'</p><p>Use separate builds and fresh browser profiles. Avoid running two consent managers on the same page. Treat prior choices as unconfirmed unless purpose and notice versions match.</p><p>'+a("./","Other comparisons")+"</p>");
 }
 page("compare/","Selection guide","Compare open-source consent tools","Choose a project to compare its configuration model and plan an implementation trial.",'<div class="links">'+compare.map(([slug,name])=>a(slug+".html","ConsentUI vs "+name)).join("")+"</div>");
 for(const dir of ["markets","trackers","cookies","compare"])for(const file of readdirSync("docs/"+dir))if(file.endsWith(".html")&&!generated.has(dir+"/"+file))throw Error("Remove obsolete generated page "+dir+"/"+file);
 emit("sitemap.xml",'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+["/home/", "/home/agencies/", "/home/self-host/", "/home/releases/"].map(path=>"  <url><loc>"+new URL(path, root).href+"</loc></url>\n").join("")+paths.map(p=>"  <url><loc>"+(p==="checker.html"?checkerUrl:root+p)+"</loc></url>").join("\n")+"\n</urlset>\n");
}
