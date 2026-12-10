/* MTG multi-card list search, shared by public catalogue and owner console. */
(function(){
"use strict";
function normalise(name){return String(name||'').trim().normalize('NFKC').replace(/[’‘]/g,"'").replace(/\s*\/\/\s*|\s+\/\s+/g,' // ').replace(/\s+/g,' ').toLocaleLowerCase();}
function read(raw){
 const names=[],seen=new Set();
 const lines=String(raw||'').replace(/\r/g,'').split('\n');
 for(let line of lines){
  line=line.trim();
  if(!line||/^#(?!\d)/.test(line)||/^(sideboard|commander|companions?|maybeboard|mainboard)\s*:?\s*$/i.test(line))continue;
  line=line.replace(/^(?:SB|MB|CMD)\s*:\s*/i,'');
  line=line.replace(/^[\-*•]\s*/,'');
  if(!/^1996 World Champion(?:\s*\(|\s*\*|$)/i.test(line))line=line.replace(/^(?:(?:\d{1,4})\s*[x×]?\s+|(?:\d{1,4})[x×]\s*)/i,'');
  // Strip finish before matching both printing suffixes used in deck exports.
  line=line.replace(/\s+\*(?:F|E)\*\s*$/i,'');
  line=line.replace(/\s+\([a-z0-9]{2,8}\)\s+(?=[\p{L}\d★☆†‡-]*\d)[\p{L}\d][\p{L}\d★☆†‡-]*(?:\/\d+)?\s*$/iu,'');
  line=line.replace(/\s+\([a-z0-9]{2,8}\)\s*$/i,'');
  line=line.trim();
  const key=normalise(line);
  if(!key||seen.has(key))continue;
  seen.add(key);names.push({label:line,key});
 }
 return names;
}
function keysFor(card){
 const full=normalise(card.n);
 return new Set([full,...full.split(' // ')]);
}
function results(items,cards){
 const inventory=new Map(), totals=new Map();
 for(const c of cards)totals.set(c.n,(totals.get(c.n)||0)+Number(c.q||0));
 for(const c of cards){
  for(const key of keysFor(c)){
   let m=inventory.get(key);
   if(!m){m={names:new Set(),qty:0};inventory.set(key,m);}
   if(!m.names.has(c.n)){
    m.names.add(c.n);
    m.qty+=totals.get(c.n);
   }
  }
 }
 const found=[],missing=[];
 for(const item of items){const m=inventory.get(item.key);(m?found:missing).push(m?{...item,qty:m.qty}:item);}
 return {found,missing};
}
const querySets=new WeakMap();
function matches(c,items){
 if(!items.length)return true;
 let set=querySets.get(items);
 if(!set){set=new Set(items.map(v=>v.key));querySets.set(items,set);}
 return Array.from(keysFor(c)).some(k=>set.has(k));
}
window.MTG_LIST_SEARCH={normalise,read,results,matches};
})();