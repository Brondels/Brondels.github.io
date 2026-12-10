/* Card artwork loader v9.
   Use native image lazy loading: assign src immediately, even before a card
   is attached to the document. No IntersectionObserver or custom image queue
   can strand visible cards without a URL. Cache is the primary source. */
(function(){
"use strict";
const BASE="https://bykbzpwkebcfjzsslnrl.supabase.co/functions/v1/card-art";
const current=new WeakMap();
// Track only images awaiting decode. Release immediately on load, replacement or removal.
const objectUrls=new Map();
function release(img){
 const url=objectUrls.get(img);
 if(!url)return;
 objectUrls.delete(img);
 URL.revokeObjectURL(url);
}
if(typeof MutationObserver!=='undefined'){
 new MutationObserver(records=>{
  if(!objectUrls.size||!records.some(record=>record.removedNodes.length))return;
  for(const img of objectUrls.keys())if(!img.isConnected)release(img);
 }).observe(document,{childList:true,subtree:true});
}
const MAX_RETRIES_PER_IMAGE=3;
const MAX_PAGE_RETRIES=24;
let pageRetries=0;
let sequence=0;
const pending=[];
let active=0, blockedUntil=0, temporaryFailures=0, wakeTimer;
function pump(){
 clearTimeout(wakeTimer);
 while(active<4 && pending.length){
  const wait=blockedUntil-Date.now();
  if(wait>0){wakeTimer=setTimeout(pump,wait);return;}
  const next=pending.shift();
  if(!next.live())continue;
  active++;
  next.run().finally(()=>{active--;pump();});
 }
}
function cooldown(header){
 const seconds=Number(header);
 const delay=header && Number.isFinite(seconds)?seconds*1000:Date.parse(header)-Date.now();
 blockedUntil=Math.max(blockedUntil, Date.now()+(Number.isFinite(delay)?Math.max(1000,delay):2000));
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
function set(img,c,version="normal",back=false){
 release(img);
 const token=++sequence;
 current.set(img,token);
 const label=String(c.n||"Карта")+" ("+String(c.s||"").toUpperCase()+" #"+String(c.c||"")+")";
 const number=String(c.c||"").trim().toLowerCase();
 const primary=BASE.replace("/functions/v1/card-art","/storage/v1/object/public/mtg-art-cache/")+encodeURIComponent(String(c.s||"").toLowerCase())+"/"+encodeURIComponent(encodeURIComponent(number))+"/"+(version==="art_crop"?"art_crop":"normal")+(back?"-back":"")+".jpg";
 const backup=cachedUrl(c,version,back);
 const live=()=>current.get(img)===token && img.isConnected;
 img.alt=label;
 img.title=label;
 img.loading="lazy";
 img.decoding="async";
 img.dataset.fallback="false";
 let failures=0;
 function enqueue(){
  if(!live())return;
  pending.push({live,run});
  pump();
 }
 async function run(){
  try{
   const response=await fetch(backup,{signal:AbortSignal.timeout(20000)});
   if(response.status===429 || (response.status===503 && response.headers.has('Retry-After')))cooldown(response.headers.get('Retry-After'));
   if(!live())return;
   if([400,404,410].includes(response.status)){
    img.onerror=null;
    img.dataset.fallback='unavailable';
    img.title=label+' — изображение недоступно';
    img.src=unavailable;
    return;
   }
   if(!response.ok)throw Error('HTTP '+response.status);
   temporaryFailures=0;
   const blob=await response.blob();
   if(!live())return;
   const objectUrl=URL.createObjectURL(blob);
   objectUrls.set(img,objectUrl);
   img.onload=()=>{if(objectUrls.get(img)===objectUrl)release(img);img.onload=null;};
   img.onerror=()=>{if(objectUrls.get(img)===objectUrl)release(img);retry();};
   img.src=objectUrl;
  }catch{
   if(++temporaryFailures>=3)blockedUntil=Math.max(blockedUntil,Date.now()+2000);
   retry();
  }
 }
 function retry(){
  if(!live())return;
  if(failures>=MAX_RETRIES_PER_IMAGE||pageRetries>=MAX_PAGE_RETRIES){
   img.onerror=null;
   img.onload=null;
   img.dataset.fallback='unavailable';
   img.title=label+' — изображение временно недоступно';
   img.src=unavailable;
   return;
  }
  failures++;
  pageRetries++;
  img.dataset.fallback='retrying';
  img.title=label+' — повторная загрузка';
  const delay=1000*2**failures;
  setTimeout(enqueue,delay+Math.floor(Math.random()*delay/2));
 }
 img.onload=null;
 img.onerror=()=>{
  img.onerror=null;
  img.dataset.fallback='true';
  enqueue();
 };
 // This assignment is intentional: it must happen immediately, not in an
 // IntersectionObserver callback. The browser handles offscreen laziness.
 img.src=primary;
}
window.MTG_CARD_IMAGES={set,exactUrl,proxyUrl,cachedUrl};
})();