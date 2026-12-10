/* Card artwork loader.
   Use native image lazy loading: assign src immediately, even before a card
   is attached to the document. No IntersectionObserver or custom image queue
   can strand visible cards without a URL. Cache is the primary source. */
(function(){
"use strict";
const BASE="https://bykbzpwkebcfjzsslnrl.supabase.co/functions/v1/card-art";
const current=new WeakMap();
const jobs=new Map();
const failures=new Map();
const MAX_ART_ATTEMPTS=4;
const MAX_PAGE_RETRIES=24;
const NEGATIVE_TTL_MS=5*60*1000;
let pageRetries=0;
const pending=[];
let active=0, blockedUntil=0, temporaryFailures=0, wakeTimer;

function live(subscriber){
 return current.get(subscriber.img)===subscriber&&subscriber.img.isConnected;
}
function discard(job){
 clearTimeout(job.timer);
 jobs.delete(job.primary);
}
function release(subscriber){
 if(!subscriber.objectUrl)return;
 const {img,objectUrl}=subscriber;
 subscriber.objectUrl=null;
 img.onload=null;
 img.onerror=null;
 URL.revokeObjectURL(objectUrl);
}
function unsubscribe(subscriber){
 const job=subscriber.job;
 if(!job)return;
 release(subscriber);
 subscriber.job=null;
 job.subscribers.delete(subscriber);
 if(!job.inFlight&&!job.subscribers.size)discard(job);
}
if(typeof MutationObserver!=='undefined'){
 new MutationObserver(records=>{
  if(!jobs.size||!records.some(record=>record.removedNodes.length))return;
  for(const job of jobs.values())for(const subscriber of job.subscribers){
   if(!live(subscriber))unsubscribe(subscriber);
  }
 }).observe(document,{childList:true,subtree:true});
}

function enqueue(job){
 pending.push(job);
 pump();
}
function pump(){
 clearTimeout(wakeTimer);
 while(active<4&&pending.length){
  const job=pending[0];
  if(jobs.get(job.primary)!==job){pending.shift();continue;}
  for(const subscriber of job.subscribers)if(!live(subscriber))unsubscribe(subscriber);
  if(!job.subscribers.size){pending.shift();continue;}
  const wait=blockedUntil-Date.now();
  if(wait>0){wakeTimer=setTimeout(pump,wait);return;}
  pending.shift();
  active++;
  run(job).finally(()=>{active--;pump();});
 }
}
function cooldown(header){
 const seconds=Number(header);
 const delay=header && Number.isFinite(seconds)?seconds*1000:Date.parse(header)-Date.now();
 blockedUntil=Math.max(blockedUntil, Date.now()+(Number.isFinite(delay)?Math.min(2147483647,Math.max(1000,delay)):2000));
}
function exactUrl(c,kind="normal",back=false){
 const set=encodeURIComponent(String(c.s||"").toLowerCase());
 const number=encodeURIComponent(String(c.c||""));
 return "https://api.scryfall.com/cards/"+set+"/"+number+"?format=image&version="+(kind==="art_crop"?"art_crop":"normal")+(back?"&face=back":"");
}
function cachedUrl(c,kind="normal",back=false){
 const params=new URLSearchParams({
  s:String(c.s||"").toLowerCase(),
  c:String(c.c||""),
  v:kind==="art_crop"?"art_crop":"normal"
 });
 if(back)params.set("b","1");
 return BASE+"?"+params.toString();
}
function proxyUrl(url){
 try {
  const match=new URL(url).pathname.match(/^\/cards\/([^/]+)\/([^/]+)$/);
  if(!match)return url;
  return cachedUrl({s:decodeURIComponent(match[1]),c:decodeURIComponent(match[2])},
   new URL(url).searchParams.get("version")||"normal",
   new URL(url).searchParams.get("face")==="back");
 }catch{return url;}
}
function missingArt(){
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="480" height="670" viewBox="0 0 480 670"><rect width="480" height="670" fill="#141b25"/><rect x="15" y="15" width="450" height="640" rx="18" fill="none" stroke="#84704d" stroke-width="2"/><text x="240" y="325" font-family="Arial,sans-serif" font-size="21" fill="#e1cfad" text-anchor="middle">Изображение</text><text x="240" y="357" font-family="Arial,sans-serif" font-size="21" fill="#e1cfad" text-anchor="middle">недоступно</text></svg>';
 return "data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg);
}
const unavailable=missingArt();
function failureFor(primary){
 const previous=failures.get(primary);
 if(previous&&previous.expiresAt>Date.now())return previous;
 failures.delete(primary);
}
function exhausted(failure){
 return failure&&(failure.missing||failure.count>=MAX_ART_ATTEMPTS||pageRetries>=MAX_PAGE_RETRIES);
}
function stop(job,missing){
 for(const subscriber of job.subscribers){
  const {img,label}=subscriber;
  unsubscribe(subscriber);
  if(!live(subscriber))continue;
  img.dataset.fallback='unavailable';
  img.title=label+(missing?' — изображение недоступно':' — изображение временно недоступно');
  img.src=unavailable;
 }
}
function retry(job,missing=false){
 const count=(failureFor(job.primary)?.count||0)+1;
 const delay=1000*2**count;
 const wait=delay+Math.floor(Math.random()*delay/2);
 const now=Date.now();
 const retryAt=now+(missing?0:wait);
 const failure={count,missing,retryAt,expiresAt:Math.max(now+NEGATIVE_TTL_MS,retryAt,blockedUntil)};
 failures.set(job.primary,failure);
 if(exhausted(failure)){stop(job,missing);return;}
 for(const subscriber of job.subscribers){
  if(!live(subscriber)){unsubscribe(subscriber);continue;}
  subscriber.img.dataset.fallback='retrying';
  subscriber.img.title=subscriber.label+' — повторная загрузка';
 }
 if(job.subscribers.size)job.timer=setTimeout(()=>enqueue(job),wait);
}
function show(job,subscriber){
 if(!live(subscriber)){unsubscribe(subscriber);return;}
 const {img}=subscriber;
 const blob=job.blob;
 const url=URL.createObjectURL(blob);
 subscriber.objectUrl=url;
 // A native Storage read already started. Decode the shared fallback immediately.
 img.loading='eager';
 img.onload=()=>{
  if(subscriber.objectUrl!==url)return;
  failures.delete(job.primary);
  img.dataset.fallback='true';
  img.title=subscriber.label;
  unsubscribe(subscriber);
 };
 img.onerror=()=>{
  if(subscriber.objectUrl!==url)return;
  job.blob=null;
  for(const waiting of job.subscribers)release(waiting);
  retry(job);
 };
 img.src=url;
}
async function run(job){
 const failure=failureFor(job.primary);
 if(exhausted(failure)){stop(job,failure.missing);return;}
 if(failure?.retryAt>Date.now()){
  job.timer=setTimeout(()=>enqueue(job),failure.retryAt-Date.now());
  return;
 }
 if(failure)pageRetries++;
 job.inFlight=true;
 try{
  const response=await fetch(job.backup,{signal:AbortSignal.timeout(20000)});
  if(response.status===429||(response.status===503&&response.headers.has('Retry-After')))cooldown(response.headers.get('Retry-After'));
  if([400,404,410].includes(response.status)){retry(job,true);return;}
  if(!response.ok)throw Error('HTTP '+response.status);
  job.blob=await response.blob();
  temporaryFailures=0;
  for(const subscriber of job.subscribers)show(job,subscriber);
 }catch{
  if(++temporaryFailures>=3)blockedUntil=Math.max(blockedUntil,Date.now()+2000);
  retry(job);
 }finally{
  job.inFlight=false;
  if(!job.subscribers.size)discard(job);
 }
}
function subscribe(subscriber,primary,backup){
 let job=jobs.get(primary);
 const start=!job;
 if(start){
  job={primary,backup,subscribers:new Set(),inFlight:false,blob:null,timer:null};
  jobs.set(primary,job);
 }
 subscriber.job=job;
 job.subscribers.add(subscriber);
 if(start)enqueue(job);
 else if(job.blob)show(job,subscriber);
}
function set(img,c,version="normal",back=false){
 const previous=current.get(img);
 if(previous)unsubscribe(previous);
 const label=String(c.n||"Карта")+" ("+String(c.s||"").toUpperCase()+" #"+String(c.c||"")+")";
 const number=String(c.c||"").trim().toLowerCase();
 const primary=BASE.replace("/functions/v1/card-art","/storage/v1/object/public/mtg-art-cache/")+encodeURIComponent(String(c.s||"").toLowerCase())+"/"+encodeURIComponent(encodeURIComponent(number))+"/"+(version==="art_crop"?"art_crop":"normal")+(back?"-back":"")+".jpg";
 const subscriber={img,label,job:null,objectUrl:null};
 current.set(img,subscriber);
 img.alt=label;
 img.title=label;
 img.loading="lazy";
 img.decoding="async";
 img.dataset.fallback="false";
 img.onload=()=>{
  if(!live(subscriber))return;
  failures.delete(primary);
  img.onload=null;
  img.onerror=null;
 };
 img.onerror=()=>{
  if(!live(subscriber))return;
  img.onload=null;
  img.onerror=null;
  img.dataset.fallback='true';
  subscribe(subscriber,primary,cachedUrl(c,version,back));
 };
 // Native lazy loading applies even when set() runs before the card is attached.
 img.src=primary;
}
window.MTG_CARD_IMAGES={set,exactUrl,proxyUrl,cachedUrl};
})();