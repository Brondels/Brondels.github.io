/* Brondels' Archive: deliberately rate-limited, lazy-loaded card art.
   Scryfall API has a per-IP request cap; do not blast it with dozens of
   simultaneous image redirects. A separate wsrv.nl proxy is the fallback.
   Data sent: public set code, collector number, and optionally card name.
   No private collection payload or pricing is sent. */
(function(){
"use strict";
const BASE_ACTIVE=4;
const BASE_GAP_MS=300;
const queue=[];
let active=0, lastStart=0, draining=false, directFailures=0, proxyFailures=0, networkPressure=0;
const loaded=new WeakMap();
let watcher=null;
function exactUrl(c,kind,back){
 return 'https://api.scryfall.com/cards/'+encodeURIComponent(String(c.s).toLowerCase())+'/'+encodeURIComponent(String(c.c))+'?format=image&version='+kind+(back?'&face=back':'');
}
function proxyUrl(url){
 // Kept for API compatibility: the independent image cache accepts set and collector IDs.
 const found=/\/cards\/([^/?]+)\/([^/?]+)/.exec(url);
 if(!found)return url;
 return 'https://bykbzpwkebcfjzsslnrl.supabase.co/functions/v1/card-art?s='+encodeURIComponent(found[1])+'&c='+encodeURIComponent(found[2])+'&v='+(url.includes('version=art_crop')?'art_crop':'normal')+(url.includes('face=back')?'&b=1':'');
}
function namedUrl(c,kind,back){
 const full=String(c.n||'').trim();
 const first=full.split(/\s*\/\/\s*/)[0].trim();
 return 'https://api.scryfall.com/cards/named?exact='+encodeURIComponent(first)+'&format=image&version='+kind+(back?'&face=back':'');
}
function missingArt(){
 const text='<svg xmlns="http://www.w3.org/2000/svg" width="480" height="670" viewBox="0 0 480 670"><rect width="480" height="670" rx="22" fill="#141b25"/><rect x="17" y="17" width="446" height="636" rx="20" fill="none" stroke="#6b5b40" stroke-width="2"/><path d="M206 260L240 225 274 260 240 295Z" fill="#c6a86e"/><text x="240" y="341" font-family="Arial,sans-serif" font-size="21" fill="#e1cfad" text-anchor="middle">Иллюстрация</text><text x="240" y="371" font-family="Arial,sans-serif" font-size="21" fill="#e1cfad" text-anchor="middle">недоступна</text></svg>';
 return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(text);
}
function options(c,kind,back){
 const direct=exactUrl(c,kind,back);
 const cached=proxyUrl(direct);
 // Supabase is also the collection's existing data host; it caches exact printings.
 // A direct Scryfall URL is the final fallback if the cache cannot serve the image.
 return [{url:cached,kind:'cache'},{url:direct,kind:'direct'}];
}
function release(job){
 if(job.released)return;
 job.released=true;
 if(job.inflight)active=Math.max(0,active-1);
 schedule();
}
function schedule(){
 if(draining)return;
 draining=true;
 const elapsed=Date.now()-lastStart;
 const delay=Math.max(0,BASE_GAP_MS+networkPressure*250-elapsed);
 setTimeout(()=>{
  draining=false;
  if(active>=Math.max(2,BASE_ACTIVE-Math.min(2,networkPressure))||!queue.length)return;
  const job=queue.shift();
  if(job.cancelled){schedule();return;}
  active++;job.inflight=true;lastStart=Date.now();
  attempt(job);
  if(queue.length)schedule();
 },delay);
}
function attempt(job){
 if(job.cancelled){release(job);return;}
 const img=job.img,choice=job.candidates[job.index];
 const token=++job.tryToken;
 const timeout=()=>{if(loaded.get(img)===job&&!job.released&&!job.cancelled&&job.tryToken===token&&img.onerror)img.onerror();};
 setTimeout(timeout,choice.kind==='direct'?6500:13000);
 img.dataset.fallback=job.index?'true':'false';
 img.title=job.label+(job.index?' — резервный источник':'');
 img.onerror=()=>{
  if(loaded.get(img)!==job||job.cancelled)return;
  if(choice.kind==='direct')directFailures++;
  if(choice.kind==='cache')proxyFailures++;
  networkPressure=Math.min(3,networkPressure+1);
  job.index++;
  if(job.index<job.candidates.length){
   // A broken image host should not generate instant retries across all cards.
   setTimeout(()=>attempt(job),Math.min(2500,400*job.index));
   return;
  }
  img.onerror=null;
  img.dataset.fallback='unavailable';
  img.title='Не удалось загрузить изображение';
  img.src=missingArt();
  release(job);
 };
 img.onload=()=>{
  if(loaded.get(img)!==job||job.cancelled)return;
  if(job.index)img.title=job.label+' — загружено через резервный источник';
  networkPressure=Math.max(0,networkPressure-1);
  release(job);
 };
 img.src=choice.url;
}
function enqueue(job){
 if(job.cancelled||job.started)return;
 job.started=true;
 queue.push(job);schedule();
}
function set(img,c,version='normal',back=false){
 const previous=loaded.get(img);
 if(previous){previous.cancelled=true;release(previous);}
 img.loading='lazy';img.decoding='async';img.style.opacity='';
 const label=String(c.n)+' ('+String(c.s)+' #'+String(c.c)+')';
 img.alt=label;img.title=label;
 img.onerror=null;img.onload=null;
 img.removeAttribute('src');
 const job={img,label,candidates:options(c,version,back),index:0,tryToken:0,cancelled:false,started:false,released:false};
 loaded.set(img,job);
 if(typeof IntersectionObserver==='undefined'){enqueue(job);return;}
 if(!watcher)watcher=new IntersectionObserver(entries=>{
  for(const entry of entries){
   if(!entry.isIntersecting)continue;
   watcher.unobserve(entry.target);
   const item=loaded.get(entry.target);
   if(item)enqueue(item);
  }
 },{rootMargin:'500px 0px'});
 watcher.observe(img);
}
window.MTG_CARD_IMAGES={set,exactUrl,proxyUrl};
})();
