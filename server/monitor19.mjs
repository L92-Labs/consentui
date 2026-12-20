// Compare completed UTC weeks on the same published revision, as in Insights.
export async function rateAnomaly(db,id,revision,now=Date.now()){
 const day=86400000, end=Math.floor(now/day)*day;
 const {results}=await db(`SELECT created>=? AS recent, COUNT(*) AS n,
 SUM(CASE WHEN json_extract(payload,'$.choice.analytics') OR json_extract(payload,'$.choice.preferences')
 OR json_extract(payload,'$.choice.marketing') OR json_extract(payload,'$.choice.replay') THEN 1 ELSE 0 END) AS grants
 FROM receipts WHERE project=? AND created>=? AND created<? AND json_extract(payload,'$.revision')=? GROUP BY recent`,
 end-7*day,id,end-14*day,end,revision).all();
 return results.length===2 && results.every(r=>r.n>=30) &&
 Math.abs(results[0].grants/results[0].n-results[1].grants/results[1].n)>=.15-1e-12;
}
export function validVisual(v){
 return v && ["compared","changed","missing"].every(k=>Number.isInteger(v[k]) && v[k]>=0 && v[k]<=5) && v.changed<=v.compared && v.compared+v.missing<=5;
}
export async function annotateRun(db,id,revision,report){
 if(report.state==="unavailable")return;
 if(await rateAnomaly(db,id,revision))report.rateAnomaly=true;
 if(report.rateAnomaly || report.visual?.changed || report.visual?.missing)report.state="review";
 const rows=report.checks;
 if(!rows.length||rows.some(r=>!r.complete))return;
 const previous=await db(`SELECT report FROM audits WHERE project=? AND revision=? AND
 COALESCE(json_extract(report,'$.runner'),'')=? ORDER BY seq DESC LIMIT 10`,id,revision,report.runner||"").all();
 const prior=previous.results.map(r=>JSON.parse(r.report)).find(p=>p.checks?.length===rows.length &&
 p.coverage?.pages===report.coverage?.pages && p.coverage?.inventory===report.coverage?.inventory &&
 p.checks.every((r,i)=>r.complete && rows[i].scenario===r.scenario));
 if(!prior)return;
 const known=new Set(prior.checks.flatMap(c=>c.matches));
 const added=new Set(rows.flatMap(c=>c.matches).filter(name=>!known.has(name)));
 if(added.size){report.newVendorCount=added.size; report.state="review";}
}
