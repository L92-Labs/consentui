function art(){
  let lines=''
  for(let i=0;i<14;i++){
    const x=17+i*7, y=12+i*8
    lines+=`<path d="M${x-12} ${162+i*7} Q${x+3} ${144+i*5} ${x} 120 C${x-6} ${y-26},${226-x} ${y-26},${226-x} 120 Q${226-x} ${179+i*3} ${212-i*7} ${192+i*3}"/>`
  }
  return `<svg class="print" viewBox="-14 -16 260 286" aria-hidden="true"><circle cx="143" cy="100" r="97" fill="#efb99c"/><g transform="rotate(22 113 125)" stroke="currentColor" stroke-width="3.3" stroke-linecap="round" fill="none">${lines}</g></svg>`
}
function home(){
  return `<section class="cover"><div><small>Field guide &nbsp; / &nbsp; 01</small><h1>Consent,<br>in plain sight.</h1>
  <p>A self-hosted toolkit for cookie choices. Build a banner, check your tags and review consent across sites.</p>
  <a class="primary" href="#setup">Set up a site ↗</a></div>${art()}</section>
  <div class="title"><small>Workspace index</small><small>Fictional data</small></div>
  ${['Banner builder','Consent checker','Agency portfolio','Consent reports'].map((name,i)=>`<a class="entry" href="#${['builder','checker','agency','reports'][i]}"><small>0${i+1}</small><strong>${name}</strong><span>${['Edit wording and color','Inspect tracker behavior','Review client sites','Compare visitor choices'][i]}</span><mark>${['Draft','1 finding','3 sites','7 days'][i]}</mark>↗</a>`).join('')}`
}
const main=document.querySelector('main')
const sites=['alder.example','linen.example','mori.example']
let site=sites[0], heading='Your privacy choices', tint='default', choice='', period=7
const escapeText=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const domain=()=>escapeText(site)
function banner(){
  return `<article class="banner ${tint}"><small>${domain()}</small>
  <h2 id="preview">${escapeText(heading)}</h2>
  ${choice?`<p>${choice}</p><button data-choice="">Change choice</button>`:`<p>We use essential cookies to run this site. With your permission, we also measure visits.</p>
  <div class="actions"><button data-choice="Only essential cookies allowed.">Reject optional</button><button data-choice="Analytics and essential cookies allowed.">Accept all</button></div>`}</article>`
}
function field(){
  return `<label>Site domain<input name="domain" required maxlength="80" pattern="[a-zA-Z0-9.\\-]+[.][a-zA-Z]{2,}" title="Enter a domain such as alder.example" value="${domain()}"></label>`
}
function setup(){
  return `<form class="panel"><small>Step 1 of 2</small><h2>Add a site</h2>${field()}<button class="primary">Continue to builder ↗</button></form>
  <aside><h2>What happens next?</h2><p>Choose the wording and color of your banner. Try both choices before you run a sample check.</p><p>Changes last until you reload this page.</p></aside>`
}
function builder(){
  return `<div class="panel"><small>Step 2 of 2</small><h2>Banner settings</h2>
  <label>Headline<input id="heading" maxlength="52" value="${escapeText(heading)}"></label>
  <label>Button palette<select id="palette">${['default','forest','plum'].map(color=>`<option ${color===tint?'selected':''} value="${color}">${color[0].toUpperCase()+color.slice(1)}</option>`).join('')}</select></label>
  <a class="primary" href="#checker">Check this site ↗</a></div>
  <div class="stage"><div class="frame">${banner()}</div><small>Live preview</small></div>`
}
function checker(){
  return `<form class="panel">${field()}<p>Simulate a visit before consent and after rejection. No network requests.</p><button class="primary">Run sample check</button></form>
  <aside aria-live="polite" id="result"><h2>Tracker activity</h2><p>Run the sample to inspect two tags.</p></aside>`
}
function agency(){
  return `<div class="panel wide">${sites.map((name,i)=>`<div class="row"><strong>${name}</strong><mark>${i===1?'Review tag':'Ready'}</mark><button data-site="${i}">View report ↗</button></div>`).join('')}</div>`
}
function reports(){
  const rate=62+sites.indexOf(site)*3+(period===30?4:0)
  return `<div><small>${domain()}</small><h2>Visitor choices</h2><div class="actions">${[7,30].map(n=>`<button aria-pressed="${period===n}" data-period="${n}">${n} days</button>`).join('')}</div><p>Share of recorded decisions, including visitors who customized their settings.</p><a href="#agency">All client sites ↗</a></div>
  <div class="panel">${[['Accepted all',rate],['Rejected optional',90-rate],['Customized',10]].map(([name,value])=>`<div class="row">${name}<strong>${value}%</strong></div><progress aria-label="${name}" value="${value}" max="100"></progress>`).join('')}</div>`
}
const pages={setup:['Site setup',setup],builder:['Banner builder',builder],checker:['Consent checker',checker],agency:['Agency portfolio',agency],reports:['Consent reports',reports]}
function render(){
  const key=location.hash.slice(1)
  const page=Object.hasOwn(pages,key)?pages[key]:null
  document.querySelectorAll('nav a').forEach(a=>a.setAttribute('aria-current',a.hash===location.hash?'page':'false'))
  main.innerHTML=page?`<section class="workspace"><small>Demo · Fictional data</small><h1>${page[0]}</h1><div class="grid">${page[1]()}</div></section>`:home()
}
function refresh(){
  main.querySelector('.frame').innerHTML=banner()
}
document.querySelector('#mode').onclick=()=>{
  const root=document.documentElement
  root.dataset.mode=root.dataset.mode==='dark'?'light':'dark'
}
main.addEventListener('input',({target})=>{
  if(target.id==='heading'){heading=target.value;main.querySelector('#preview').textContent=heading}
  if(target.id==='palette'){tint=target.value;refresh()}
})
main.addEventListener('click',({target})=>{
  const data=target.dataset
  if(data.choice!==undefined){choice=data.choice;refresh();main.querySelector('[data-choice]').focus()}
  if(data.site!==undefined){site=sites[Number(data.site)];choice='';location.hash='reports'}
  if(data.period){period=Number(data.period);render();main.querySelector('[aria-pressed=true]').focus()}
})
main.addEventListener('submit',event=>{
  event.preventDefault()
  site=event.target.elements.domain.value
  choice=''
  if(location.hash==='#setup'){location.hash='builder';return}
  main.querySelector('#result').innerHTML=`<small>${domain()} · Fictional results</small><h2>1 tag needs review</h2><div class="row">Analytics <mark>Before consent</mark></div><div class="row">Advertising <mark>Blocked on reject</mark></div><p>Wait for analytics permission before loading the measurement tag.</p><a href="#builder">Back to builder ↗</a>`
})
window.addEventListener('hashchange',()=>{render();main.focus();window.scrollTo(0,0)})
render()
