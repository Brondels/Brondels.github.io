const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

function loadScript(filename, globals = {}) {
 const window = {};
 const source = fs.readFileSync(path.join(__dirname, '..', filename), 'utf8');
 vm.runInNewContext(source, { window, ...globals }, { filename });
 return window;
}

const parserCases = [
 [
  "1 Esika, God of the Tree / The Prismatic Bridge (KHM) 168",
  "esika, god of the tree // the prismatic bridge"
 ],
 [
  "2 Sol Ring (PLST) CM2-231 *F*",
  "sol ring"
 ],
 [
  "3 Sol Ring (CMM) 396★ *E*",
  "sol ring"
 ],
 [
  "Sol Ring (CMM) *F*",
  "sol ring"
 ],
 [
  "Card (ABC) Name",
  "card (abc) name"
 ],
 [
  "1 Plains (SET) A-12/300",
  "plains"
 ]
];
for (const [input, expected] of parserCases) {
 test('QA-011 parses ' + input, () => {
  const { MTG_LIST_SEARCH: parser } = loadScript('list-search.js');
  assert.equal(parser.read(input)[0]?.key, expected);
 });
}

test('QA-003 uses known characteristics in a legacy snapshot', () => {
 const { MTG_FILTER_META: filters } = loadScript('card-filters.js', { document: { getElementById: () => ({}) } });
 const card = { n: 'Sol Ring', s: 'CMM', c: '396', f: '' };
 const snapshot = { 'cmm/396': { colors: [], type: 'Artifact', rarity: 'uncommon' } };
 const meta = filters.get(card, snapshot);
 assert.equal(filters.matching(card, meta, { color: 'C', type: 'Artifact', rarity: 'uncommon' }), true);
 assert.equal(filters.matching(card, meta, { identity: 'C' }), false);
 assert.equal(filters.matching(card, meta, { mv: '7+' }), false);
 assert.equal(filters.matching(card, null, {}), true);
 assert.equal(filters.matching(card, null, { color: 'C' }), false);
 assert.equal(filters.missing([card], snapshot).length, 1);
});

test('QA-011 list search resolves either face and numeric names with quantities', () => {
 const parser=loadScript('list-search.js').MTG_LIST_SEARCH;
 const cards=[{n:'Fire // Ice',q:3},{n:'1996 World Champion',q:1}];
 for(const [input,index] of [['Ice',0],['Fire',0],['Fire // Ice',0],['1996 World Champion',1],['2 1996 World Champion',1]]){
  const items=parser.read(input);
  assert.equal(parser.matches(cards[index],items),true);
  assert.equal(parser.results(items,cards).found[0]?.qty,cards[index].q);
 }
});

test('QA-002 cold batch starts four at once and drains 72 without fixed time slots',async()=>{
 let active=0,peak=0,calls=0;
 const artwork=loadScript('card-images.js',{URLSearchParams,URL,AbortSignal,setTimeout,clearTimeout,
  fetch:async()=>{calls++;peak=Math.max(peak,++active);await Promise.resolve();active--;return new Response(new Blob(['image']));}
 }).MTG_CARD_IMAGES;
 const images=Array.from({length:72},(_,c)=>{
  const img={dataset:{},isConnected:true};
  artwork.set(img,{s:'TST',c:String(c)});img.onerror();return img;
 });
 assert.equal(calls,4);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(peak,4);assert.equal(calls,72);
 for(const img of images){assert.match(img.src,/^blob:/);img.onload();}
});

test('QA-003 negative cache preserves unknown state and cooldown resumes',async()=>{
 let requests=0;
 const messages=[];
 const card={s:'ABC',c:'1'};
 const loaded=loadScript('card-filters.js',{document:{getElementById:()=>({})},AbortSignal,
  setTimeout:cb=>cb(),fetch:async()=>({ok:true,json:async()=>++requests===1?
   {metadata:{},cooldown:true,retryAfterMs:2000,remaining:1}:
   {metadata:{},unavailable:['abc/1'],remaining:0,complete:true}})
 });
 loaded.MTG_CONFIG={url:'https://fixture.invalid'};
 const filters=loaded.MTG_FILTER_META;
 await filters.ensure([card],{},s=>messages.push(s));
 assert.equal(requests,2);assert.equal(filters.missing([card],{}).length,1);
 assert.match(messages.at(-1),/недоступных/);
 await filters.ensure([card],{},s=>messages.push(s));assert.equal(requests,2);
 const bad={colors:[{}],identity:[],type:'Artifact',rarity:'rare',mv:1,fetchedAt:Date.now()};
 assert.equal(filters.missing([card],{'abc/1':bad}).length,1);
});

test('QA-002 respects Retry-After, drops detached work and stops on a 404',async()=>{
 let now=100000;
 const timers=new Map();
 let id=0;
 const requests=[];
 const status=[429,200,200,200,404,200];
 const fakeDate=class extends Date { static now(){return now;} };
 const clock={
  setTimeout(fn,ms){timers.set(++id,{at:now+ms,fn});return id;},
  clearTimeout(key){timers.delete(key);}
 };
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 async function advance(to){
  for(;;){
   const next=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
   if(!next||next[1].at>to)break;
   now=next[1].at;timers.delete(next[0]);next[1].fn();await flush();
  }
  now=to;
 }
 const artwork=loadScript('card-images.js',{Date:fakeDate,URLSearchParams,URL,AbortSignal,...clock,
  fetch:async url=>{
   requests.push(new URL(url).searchParams.get('c'));
   const code=status.shift();
   return new Response(new Blob(['image']),{status:code,headers:{'Retry-After':'4'}});
  }
 }).MTG_CARD_IMAGES;
 const images=Array.from({length:6},(_,i)=>{
  const img={dataset:{},isConnected:true};
  artwork.set(img,{s:'TST',c:String(i)});img.onerror();return img;
 });
 images[4].isConnected=false;
 await flush();await advance(103999);
 assert.equal(requests.length,4);
 await advance(104000);
 assert.deepEqual(requests,['0','1','2','3','5','0']);
 assert.equal(images[5].dataset.fallback,'unavailable');
 assert.match(images[0].src,/^blob:/);
 for(const img of images)img.onload?.();
});
