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

const successfulArtwork=()=>({ok:true,status:200,blob:async()=>new Blob(['image'])});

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
  fetch:async()=>{calls++;peak=Math.max(peak,++active);await Promise.resolve();active--;return successfulArtwork();}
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
   return code===200?successfulArtwork():new Response(null,{status:code,headers:{'Retry-After':'4'}});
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


test('QA-002 outage has jitter and a per-artwork and page-wide limit through rerenders',async()=>{
 let now=100000;
 let nextTimer=0;
 const timers=new Map();
 const requests=[];
 const DateFixture=class extends Date { static now(){return now;} };
 const artwork=loadScript('card-images.js',{
  Date:DateFixture,Math:Object.assign(Object.create(Math),{random:()=>0.5}),URLSearchParams,URL,AbortSignal,
  setTimeout(fn,delay){timers.set(++nextTimer,{when:now+delay,fn});return nextTimer;},
  clearTimeout(timer){timers.delete(timer);},
  fetch:async url=>{
   requests.push({card:new URL(url).searchParams.get('c'),at:now});
   return new Response(null,{status:503});
  }
 }).MTG_CARD_IMAGES;
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 async function advance(to){
  for(;;){
   const next=[...timers].sort((a,b)=>a[1].when-b[1].when)[0];
   if(!next||next[1].when>to)break;
   now=next[1].when;timers.delete(next[0]);next[1].fn();await flush();
  }
  now=to;
 }
 function render(number){
  const img={dataset:{},isConnected:true};
  artwork.set(img,{s:'TST',c:String(number)});img.onerror?.();return img;
 }

 let img=render(1);
 await flush();
 assert.equal(img.dataset.fallback,'retrying');
 await advance(102499);
 assert.equal(requests.length,1);
 await advance(102500);
 assert.equal(requests[1].at-requests[0].at,2500);
 img.isConnected=false;
 img=render(1);
 await flush();await advance(130000);
 assert.equal(requests.length,4);
 assert.equal(img.dataset.fallback,'unavailable');
 for(let i=0;i<5;i++){
  const rerendered=render(1);
  assert.match(rerendered.src,/^data:/);
  await flush();
 }
 assert.equal(requests.length,4);

 for(let number=2;number<=25;number++)render(number);
 await flush();await advance(1300000);
 assert.equal(requests.length,25+24);
 assert.equal(timers.size,0);
});

test('QA-014 invalid local and exact-snapshot timestamps cannot mask older valid metadata',async()=>{
 const now=Date.now();
 const card={n:'Sol Ring',s:'CMM',c:'396',f:''};
 const valid={colors:[],identity:[],type:'Artifact',rarity:'uncommon',mv:1,fetchedAt:now-1000};
 const future={...valid,fetchedAt:now+86400000};
 const stale={...valid,fetchedAt:now-8*86400000};
 const snapshot={'Sol Ring|CMM|396|':future,'cmm/396':stale};
 let saved,requests=0;
 const loaded=loadScript('card-filters.js',{
  document:{getElementById:()=>({})},AbortSignal,
  localStorage:{getItem:()=>JSON.stringify({'cmm/396':future}),setItem:(_,v)=>{saved=JSON.parse(v);}},
  fetch:async()=>({ok:true,json:async()=>{requests++;return {metadata:{'cmm/396':valid},complete:true};}})
 });
 loaded.MTG_CONFIG={url:'https://fixture.invalid'};
 const filters=loaded.MTG_FILTER_META;
 assert.equal(filters.get(card,{'Sol Ring|CMM|396|':future}),null);
 filters.seed([card],snapshot);
 assert.equal(filters.get(card,snapshot).fetchedAt,stale.fetchedAt);
 assert.equal(filters.missing([card],snapshot).length,1);
 await filters.ensure([card],snapshot);
 assert.equal(saved['cmm/396'].fetchedAt,valid.fetchedAt);
 assert.equal(filters.get(card,snapshot).fetchedAt,valid.fetchedAt);
 assert.equal(filters.missing([card],snapshot).length,0);
 assert.equal(requests,1);
});

test('QA-001 admin accepts the SQL domain boundaries and rejects out-of-range values',()=>{
 const {MTG_FILTER_META}=loadScript('card-filters.js',{document:{getElementById:()=>({})}});
 const source=fs.readFileSync(path.join(__dirname,'..','admin','app.js'),'utf8');
 const start=source.indexOf('const MAX_PRINT_QUANTITY=');
 const end=source.indexOf('\n}',source.indexOf('function validCollection'))+2;
 const validate=vm.runInNewContext(source.slice(start,end)+'\nvalidCollection',{MTG_FILTER_META,TextEncoder});
 const card={n:'Sol Ring',s:'CMM',c:'396★',f:'',q:100000};
 const meta={colors:[],identity:[],type:'Artifact',rarity:'rare',mv:1000000,fetchedAt:0};
 const good={version:1,cards:[card],prices:{x:100000000},sf:{x:{usd:1000000,date:'2024-02-29'}},rate:10000,metadata:{x:meta}};
 assert.equal(validate(good),true);
 assert.equal(validate({...good,rate:1e-7}),true);
 assert.equal(validate({...good,metadata:{x:{...meta,mv:0.5,fetchedAt:undefined}}}),true);
 for(const bad of [
  {...good,cards:[{...card,q:100001}]},{...good,prices:{x:100000000.01}},
  {...good,sf:{x:{usd:1000000.01,date:'2024-02-29'}}},{...good,sf:{x:{usd:1,date:'0000-01-01'}}},
  {...good,rate:10000.0001},{...good,rate:0},{...good,rate:'1e-7'},
  ...[{fetchedAt:Date.now()+86400000},{fetchedAt:1.5},{fetchedAt:'1'},{mv:1000000.5}].map(delta=>({...good,metadata:{x:{...meta,...delta}}}))
 ])assert.equal(validate(bad),false,JSON.stringify(bad));
});


