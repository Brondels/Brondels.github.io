'use strict';
// Bounded read-only 70-visitor HTTP test: maximum 665 GETs, no direct Scryfall.
const fs=require('node:fs');
const {performance}=require('node:perf_hooks');
const USERS=70,SITE='https://brondels.github.io',SUPA='https://bykbzpwkebcfjzsslnrl.supabase.co';
const configText=fs.readFileSync('config.js','utf8').trim();
if(!configText.startsWith('window.MTG_CONFIG='))throw Error('Missing public configuration');
const CONFIG=JSON.parse(configText.slice('window.MTG_CONFIG='.length).replace(/;\s*$/,''));
if(CONFIG.url!==SUPA||!CONFIG.key)throw Error('Unexpected public configuration');
const apiHeaders={apikey:CONFIG.key,Accept:'application/json'};
const records=[],validated={homepage:0,collection:0,revision:0,images:0,metadata:0};
function parseJson(bytes){return JSON.parse(bytes.toString('utf8'));}
function pctl(values,p){if(!values.length)return null;const arr=[...values].sort((a,b)=>a-b);return Math.round(arr[Math.ceil(arr.length*p/100)-1]);}
function stats(arr){
 const success=arr.filter(r=>r.ok),times=success.map(r=>r.ms);
 return {requests:arr.length,success:success.length,errors:arr.length-success.length,
   p50_ms:pctl(times,50),p95_ms:pctl(times,95),max_ms:times.length?Math.max(...times):null,
   body_bytes:arr.reduce((s,r)=>s+r.bytes,0)};
}
async function hit(user,kind,url,headers,validate){
 const start=performance.now();let status=0,bytes=0,error='',ct='',cache='';
 try{
  const response=await fetch(url,{
    method:'GET',redirect:'follow',
    headers:{...headers,'User-Agent':'BrondelsArchiveControlledLoadTest/1.0'},
    signal:AbortSignal.timeout(18000)
  });
  status=response.status;
  ct=response.headers.get('content-type')||'';
  cache=response.headers.get('cache-control')||'';
  const body=Buffer.from(await response.arrayBuffer());bytes=body.byteLength;
  if(status!==200)error='HTTP '+status;
  else if(validate)try{validate(body,ct);}catch(e){error='Invalid response: '+String(e.message).slice(0,160);}
 }catch(e){error=e.name==='TimeoutError'?'Timeout at 18 seconds':String(e.message||e).slice(0,160);}
 const record={user,kind,status,ms:Math.round(performance.now()-start),bytes,ok:!error,error,cache};
 records.push(record);return record;
}
function validateHtml(body,ct){
 if(!ct.includes('text/html')||!body.toString('utf8').includes('Brondels'))throw Error('HTML unavailable');
 validated.homepage++;
}
function validateJs(body){if(body.length<450||!body.toString('utf8').includes('function'))throw Error('Script incomplete');}
function validateImage(body,ct){
 if(!ct.startsWith('image/')||body.length<5000||body.length>5*1024*1024)throw Error('Image invalid');
 validated.images++;
}
function buildArt(p,variant){const [s,c]=p.split('/');return SUPA+'/functions/v1/card-art?s='+s+'&c='+c+'&v='+variant;}
async function visit(i){
 const home=await hit(i,'homepage',SITE+'/',{},validateHtml);if(!home.ok)return;
 const assets=[
  ['configuration',SITE+'/config.js',b=>{if(!b.toString('utf8').includes('window.MTG_CONFIG='))throw Error('Config missing');}],
  ['filters_js',SITE+'/card-filters.js?v=4',validateJs],
  ['images_js',SITE+'/card-images.js?v=9',validateJs],
  ['list_js',SITE+'/list-search.js',validateJs]
 ];
 const r=await Promise.all(assets.map(([kind,url,valid])=>hit(i,kind,url,{},valid)));
 if(r.some(x=>!x.ok))return;
 let knownRevision=null,numberOfCards=0;
 const collection=await hit(i,'collection',SUPA+'/rest/v1/collection_public?select=payload%2Crevision&id=eq.1',apiHeaders,b=>{
  const rows=parseJson(b),row=rows[0];
  if(!Array.isArray(rows)||!Array.isArray(row?.payload?.cards)||row.payload.cards.length<100||!Number.isInteger(row.revision))throw Error('Collection invalid');
  knownRevision=row.revision;numberOfCards=row.payload.cards.length;validated.collection++;
 });
 if(!collection.ok)return;
 const normals=['znr/261','fdn/696','soc/412','inr/286','one/249'];
 const crops=['2x2/258','2x2/233','2x2/188','2x2/205','pznr/67p'];
 const work=[
  hit(i,'normal_image',buildArt(normals[i%normals.length],'normal'),{},validateImage),
  hit(i,'gallery_image',buildArt(crops[i%crops.length],'art_crop'),{},validateImage),
  hit(i,'revision',SUPA+'/rest/v1/collection_public?select=revision&id=eq.1',apiHeaders,b=>{
    if(parseJson(b)[0]?.revision!==knownRevision)throw Error('Revision changed');
    validated.revision++;
  })
 ];
 if(i%2===0)work.push(hit(i,'shared_metadata',SUPA+'/functions/v1/card-meta',{},b=>{
  const m=parseJson(b);
  if(!m.metadata||m.remaining!==0||Object.keys(m.metadata).length<numberOfCards)throw Error('Shared metadata incomplete');
  validated.metadata++;
 }));
 await Promise.all(work);
}
(async()=>{
 const started=Date.now();
 await Promise.all(Array.from({length:USERS},(_,i)=>visit(i)));
 const elapsed=Date.now()-started;
 const byKind=Object.fromEntries([...new Set(records.map(r=>r.kind))].sort().map(k=>[k,stats(records.filter(r=>r.kind===k))]));
 const errors=records.filter(r=>!r.ok);
 const statuses=Object.fromEntries([...new Set(records.map(r=>r.status))].sort((a,b)=>a-b).map(k=>[k,records.filter(r=>r.status===k).length]));
 const report={
  test:'70 simultaneous read-only virtual visitors',users:USERS,
  maximum_expected_http_requests:665,elapsed_ms:elapsed,overall:stats(records),
  by_kind:byKind,statuses,validated,findings:errors.slice(0,30),
  assumptions:{cached_images_only:true,direct_scryfall_requests:0,real_browser:false,
    environment:'GitHub Actions single-region Node.js HTTP test'},
  timestamp:new Date().toISOString()
 };
 fs.writeFileSync('stress-results.json',JSON.stringify(report,null,2));
 console.log('STRESS_TEST_RESULT='+JSON.stringify(report));
 console.log('Visitors: '+USERS+' | Requests: '+report.overall.requests+' | Success: '+report.overall.success+' | Failed: '+report.overall.errors);
 console.log('Duration: '+elapsed+'ms | p95 successful HTTP: '+report.overall.p95_ms+'ms | statuses '+JSON.stringify(statuses));
 for(const [kind,v] of Object.entries(byKind))console.log(kind+': '+v.success+'/'+v.requests+' ok p50='+v.p50_ms+'ms p95='+v.p95_ms+'ms');
 if(errors.some(r=>[429,500,502,503,504].includes(r.status))||errors.length>records.length*.05){
  console.error('Critical errors, rate limiting, or more than 5% failed.');
  process.exitCode=1;
 }
})().catch(err=>{console.error(err);process.exitCode=1;});
