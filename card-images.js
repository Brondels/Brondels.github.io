/* Card artwork loader v9.
   Use native image lazy loading: assign src immediately, even before a card
   is attached to the document. No IntersectionObserver or custom image queue
   can strand visible cards without a URL. Cache is the primary source. */
(function(){
"use strict";
const BASE="https://bykbzpwkebcfjzsslnrl.supabase.co/functions/v1/card-art";
const current=new WeakMap();
let sequence=0;
let lastFallback=0;
let fallbackFailures=0;
let fallbackBlockedUntil=0;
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
 const token=++sequence;
 current.set(img,token);
 const label=String(c.n||"Карта")+" ("+String(c.s||"").toUpperCase()+" #"+String(c.c||"")+")";
 const number=String(c.c||"").trim().toLowerCase();
 const primary=BASE.replace("/functions/v1/card-art","/storage/v1/object/public/mtg-art-cache/")+encodeURIComponent(String(c.s||"").toLowerCase())+"/"+encodeURIComponent(encodeURIComponent(number))+"/"+(version==="art_crop"?"art_crop":"normal")+(back?"-back":"")+".jpg";
 const backup=cachedUrl(c,version,back);
 let stage=0;
 img.alt=label;
 img.title=label;
 img.loading="lazy";
 img.decoding="async";
 img.dataset.fallback="false";
 function unavailableImage(){
  if(current.get(img)!==token)return;
  img.onload=null;
  img.onerror=null;
  img.dataset.fallback="unavailable";
  img.title=label+" — изображение недоступно";
  img.src=unavailable;
 }
 img.onload=()=>{
  if(current.get(img)!==token)return;
  img.title=label+(stage===1?" — резервное изображение":"");
  if(stage===1){fallbackFailures=Math.max(0,fallbackFailures-1);}
 };
 let retries=0;
 img.onerror=()=>{
  if(current.get(img)!==token)return;
  if(stage===1){fallbackFailures++;if(fallbackFailures>=3)fallbackBlockedUntil=Date.now()+60000;}
  if(retries>=3){unavailableImage();return;}
  const delay=retries===0?0:Math.min(60000,2000*Math.pow(4,retries-1));
  retries++;stage=1;img.dataset.fallback="true";
  const start=Math.max(Date.now()+delay,lastFallback+550,fallbackBlockedUntil);
  lastFallback=start;
  setTimeout(()=>{
   if(current.get(img)!==token||!img.isConnected)return;
   img.src=backup+(retries>1?"&retry="+retries:"");
  },Math.max(0,start-Date.now()));
 };
 // This assignment is intentional: it must happen immediately, not in an
 // IntersectionObserver callback. The browser handles offscreen laziness.
 img.src=primary;
}
window.MTG_CARD_IMAGES={set,exactUrl,proxyUrl,cachedUrl};
})();