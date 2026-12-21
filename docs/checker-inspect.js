// All evidence comes from the saved projection. No additional requests or AI calls.
(() => {
  const el = (tag, cls, ...children) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    node.append(...children.filter(c => c != null));
    return node;
  };
  const list = x => Array.isArray(x) ? x : [];
  const sequence = {issue:0,conditional:1,insufficient:2,verified:3};
  const labels = {verified:"Passed",issue:"Issue",conditional:"Review",insufficient:"Missing"};
  const stages = {initial:"First visit",reject:"Refuse",accept:"Accept",withdraw:"Withdraw",partial:"Analytics only"};
  const stage = id => (id.startsWith("mobile") ? "Phone · " : "Desktop · ") +
    (id === "mobile" ? stages.initial : stages[id.replace(/^mobile-/,"")] || "Visit");
  const text = (names, empty = "None seen") => list(names).length ? [...new Set(names)].join(", ") : empty;
  function matrix(headers, rows) {
    const table = el("table", "i11-table", el("thead", "", el("tr","", ...headers.map(h => el("th","",h)))),
      el("tbody","",...rows.map(row => el("tr","",...row.map((v,i) => el(i ? "td" : "th","",v))))));
    const wrap = el("div","i11-scroll",table);
    wrap.tabIndex=0;
    wrap.setAttribute("role","region");
    wrap.setAttribute("aria-label",headers.join(", "));
    return wrap;
  }
  function scorecard(data, show) {
    const {score,confirmed,coverage,dimensions} = window.auditScore11(data);
    const checks = dimensions.flatMap(d=>d.checks);
    const count = checks.filter(c=>c.status === "issue").length;
    const passed = checks.filter(c=>c.status === "verified").length;
    const box = el("section","i11-card",el("div","i11-head",
      el("div","",el("h3","","Technical assessment"),el("p","",passed+" checks passed · "+count+" flagged · "+(checks.length-passed-count)+" open")),
      el("div","i11-grade", el("strong","",score == null ? (coverage ? confirmed+" pts verified" : "Partial data") : score+"/100"),
        el("span","",score == null ? coverage+"% coverage · partial" : coverage+"% evidence coverage"))));
    for (const d of dimensions) {
      const strip = el("span","i11-strip");
      strip.setAttribute("aria-hidden","true");
      for (const c of d.checks) strip.append(el("span","i11-"+c.status));
      const line = el("details","i11-dimension",el("summary","",el("strong","",d.label),el("span","i11-weight",d.weight+"% weight"), strip,
        el("span","i11-num",d.score == null ? d.verified+" of "+d.total+" passed" : d.score+"/100")));
      const body = el("div","i11-checks");
      for (const c of [...d.checks].sort((a,b)=>sequence[a.status]-sequence[b.status])) {
        const btn = el("button","i11-go",stage(c.scenario));
        btn.type="button";
        btn.disabled = !list(data.results).some(r=>r.scenario===c.scenario && r.observed);
        btn.addEventListener("click",()=>show(c.scenario));
        body.append(el("div","i11-check",btn,el("b","i11-"+c.status,labels[c.status]),el("span","",c.reason)));
      }
      line.append(body);
      box.append(line);
    }
    box.append(el("p","i11-key",...Object.entries(labels).map(([id,label])=>el("span","i11-"+id,label))),
      el("details","i11-help",el("summary","","What counts toward the score?"),
      el("p","","Open a row to inspect the evidence for each device. Only verified results and issues count. Each check carries an equal share of its row’s weight. A request alone cannot prove a visitor was identified."),
      el("p","","With partial evidence, verified points are the weight of passed checks, rounded down. Open questions may add points. A total requires 70% weighted coverage and 70% coverage each for saved choices and storage. A perfect result requires full evidence. This assessment describes the replay and cannot certify compliance.")));
    return box;
  }
  function pages(data) {
    const kinds = {product:"Product or service",landing:"Landing page",contact:"Contact",booking:"Booking entry",checkout:"Checkout entry"};
    const box = el("section","i11-card",el("h3","","Across the site"));
    if(!data.pageChecks.length) {
      box.append(el("p","","No eligible public links were found. Only the submitted page was checked."));
      return box;
    }
    const rows = [];
    const first = data.results.find(r=>r.scenario==="initial");
    const home = new Set(list(first?.requests));
    for(const p of data.pageChecks) {
      const a=p.initial, b=p.reject;
      rows.push([kinds[p.kind] || "Linked page",
        !a ? (p.reason === "budget" ? "Scan limit reached" : "Page unavailable") : a.cmp || "Not identified",
        !a || !first?.observed ? "Unavailable" : text(a.requests.filter(v=>!home.has(v))),
        !a ? "Unavailable" : a.incompleteStores?.length ? "Partial evidence" : text(a.writes),
        !b ? "Refusal unobserved" : b.incompleteStores?.length ? "Partial evidence" : text(b.writes)]);
    }
    box.append(el("p","","Fresh desktop visits. Compare request vendors with the submitted page and recognized storage changes at each step. These visits are separate from the score."),
      matrix(["Page type","Banner","Additional vendors","Before choice","After refusal"],rows));
    return box;
  }
  function traces(data) {
    const panel=el("details","i11-card i11-traces",el("summary","","Request types and storage writers"));
    let count=0;
    for (const r of data.results) {
      const f=r.observations?.forensics;
      if (!f || !r.observed) continue;
      count++;
      const section=el("details","i11-help",el("summary","",stage(r.scenario)+" · "+f.requests.length+" requests"+(f.truncated?" · partial":"")));
      if(f.requests.length) section.append(matrix(["Time","Service","Request type","Google command order","Field categories"],f.requests.map(q=>[
        q.ms+" ms",q.vendor,q.kind,q.consentOrder.replaceAll("-"," "),text(q.identifiers)])));
      const changes=list(r.observations.lifecycle).filter(e=>["created","expiry-extended"].includes(e.action));
      if(changes.length) section.append(matrix(["Storage","Service","Change","Observed writer"],changes.map(e=>[e.store,e.vendor,e.action,e.writer || "Unknown"])));
      panel.append(section);
    }
    if(!count)return null;
    panel.insertBefore(el("p","","Times start at navigation. Named fields may be empty. Only a matching write and storage change can identify a writer. Google command order can be unknown if timing is incomplete."),panel.children[1]);
    return panel;
  }
  const reasons={"timeout":"time limit","provider":"provider unavailable","rate-limit":"rate limit","model":"model unavailable","quota":"usage limit","invalid-output":"invalid response","truncated":"incomplete response","metering":"usage recording unavailable"};
  window.renderInspector11=(root,data,{sample,dashboard,ai})=>{
    const nav=root.querySelector(".cr-jump");
    if(!nav || !window.auditScore11) return;
    const select=nav.querySelector("select");
    const view=el("details","i11-view",el("summary","","Explore the visual timeline"));
    const mount=el("div","");
    let player;
    view.append(mount);
    const init=()=>player ||= window.renderVisual11(mount,data);
    view.addEventListener("toggle",()=>{if(view.open)init();});
    function show(id) {
      view.open=true;
      const v=init();
      Object.assign(v.state,{scenario:id,device:id.startsWith("mobile")?"phone":"desktop",purpose:"",vendor:"",i:0});
      v.update();
      view.querySelector("summary").focus();
    }
    const card=scorecard(data,show);
    card.id="technical-assessment";
    card.tabIndex=-1;
    nav.after(card);
    const link=nav.querySelector("a");
    if(link)link.href="#"+card.id;
    if(select?.options[1])select.options[1].value=card.id;
    const a=el("a","","Timeline");
    view.id="visual-timeline";
    view.tabIndex=-1;
    a.href="#"+view.id;
    a.onclick=()=>{view.open=true;};
    nav.insertBefore(a,link?.nextSibling || select);
    if(select) {
      select.add(new Option("Timeline",view.id),2);
      select.addEventListener("change",()=>{if(select.value===view.id)view.open=true;},true);
    }
    card.after(view);
    const trace=traces(data);
    if(trace)view.after(trace);
    if(Array.isArray(data.pageChecks))card.after(pages(data));
    if(!sample && window.renderMigrate11) {
      const draft=el("section","i11-draft");
      window.renderMigrate11(draft,data,dashboard);
      (trace||view).after(draft);
    }
    if(ai && data.ai) {
      const why=reasons[data.ai.reviewReason || data.ai.reason];
      const note=ai.review==="unavailable" ? "Independent review unavailable" : ai.status==="unavailable" ? "AI guidance unavailable" : "";
      if(note)card.append(el("p","i11-note",note+(why?" ("+why+")":"")+". The technical checks still apply."));
      else if(data.ai.rankingFallback)card.append(el("p","i11-note","The AI ranking used a fallback model."));
      else if(data.ai.reviewFallback)card.append(el("p","i11-note","The secondary review used a fallback model."));
    }
  };
})();
