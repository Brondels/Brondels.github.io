/* Graceful art fallback for editions without a scan on Scryfall.
   Exact set/collector image first, then the named card (possibly a different printing).
   No private card or price data is sent anywhere except Scryfall. */
(function(){
"use strict";
function exactUrl(c,kind,back){
 return 'https://api.scryfall.com/cards/'+encodeURIComponent(String(c.s).toLowerCase())+'/'+encodeURIComponent(String(c.c))+'?format=image&version='+kind+(back?'&face=back':'');
}
function alternativeUrls(c,kind,back){
 const full=String(c.n||'').trim();
 const front=full.split(/\s*\/\/\s*/)[0].trim();
 const encodedKind='&format=image&version='+kind;
 const names=[full,front].filter((x,i,a)=>x&&a.indexOf(x)===i);
 const urls=[];
 for(const n of names){
  if(back)urls.push('https://api.scryfall.com/cards/named?exact='+encodeURIComponent(n)+encodedKind+'&face=back');
  urls.push('https://api.scryfall.com/cards/named?exact='+encodeURIComponent(n)+encodedKind);
 }
 if(front)urls.push('https://api.scryfall.com/cards/named?fuzzy='+encodeURIComponent(front)+encodedKind);
 return urls;
}
function missingArt(){
 const text='<svg xmlns="http://www.w3.org/2000/svg" width="480" height="670" viewBox="0 0 480 670"><rect width="480" height="670" rx="22" fill="#141b25"/><rect x="17" y="17" width="446" height="636" rx="20" fill="none" stroke="#6b5b40" stroke-width="2"/><path d="M206 260L240 225 274 260 240 295Z" fill="#c6a86e"/><text x="240" y="341" font-family="Arial,sans-serif" font-size="21" fill="#e1cfad" text-anchor="middle">Иллюстрация</text><text x="240" y="371" font-family="Arial,sans-serif" font-size="21" fill="#e1cfad" text-anchor="middle">недоступна</text></svg>';
 return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(text);
}
function set(img,c,version='normal',back=false){
 let urls=[exactUrl(c,version,back),...alternativeUrls(c,version,back)];
 let index=0;
 img.dataset.fallback='false';
 img.alt=String(c.n)+' ('+String(c.s)+' #'+String(c.c)+')';
 img.title=img.alt;
 img.loading='lazy';
 img.decoding='async';
 img.style.opacity='';
 img.onerror=function(){
  index++;
  if(index<urls.length){img.dataset.fallback='true';img.title=img.alt+' — альтернативный арт';img.src=urls[index];return;}
  img.onerror=null;
  img.dataset.fallback='unavailable';
  img.title='Scryfall не предоставил изображение этой карты';
  img.src=missingArt();
 };
 img.onload=function(){
  if(img.dataset.fallback==='true')img.title=img.alt+' — изображение другого издания';
 };
 img.src=urls[0];
}
window.MTG_CARD_IMAGES={set,exactUrl};
})();