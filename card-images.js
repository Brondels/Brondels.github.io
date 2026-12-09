/* Card artwork loader for Brondels' Archive.
   Use Scryfall for exact printing first; when its API is blocked or unavailable,
   retry through the independent wsrv.nl image cache before trying a named printing.
   Only public card names / print identifiers are sent to image services.
   Never send private prices or inventory payloads to the image proxy. */
(function(){
"use strict";
let directFailures=0;
function exactUrl(c,kind,back){
 return 'https://api.scryfall.com/cards/'+encodeURIComponent(String(c.s).toLowerCase())+'/'+encodeURIComponent(String(c.c))+'?format=image&version='+kind+(back?'&face=back':'');
}
function proxyUrl(original){
 return 'https://wsrv.nl/?url='+encodeURIComponent(original)+'&output=jpg';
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
 const exact=exactUrl(c,version,back);
 const named=alternativeUrls(c,version,back);
 const candidates=directFailures>=2
  ? [{url:proxyUrl(exact),type:'proxy-exact'},{url:exact,type:'direct-exact'},...named.flatMap(url=>[{url:proxyUrl(url),type:'proxy-name'},{url,type:'direct-name'}])]
  : [{url:exact,type:'direct-exact'},{url:proxyUrl(exact),type:'proxy-exact'},...named.flatMap(url=>[{url:proxyUrl(url),type:'proxy-name'},{url,type:'direct-name'}])];
 let index=0;
 img.dataset.fallback='false';
 img.alt=String(c.n)+' ('+String(c.s)+' #'+String(c.c)+')';
 img.title=img.alt;
 img.loading='lazy';
 img.decoding='async';
 img.style.opacity='';
 img.onerror=function(){
  const failed=candidates[index];
  if(failed.type==='direct-exact')directFailures++;
  index++;
  if(index<candidates.length){
   img.dataset.fallback='true';
   img.title=img.alt+' — загрузка через резервный сервер';
   img.src=candidates[index].url;
   return;
  }
  img.onerror=null;
  img.dataset.fallback='unavailable';
  img.title='Не удалось загрузить изображение с основного и резервного серверов';
  img.src=missingArt();
 };
 img.onload=function(){
  if(img.dataset.fallback==='true'){
   img.title=img.alt+(candidates[index].type.includes('name')?' — арт другого издания':' — изображение через резервный сервер');
  }
 };
 img.src=candidates[0].url;
}
window.MTG_CARD_IMAGES={set,exactUrl,proxyUrl};
})();
