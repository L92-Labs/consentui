"use strict";
// FICTIONAL SAMPLE DATA. Every site, vendor id and client below is invented.
const EVENTS=[
 {id:1,who:"consentui.js",kind:"Loader",t:0.05,d:0.25,s:"info",phase:"before",note:"CMP script loaded from same origin"},
 {id:2,who:"Banner shown",kind:"UI",t:0.32,d:0.10,s:"info",phase:"before",note:"Regional notice FR-CNIL rendered"},
 {id:3,who:"pixel.sample-ads",kind:"Tracker",t:0.48,d:0.35,s:"bad",phase:"before",note:"Request fired before any choice. Blocked category: Marketing"},
 {id:4,who:"tagmgr.sample",kind:"Tag manager",t:0.60,d:1.40,s:"wait",phase:"before",note:"Held in queue until consent signal"},
 {id:5,who:"Visitor choice",kind:"Signal",t:2.10,d:0.06,s:"ok",phase:"after",note:"Accepted Analytics, refused Marketing"},
 {id:6,who:"stats.sample-cdn",kind:"Analytics",t:2.20,d:0.55,s:"ok",phase:"after",note:"Released after Analytics granted"},
 {id:7,who:"Receipt signed",kind:"Record",t:2.34,d:0.12,s:"ok",phase:"after",note:"Receipt rc-0451 stored, hash sha256:9b1e…c07a"},
 {id:8,who:"pixel.sample-ads",kind:"Tracker",t:3.05,d:0.18,s:"ok",phase:"after",note:"Suppressed: Marketing refused"}];
const SITES=[["larkfield-outdoor.example","FR","1","bad","Attention"],["mirabel-tea.example","DE","0","ok","Clean"],["coastline-bikes.example","ES","0","ok","Clean"],["haldane-books.example","UK","2","wait","Review"]];
const RCPT=[["rc-0451","larkfield-outdoor.example","Analytics only","2 min ago"],["rc-0450","mirabel-tea.example","All accepted","9 min ago"],["rc-0449","haldane-books.example","All refused","14 min ago"]];
const CLIENTS=[["Larkfield Outdoor",[0,0,1,0,2,2,1,0,0,1,2,2]],["Mirabel Tea",[0,0,0,0,0,1,0,0,0,0,0,0]],["Coastline Bikes",[0,1,0,0,0,0,0,0,1,0,0,0]],["Haldane Books",[1,1,2,1,1,0,0,1,1,1,1,1]],["Ostra Hotels",[0,0,0,0,0,0,0,0,0,0,0,0]],["Penrose Dental",[0,0,0,1,0,0,0,0,0,0,0,1]]];
const HANDOFF=[["Larkfield Outdoor","Fix pre-consent pixel",35],["Mirabel Tea","Ready to hand off",100],["Haldane Books","Policy text in review",70],["Ostra Hotels","Banner approved",90]];
const SPAN=4,$=s=>document.querySelector(s),el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
const LBL={bad:"Before choice",ok:"Allowed",wait:"Queued",info:"System"};
function detail(ev){const d=$("#detail");d.replaceChildren();d.append(el("span","tag "+ev.s,LBL[ev.s]),el("h2",null,ev.who),el("p",null,ev.note));
 const dl=el("dl");[["Kind",ev.kind],["Start",ev.t.toFixed(2)+" s"],["Duration",Math.round(ev.d*1000)+" ms"],["Phase",ev.phase==="before"?"Before choice":"After choice"]].forEach(([k,v])=>dl.append(el("dt",null,k),el("dd",null,v)));d.append(dl)}
function timeline(){const tl=$("#tl");EVENTS.forEach((ev,i)=>{const li=el("li");li.dataset.phase=ev.phase;const w=el("div","who",ev.who);w.append(el("small",null,ev.kind));
 const lane=el("div","lane"),b=el("button","ev "+ev.s);b.setAttribute("aria-label",ev.who+", "+LBL[ev.s]+", at "+ev.t+" seconds");b.setAttribute("aria-pressed","false");
 b.style.left=(ev.t/SPAN*100)+"%";b.style.width=Math.max(ev.d/SPAN*100,1.2)+"%";b.style.animationDelay=(i*60)+"ms";
 b.addEventListener("click",()=>{document.querySelectorAll(".ev").forEach(x=>x.setAttribute("aria-pressed","false"));b.setAttribute("aria-pressed","true");detail(ev)});
 lane.append(b);li.append(w,lane);tl.append(li)});
 const c=el("div","choice");c.append(el("span",null,"choice 2.10 s"));c.style.left="calc(16px + 132px + (100% - 32px - 132px) * "+(2.1/SPAN)+")";$(".tl-wrap").append(c);
 tl.querySelector(".ev.bad").click()}
function sites(){const tb=$("#sites");SITES.forEach(([s,r,n,c,l])=>{const tr=el("tr");tr.append(el("td",null,s),el("td",null,r),el("td","mono",n));const td=el("td");td.append(el("span","tag "+c,l));tr.append(td);tb.append(tr)})}
function rcpt(){RCPT.forEach(([id,s,c,t])=>{const li=el("li");const a=el("div");a.append(el("b",null,c),el("div","h",id+" · "+s));li.append(a,el("span","tag ok",t));$("#rcpt").append(li)})}
function heat(){const h=$("#heat");CLIENTS.forEach(([n,w])=>{h.append(el("span","n",n));w.forEach(v=>h.append(el("span","l"+v)))})}
function clients(){HANDOFF.forEach(([n,s,p])=>{const li=el("li"),a=el("div");a.append(el("b",null,n),el("div","h",s));const bar=el("div","bar-p"),i=el("i");i.style.width=p+"%";bar.append(i);bar.setAttribute("role","img");bar.setAttribute("aria-label",p+"% ready");li.append(a,bar);$("#cl").append(li)})}
function show(v){document.querySelectorAll(".view").forEach(p=>p.hidden=p.dataset.panel!==v);document.querySelectorAll(".nav").forEach(n=>n.dataset.view===v?n.setAttribute("aria-current","page"):n.removeAttribute("aria-current"))}
document.addEventListener("DOMContentLoaded",()=>{timeline();sites();rcpt();heat();clients();
 document.querySelectorAll(".nav").forEach(n=>n.addEventListener("click",()=>show(n.dataset.view)));
 document.querySelectorAll(".filters button").forEach(b=>b.addEventListener("click",()=>{document.querySelectorAll(".filters button").forEach(x=>x.setAttribute("aria-selected",x===b));const p=b.dataset.phase;document.querySelectorAll("#tl li").forEach(li=>li.classList.toggle("dim",p!=="all"&&li.dataset.phase!==p))}));
 document.querySelectorAll(".seg button").forEach(b=>b.addEventListener("click",()=>{document.documentElement.dataset.device=b.dataset.device;document.querySelectorAll(".seg button").forEach(x=>x.setAttribute("aria-pressed",x===b))}));
 const t=$("[data-toggle-theme]");t.addEventListener("click",()=>{const r=document.documentElement,l=r.dataset.theme==="light";r.dataset.theme=l?"dark":"light";t.textContent=l?"Light":"Dark"})});
