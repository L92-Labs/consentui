import {requestVendor} from "../public/signals.js";

// Operator inventory only. Never resolve or fetch hosts from untrusted pages.
const host=/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
export function inventoryMap(raw,aliases=false){
  let rows;
  try {rows=typeof raw==="string"?JSON.parse(raw || "{}"):raw??{};}catch{throw Error("Expected a host mapping");}
  if(!rows || Array.isArray(rows)||typeof rows!=="object"||Object.keys(rows).length>500)throw Error("Invalid host mapping");
  const map=new Map();
  for(const [key,value] of Object.entries(rows)){
    if(!host.test(key)||typeof value!=="string"||!(aliases?host.test(value):["analytics","replay","marketing","necessary","review"].includes(value)))throw Error("Invalid host mapping entry");
    map.set(key,value);
  }
  return map;
}

export function canonicalVendor(url,aliases){
  if(!aliases.has(url.hostname))return;
  const target=new URL(url.href),seen=new Set();
  while(aliases.has(target.hostname)){
    if(seen.has(target.hostname)||seen.size>=12)return;
    seen.add(target.hostname);
    target.hostname=aliases.get(target.hostname);
  }
  return requestVendor(target);
}

export function observer19(options){
 const aliases=inventoryMap(options.cnames,true),labels=inventoryMap(options.hostLabels);
 const requests=new Map(), mapped=new Set(),containers=new Set();
 let loads=0;
 return {
  reset(){requests.clear();mapped.clear();containers.clear();loads=0;},
  request(url,name,origin,type){
    const via=canonicalVendor(url,aliases);
    if(via)mapped.add(via);
    if((name||via)==="Google Tag Manager" && url.pathname==="/gtm.js"){
      loads++;
      const id=url.searchParams.get("id");
      if(/^GTM-[A-Z0-9]{3,20}$/.test(id)&&containers.size<100)containers.add(id);
    }
    if(!name&&!via&&url.origin!==origin&&host.test(url.hostname)&&requests.size<150 && ["script","image","xhr","fetch","ping","document"].includes(type))
      requests.set(url.hostname,labels.get(url.hostname)||"unclassified");
    return via;
  },
  result(){
   return {aliasVendors:[...mapped],unrecognized:[...requests].map(([host,category])=>({host,category})),
    tagManager:{loads,containers:containers.size,possibleDuplicate:loads>containers.size && containers.size>0}};
  }
 };
}

// Diagnostic context only. Count API families, without reading arguments or return values.
export async function instrument(page){
 await page.addInitScript(()=>{
   if(window!==window.top)return;
   const seen=new Set();
   for(const [klass,method,label] of [
    ["HTMLCanvasElement","toDataURL","canvas"],["CanvasRenderingContext2D","getImageData","canvas"],
    ["WebGLRenderingContext","getParameter","webgl"],["WebGL2RenderingContext","getParameter","webgl"],
    ["OfflineAudioContext","startRendering","audio"],["MediaDevices","enumerateDevices","media"],
    ["FontFaceSet","check","fonts"]
   ]){
     try{
      const proto=window[klass]?.prototype;
      if(typeof proto?.[method]!=="function")continue;
      const original=proto[method];
      proto[method]=function(...args){seen.add(label);return Reflect.apply(original,this,args);};
     }catch{}
   }
   Object.defineProperty(window,"__cuDiagnosticFamilies",{value:()=>[...seen]});
 });
}
export async function families(page){
 const list=await page.evaluate(()=>window.__cuDiagnosticFamilies?.()||[]).catch(()=>[]);
 return ["canvas","webgl","audio","media","fonts"].filter(k=>Array.isArray(list)&&list.includes(k));
}

export function compareChoices(rows){
 const first=rows.find(r=>r.scenario==="initial");
 if(!first?.complete)return [];
 const before=new Set(first.requestMatches);
 return rows.filter(r=>r!==first&&r.complete).map(r=>({
   scenario:r.scenario,
   firstSeen:r.requestMatches.filter(n=>!before.has(n)),
   repeated:r.requestMatches.filter(n=>before.has(n)),
   notObserved:[...before].filter(n=>!r.requestMatches.includes(n)),
 }));
}