test('QA-015 five DOM elements share one pending artwork request and all decode',async()=>{
 const images=[];
 let calls=0, finish;
 const pending=new Promise(resolve=>{finish=resolve;});
 const {MTG_CARD_IMAGES:artwork}=loadScript('card-images.js',{URLSearchParams,URL,AbortSignal,setTimeout,clearTimeout,
  fetch:async()=>{calls++;await pending;return successfulArtwork();}
 });
 for(let i=0;i<5;i++){
  const img={dataset:{},isConnected:true};
  artwork.set(img,{s:'TST',c:'42',f:i%2?'*F*':''});
  img.onerror();
  images.push(img);
 }
 finish();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls,1,'duplicate artwork must use exactly one proxy fetch');
 assert.ok(images.every(img=>img.src.startsWith('blob:')),'every subscriber must receive the image');
 for(const img of images)img.onload();
});

for(const status of [404,503]){
 test('QA-016 Storage can recover after proxy '+(status===404?'404':'retry exhaustion'),async()=>{
  let now=100000, nextTimer=0, calls=0;
  const timers=new Map();
  const fakeDate=class extends Date { static now(){return now;} };
  const {MTG_CARD_IMAGES:artwork}=loadScript('card-images.js',{
   Date:fakeDate,URLSearchParams,URL,AbortSignal,
   setTimeout(fn,delay){timers.set(++nextTimer,{when:now+delay,fn});return nextTimer;},
   clearTimeout(timer){timers.delete(timer);},
   fetch:async()=>{calls++;return new Response(null,{status});}
  });
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  function render(){
   const img={dataset:{},isConnected:true};
   artwork.set(img,{s:'TST',c:'42'});return img;
  }
  async function advance(to){
   for(;;){
    const next=[...timers].sort((a,b)=>a[1].when-b[1].when)[0];
    if(!next||next[1].when>to)break;
    now=next[1].when;timers.delete(next[0]);next[1].fn();await flush();
   }
   now=to;
  }
  const first=render();
  const storageUrl=first.src;
  first.onerror();
  await flush();await advance(130000);
  const attempts=status===404?1:4;
  assert.equal(calls,attempts);
  assert.match(first.src,/^data:/);

  const stillMissing=render();
  assert.equal(stillMissing.src,storageUrl,'negative proxy state must not suppress the primary Storage GET');
  stillMissing.onerror();
  await flush();
  assert.match(stillMissing.src,/^data:/);
  assert.equal(calls,attempts,'a second CDN miss still observes the negative proxy cache');

  await advance(450000);
  assert.equal(calls,attempts,'expiry alone must not start a request');
  const expired=render();
  expired.onerror();
  expired.isConnected=false;
  await flush();
  assert.equal(calls,attempts+1,'a new CDN miss reopens the proxy after expiry');

  const recovered=render();
  assert.equal(recovered.src,storageUrl);
  recovered.onload?.();
  assert.equal(recovered.dataset.fallback,'false');
  const removedAgain=render();
  removedAgain.onerror();
  await flush();
  await advance(452000);
  assert.equal(calls,attempts+2,'a CDN hit invalidates the corresponding proxy failure');
  removedAgain.isConnected=false;
  await advance(480000);
 });
}


test('admin rejects an over-limit edition merge without changing the inventory',()=>{
 const source=fs.readFileSync(path.join(__dirname,'..','admin','app.js'),'utf8');
 const start=source.indexOf('const MAX_PRINT_QUANTITY=');
 const end=source.indexOf('function persistInventory',start);
 const cards=[{n:'Sol Ring',s:'CMM',c:'396',f:'',q:99999}];
 const alerts=[];
 const update=vm.runInNewContext(source.slice(start,end)+'\nupdateInventory',{cards,alert:msg=>alerts.push(msg)});
 const duplicate={...cards[0],n:'SOL RING',s:'cmm',q:2};
 assert.equal(update([...cards,duplicate]),false);
 assert.equal(cards.length,1);
 assert.equal(cards[0].q,99999);
 assert.equal(alerts.length,1);
 assert.equal(update([...cards,{...duplicate,q:1}]),true);
 assert.equal(cards.length,1);
 assert.equal(cards[0].q,100000);
});
