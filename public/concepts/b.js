"use strict";
// FICTIONAL SAMPLE DATA. Sites, vendors, receipts and the agency are invented.
const EV=[
 {t:"0.05",who:"consentui.js",k:"loader",s:"info",l:"System",n:"CMP script loaded from this site's own origin."},
 {t:"0.32",who:"Notice shown",k:"FR-CNIL",s:"info",l:"System",n:"The French notice opened with Refuse and Accept at equal weight."},
 {t:"0.48",who:"pixel.sample-ads",k:"marketing",s:"bad",l:"Before choice",n:"This request left the browser before the visitor chose. Move the tag behind the Marketing switch."},
 {t:"0.60",who:"tagmgr.sample",k:"tag manager",s:"wait",l:"Held",n:"Queued by ConsentUI until a choice arrived."},
 {cut:"Visitor chose at 2.10 s: analytics yes, marketing no"},
 {t:"2.20",who:"stats.sample-cdn",k:"analytics",s:"ok",l:"Allowed",n:"Released because Analytics was granted."},
 {t:"2.34",who:"Receipt rc-0451",k:"record",s:"ok",l:"Signed",n:"Stored with hash sha256:9b1e…c07a."},
 {t:"3.05",who:"pixel.sample-ads",k:"marketing",s:"ok",l:"Suppressed",n:"Blocked as the visitor asked."}];
const REC=[["rc-0451","larkfield-outdoor.example","Analytics only","14:02"],["rc-0450","mirabel-tea.example","Accepted all","13:55"],["rc-0449","haldane-books.example","Refused all","13:50"],["rc-0448","ostra-hotels.example","Accepted all","13:41"]];
const CL=[["Larkfield Outdoor","2 sites · FR, BE","bad","1 call before choice"],["Mirabel Tea","1 site · DE","ok","Clean for 30 days"],["Haldane Books","1 site · UK","wait","Policy text in review"],["Ostra Hotels","3 sites · ES, PT","ok","Clean for 12 days"],["Penrose Dental","1 site · IE","ok","Handed off 4 Nov"]];
const BAD=new Set([3,9,16]);
const $=s=>document.querySelector(s),el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
function note(e){const n=$("#note");n.replaceChildren(el("span","st "+e.s,e.l),el("h2",null,e.who),el("p",null,e.n));const dl=el("dl");[["At",e.t+" s"],["Category",e.k]].forEach(([a,b])=>dl.append(el("dt",null,a),el("dd",null,b)));n.append(dl)}
function ledger(){const L=$("#ledger");EV.forEach((e,i)=>{const li=el("li");li.style.animationDelay=(i*50)+"ms";
 if(e.cut){li.className="cut";li.textContent=e.cut;L.append(li);return}
 const b=el("button");b.setAttribute("aria-pressed","false");const w=el("span","what");w.append(el("b",null,e.who),el("span",null,e.k));
 b.append(el("span","ts",e.t+"s"),el("span","dot "+e.s),w,el("span","st "+e.s,e.l));
 b.addEventListener("click",()=>{L.querySelectorAll("button").forEach(x=>x.setAttribute("aria-pressed","false"));b.setAttribute("aria-pressed","true");note(e)});
 li.append(b);L.append(li)});L.querySelectorAll("button")[2].click()}
function records(){REC.forEach(r=>{const tr=el("tr");r.forEach(c=>tr.append(el("td",null,c)));$("#rec").append(tr)})}
function cards(){CL.forEach(([n,m,s,l])=>{const li=el("li");li.append(el("h3",null,n),el("p",null,m),el("span","st "+s,l));$("#cards").append(li)})}
function bars(){for(let d=1;d<=30;d++){const i=el("i",BAD.has(d)?"x":"");i.style.height=(BAD.has(d)?100:30+((d*37)%50))+"%";i.style.animationDelay=(d*15)+"ms";$("#bars").append(i)}}
function go(v){document.querySelectorAll("[data-p]").forEach(p=>p.hidden=p.dataset.p!==v);document.querySelectorAll("[data-v]").forEach(b=>b.dataset.v===v?b.setAttribute("aria-current","page"):b.removeAttribute("aria-current"))}
document.addEventListener("DOMContentLoaded",()=>{ledger();records();cards();bars();
 document.querySelectorAll("[data-v]").forEach(b=>b.addEventListener("click",()=>go(b.dataset.v)));
 document.querySelectorAll("[data-device]:not(html)").forEach(b=>b.addEventListener("click",()=>{document.documentElement.dataset.device=b.dataset.device;document.querySelectorAll("button[data-device]").forEach(x=>x.setAttribute("aria-pressed",x===b))}));
 const t=$("[data-theme-btn]");t.addEventListener("click",()=>{const r=document.documentElement,d=r.dataset.theme==="dark";r.dataset.theme=d?"light":"dark";t.textContent=d?"Dark":"Light";t.setAttribute("aria-label","Switch to "+(d?"dark":"light")+" theme")})});
