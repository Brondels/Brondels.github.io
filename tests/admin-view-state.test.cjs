'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const markup=fs.readFileSync(path.join(__dirname,'../admin/index.html'),'utf8');
const inline=['app.js','auth.js','bootstrap.js'].map(f=>fs.readFileSync(path.join(__dirname,'../admin',f),'utf8')).join('\n');
const html=markup+'\n'+inline;
const startMarker='/* ADMIN_VIEW_STATE_START';
const endMarker='/* ADMIN_VIEW_STATE_END */';
const from=html.indexOf(startMarker);
const to=html.indexOf(endMarker,from);
assert.ok(from>=0&&to>from,'admin view-state helper must be present');
const helper=html.slice(from,to+endMarker.length);


function environment({count=160,shown=120,scroll=4200,expanded=[9,88],queueAnimation=true}={}){
 const groupList=Array.from({length:count},(_,i)=>[{n:'Card '+i}]);
 const open=new Array(count).fill(false);
 for(const i of expanded)if(i<count)open[i]=true;
 const tops=Array.from({length:count},(_,i)=>i*160-scroll+120);
 let displayed=Math.min(shown,count);
 let scrollY=scroll;
 let appendCalls=0,renderCalls=0;
 const queue=[];
 const slots=Array.from({length:count},(_,i)=>({
   getBoundingClientRect(){return {top:tops[i],bottom:tops[i]+140};},
   querySelector(selector){
     if(selector!==':scope > details')return null;
     return {get open(){return open[i]},set open(v){open[i]=v}};
   }
 }));
 const grid={get children(){return slots.slice(0,displayed)}};
 const browser={
  innerHeight:800,
  get scrollY(){return scrollY},
  scrollTo({top}){scrollY=top}
 };
 const sandbox={
   $,window:browser,requestAnimationFrame:cb=>queue.push(cb),
   globalGroups:groupList,groupCounter:{append(next){appendCalls++;displayed=next},render(next){renderCalls++;displayed=next}}
 };
 function $(id){return id==='grid'?grid:null}
 const script=[
  'let filtered=globalGroups,shown='+displayed+';',
  'function append(){shown=Math.min(shown+60,filtered.length);groupCounter.append(shown);}',
  'function render(){restoreViewGeneration++;shown=Math.min(60,filtered.length);groupCounter.render(shown);}',
  helper,
  'globalThis.api={captureViewState,restoreViewState,renderPreserving,render,',
  'setGroups(groups){filtered=groups},getShown(){return shown}};'
 ].join('\n');
 vm.runInNewContext(script,sandbox,{filename:'admin-view-state.js'});
 function flush(){
  let count=0;
  while(queue.length){assert.ok(++count<20,'animation recursion');queue.shift()();}
 }
 return {
  api:sandbox.api,groupList,tops,open,flush,
  get scroll(){return scrollY},
  set scroll(next){scrollY=next},
  setTop(index,value){tops[index]=value},
  get appendCalls(){return appendCalls},
  get renderCalls(){return renderCalls}
 };
}

test('admin script parses and protected loaders are unchanged',()=>{
 assert.doesNotThrow(()=>new vm.Script(inline));
 assert.match(html,/card-images\.js\?v=\d+/);
 assert.match(html,/card-filters\.js\?v=\d+/);
 assert.match(html,/cloud\.rpc\('publish_collection'/);
 assert.match(html,/MTG_ADMIN_DRAFTS\.save/);
});

test('changing edition past first 60 cards retains pagination and expanded variants',()=>{
 const env=environment();
 env.setTop(88,-50);
 const state=env.api.captureViewState('Card 88');
 assert.equal(state.shown,120);
 assert.equal(state.anchorName,'card 88');
 assert.ok(state.expandedNames.includes('card 88'));
 env.open.fill(false);
 env.scroll=0;
 env.setTop(88,280);
 env.api.renderPreserving(state);
 env.flush();
 assert.equal(env.api.getShown(),120);
 assert.equal(env.appendCalls,1);
 assert.equal(env.open[88],true);
 assert.equal(env.open[9],true);
 assert.equal(env.scroll,330);
});

test('quantity or edition update that reorders cards keeps edited card in view',()=>{
 const env=environment();
 env.setTop(88,-65);
 const state=env.api.captureViewState('Card 88');
 const sorted=env.groupList.slice();
 const [item]=sorted.splice(88,1);
 sorted.splice(7,0,item);
 env.api.setGroups(sorted);
 env.scroll=0;
 env.setTop(7,335);
 env.api.renderPreserving(state);
 env.flush();
 assert.equal(env.scroll,400);
 assert.equal(env.api.getShown(),120);
});

test('deleting last printing falls back to neighbor rather than page top',()=>{
 const env=environment();
 env.setTop(88,-30);
 const state=env.api.captureViewState('Card 88');
 env.api.setGroups(env.groupList.filter(x=>x[0].n!=='Card 88'));
 env.scroll=0;
 env.setTop(88,290);
 env.api.renderPreserving(state);
 env.flush();
 assert.equal(env.scroll,320);
});

test('background refresh, pricing, CSV import and mode switches retain viewport anchor',()=>{
 const env=environment({expanded:[24]});
 const state=env.api.captureViewState();
 assert.ok(state.anchorIndex>=0);
 env.open.fill(false);
 env.scroll=0;
 env.setTop(state.anchorIndex,270);
 env.api.renderPreserving(state);
 env.flush();
 assert.equal(env.api.getShown(),120);
 assert.equal(env.scroll,Math.max(0,270-state.offset));
 assert.equal(env.open[24],true);
});

test('return from card details restores previous pages and expansions',()=>{
 const env=environment({expanded:[42,88]});
 env.setTop(88,-75);
 const before=env.api.captureViewState('Card 88');
 env.api.render();
 env.scroll=0;
 env.open.fill(false);
 env.setTop(88,330);
 env.api.restoreViewState(before);
 env.flush();
 assert.equal(env.api.getShown(),120);
 assert.equal(env.open[42],true);
 assert.equal(env.open[88],true);
 assert.equal(env.scroll,405);
});

test('empty filtered results cannot crash restoration',()=>{
 const env=environment({count:0,shown:0,expanded:[]});
 assert.doesNotThrow(()=>{env.api.renderPreserving();env.flush()});
 assert.equal(env.api.getShown(),0);
});

test('new explicit render cancels a stale queued scroll restoration',()=>{
 const env=environment();
 env.setTop(88,-40);
 const prior=env.api.captureViewState('Card 88');
 env.scroll=0;
 env.setTop(88,300);
 env.api.restoreViewState(prior);
 env.api.render();
 env.flush();
 assert.equal(env.scroll,0);
});

test('all non-navigation editor operations use view preservation',()=>{
 const checks=[
  /function persistInventory\(anchorOrState\)[\s\S]*?renderPreserving\(anchorOrState\)/,
  /offer\.onchange=\(\)=>\{c\.offer=offer\.value;persistInventory\(c\.n\)/,
  /persistInventory\(c\.n\);\}\s*const seed=/,
  /const position=captureViewState\(c\.n\);const updated=.+?if\(!updateInventory\(\[\.\.\.updated,changed\]\)\)return;/,
  /persistInventory\(position\)/,
  /function setView\([\s\S]*?renderPreserving\(state\)/,
  /function returnToGallery\(\)[\s\S]*?restoreViewState\(previous\.viewState/,
  /save\(\);renderPreserving\(\);alert\('Импортировано цен:/,
  /\$\('rate'\)\.onchange=\(\)=>\{markDirty\(\);renderPreserving\(\)/,
  /finally\{running=false;if\(done\)markDirty\(\);\$\('fetchprices'\)\.disabled=false;renderPreserving\(\)/,
  /if\(!count\)\{renderPreserving\(\);return;\}/,
  /onLoaded[\s\S]*/
 ];
 for(const re of checks.slice(0,-1))assert.match(html,re);
 assert.match(html,/MTG_FILTER_META\.ensure\(cards,null,[\s\S]*?renderPreserving\(\)/);
});
