/* Shared Scryfall card characteristics. No prices or private data. */
(function(){
"use strict";
const STORE='mtg-metadata-cache-v4';
let cache={};
try{const raw=JSON.parse(localStorage.getItem(STORE)||'{}');if(raw&&typeof raw==='object'&&!Array.isArray(raw))cache=raw;}catch(e){}
const id=c=>String(c.s||'').toLowerCase()+'/'+String(c.c||'').toLowerCase();
const hasMeta=m=>m&&Array.isArray(m.colors)&&Array.isArray(m.identity)&&typeof m.type==='string'&&typeof m.rarity==='string'&&typeof m.mv==='number';
const normalise=d=>{
 const faces=Array.isArray(d.card_faces)?d.card_faces:[];
 const faceColors=[...new Set(faces.flatMap(f=>Array.isArray(f.colors)?f.colors:[]))];
 return {colors:Array.isArray(d.colors)?d.colors:faceColors,identity:Array.isArray(d.color_identity)?d.color_identity:[],
  type:String(d.type_line||faces.map(f=>f.type_line).filter(Boolean).join(' // ')||''),
  rarity:String(d.rarity||''),mv:Number.isFinite(Number(d.cmc))?Number(d.cmc):0};
};
function seed(cards,metadata){
 if(!metadata||typeof metadata!=='object')return;
 let changed=false;
 for(const c of cards){
   const k=id(c), old=metadata[[c.n,c.s,c.c,c.f].join('|')]||metadata[k];
   if(hasMeta(old)&&!hasMeta(cache[k])){cache[k]=old;changed=true;}
 }
 if(changed)save();
}
function save(){try{localStorage.setItem(STORE,JSON.stringify(cache));}catch(e){}}
function get(c,metadata){
 const k=id(c), local=cache[k];
 if(hasMeta(local))return local;
 if(metadata){
   const old=metadata[[c.n,c.s,c.c,c.f].join('|')]||metadata[k];
   if(hasMeta(old))return old;
 }
 return null;
}
function missing(cards,metadata){
 const seen=new Set(),a=[];
 for(const c of cards){
   const k=id(c);
   if(seen.has(k)||unavailable.has(k))continue;
   seen.add(k);
   if(!fresh(get(c,metadata)))a.push(c);
 }
 return a;
}
// Negative cache avoids repeatedly looking up unresolvable old print identifiers.
const unavailable=new Set();
const fresh=m=>hasMeta(m)&&Date.now()-Number(m.fetchedAt||0)<7*86400000;
let task=null;
let sharedTask=null;
let metadataCooldownUntil=0;
async function ensureDirect(cards,metadata,onProgress,onLoaded){
 if(task)return task;
 if(Date.now()<metadataCooldownUntil){onProgress&&onProgress('Scryfall временно ограничил запросы характеристик. Повтори позже.');return;}
 const todo=missing(cards,metadata);
 if(!todo.length){onProgress&&onProgress('Характеристики карт загружены');return;}
 task=(async()=>{
  let done=0,fail=0,rateLimited=false; const total=todo.length;
  for(let i=0;i<todo.length;i+=75){
   const batch=todo.slice(i,i+75);
   onProgress&&onProgress('Загрузка цветов, типов и мана-стоимости: '+done+' / '+total);
   const ids=batch.map(c=>({set:String(c.s).toLowerCase(),collector_number:String(c.c)}));
   try{
    const response=await fetch('https://api.scryfall.com/cards/collection',{method:'POST',
       headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({identifiers:ids})});
    if(response.status===429){
     metadataCooldownUntil=Date.now()+10*60*1000;
     rateLimited=true;
     onProgress&&onProgress('Scryfall ограничил запросы (429). Загрузка остановлена на 10 минут.');
     break;
    }
    if(!response.ok)throw Error('Scryfall HTTP '+response.status);
    const data=await response.json();
    const found=new Map((data.data||[]).map(d=>[String(d.set).toLowerCase()+'/'+String(d.collector_number).toLowerCase(),d]));
    for(const c of batch){
     const d=found.get(id(c));
     if(d){const m=normalise(d);cache[id(c)]=m;if(metadata)metadata[[c.n,c.s,c.c,c.f].join('|')]=m;}
     else fail++;
    }
    save();
    onLoaded&&onLoaded();
   }catch(e){fail+=batch.length;onProgress&&onProgress('Не удалось получить часть данных: '+e.message);}
   done+=batch.length;
   await new Promise(r=>setTimeout(r,1200));
  }
  onProgress&&onProgress(rateLimited?'Scryfall ограничил запросы (429). Сохранены уже полученные характеристики.':fail?'Характеристики загружены частично: '+(total-fail)+' / '+total:'Характеристики карт загружены');
 })().finally(()=>{task=null;});
 return task;
}

/* One server-side metadata cache for all visitors. Only the server talks to Scryfall
   while this endpoint is available; localStorage remains an offline fast path. */
async function ensureShared(cards,metadata,onProgress,onLoaded){
 const cfg=window.MTG_CONFIG;
 if(!cfg?.url)throw Error('Shared metadata endpoint is not configured');
 for(let attempt=0;attempt<70;attempt++){
   if(!missing(cards,metadata).length){
     onProgress&&onProgress('Характеристики карт загружены из кеша');
     return;
   }
   const response=await fetch(cfg.url+'/functions/v1/card-meta',{
     headers:{Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(25000)
   });
   if(!response.ok)throw Error('Shared metadata HTTP '+response.status);
   const payload=await response.json();
   if(!payload||!payload.metadata||typeof payload.metadata!=='object'||Array.isArray(payload.metadata))
     throw Error('Invalid shared metadata response');
   let added=0;
   for(const [key,value] of Object.entries(payload.metadata)){
     if(hasMeta(value)&&(!hasMeta(cache[key])||Number(value.fetchedAt||0)>Number(cache[key].fetchedAt||0))){cache[key]=value;unavailable.delete(key);added++;}
   }
   if(Array.isArray(payload.unavailable)){
     for(const key of payload.unavailable)if(typeof key==='string'&&!fresh(cache[key]))unavailable.add(key);
   }
   if(added){save();onLoaded&&onLoaded();}
   const remaining=missing(cards,metadata).length;
   if(!remaining||payload.complete||payload.remaining===0){
     onProgress&&onProgress(remaining?'Характеристики загружены, кроме недоступных изданий ('+remaining+')':'Характеристики карт загружены из общего кеша');
     return;
   }
   if(payload.cooldown){
     onProgress&&onProgress('Общий кеш временно ожидает Scryfall. Уже загруженные характеристики доступны.');
     return;
   }
   onProgress&&onProgress('Общий кеш характеристик: '+(cards.length-remaining)+' / '+cards.length);
   const delay=Math.max(1500,Math.min(7000,Number(payload.retryAfterMs)||1800));
   await new Promise(resolve=>setTimeout(resolve,delay));
 }
 onProgress&&onProgress('Кеш характеристик заполняется. Остальные данные появятся при следующем запросе.');
}
async function ensure(cards,metadata,onProgress,onLoaded){
 if(sharedTask)return sharedTask;
 if(!missing(cards,metadata).length){onProgress&&onProgress('Характеристики карт загружены');return;}
 sharedTask=(async()=>{
   try{
     await ensureShared(cards,metadata,onProgress,onLoaded);
   }catch(e){
     console.warn('Shared metadata cache unavailable',e);
     onProgress&&onProgress('Общий кеш недоступен. Сохранённые характеристики остаются доступны.');
   }
 })().finally(()=>{sharedTask=null;});
 return sharedTask;
}

/* Multi-color chooser: exact guild/shard/wedge colors or inclusive matching. */
const MANA_COLORS=[['W','⚪','Белый'],['U','🔵','Синий'],['B','⚫','Чёрный'],['R','🔴','Красный'],['G','🟢','Зелёный']];
const comboPanels=new Map();
function makeCombos(selectId,onChange){
 const select=document.getElementById(selectId);
 if(!select)return null;
 if(comboPanels.has(selectId))return comboPanels.get(selectId);
 const panel=document.createElement('fieldset');
 panel.className='mana-combo-panel';
 panel.hidden=select.value!=='M';
 const legend=document.createElement('legend');legend.textContent='Выбери цвета сочетания';
 panel.append(legend);
 const colors=document.createElement('div');colors.className='mana-color-choices';
 const checks=[];
 for(const [code,emoji,label] of MANA_COLORS){
  const wrapper=document.createElement('label');wrapper.className='mana-choice';
  const check=document.createElement('input');check.type='checkbox';check.value=code;
  check.setAttribute('aria-label',label);
  const marker=document.createElement('span');marker.textContent=emoji+' '+label;
  wrapper.append(check,marker);colors.append(wrapper);checks.push(check);
  check.addEventListener('change',()=>onChange&&onChange());
 }
 panel.append(colors);
 const foot=document.createElement('div');foot.className='mana-combo-footer';
 const mode=document.createElement('select');mode.className='mana-combo-mode';mode.setAttribute('aria-label','Способ поиска выбранных цветов');
 mode.add(new Option('Ровно эти цвета','exact'));mode.add(new Option('Содержит выбранные цвета','includes'));
 mode.addEventListener('change',()=>onChange&&onChange());
 foot.append(mode);
 const note=document.createElement('span');note.className='mana-combo-hint';
 note.textContent='Без отметок — любые многоцветные карты. Для точной комбинации выбери от двух цветов.';
 foot.append(note);panel.append(foot);
 select.insertAdjacentElement('afterend',panel);
 const state={select,panel,checks,mode};
 comboPanels.set(selectId,state);
 select.addEventListener('change',()=>{panel.hidden=select.value!=='M';onChange&&onChange();});
 return state;
}
function comboValue(selectId){
 const state=comboPanels.get(selectId);
 if(!state)return {colors:[],mode:'exact'};
 return {colors:state.checks.filter(c=>c.checked).map(c=>c.value),mode:state.mode.value};
}
function comboReset(selectId){
 const state=comboPanels.get(selectId);
 if(!state)return;
 for(const check of state.checks)check.checked=false;
 state.mode.value='exact';state.panel.hidden=state.select.value!=='M';
}
function multiColorMatch(colors,selection){
 if(!Array.isArray(colors)||colors.length<2)return false;
 const chosen=(selection?.colors||[]).filter(c=>MANA_COLORS.some(x=>x[0]===c));
 if(!chosen.length)return true;
 if(selection?.mode==='includes')return chosen.every(c=>colors.includes(c));
 return colors.length===chosen.length && chosen.every(c=>colors.includes(c));
}
function matching(c,m,opts){
 if(!opts)return true;
 const {color='all',identity='all',type='all',rarity='all',mv='all',colorCombo=null,identityCombo=null}=opts;
 if([color,identity,type,rarity,mv].every(v=>v==='all'))return true;
 if(!hasMeta(m))return false;
 const colorTest=(arr,v,combo)=>v==='all'||(v==='C'?arr.length===0:v==='M'?multiColorMatch(arr,combo):arr.includes(v));
 if(!colorTest(m.colors,color,colorCombo)||!colorTest(m.identity,identity,identityCombo))return false;
 if(type!=='all'&&!m.type.toLowerCase().includes(type.toLowerCase()))return false;
 if(rarity!=='all'&&m.rarity!==rarity)return false;
 if(mv!=='all'&&(mv==='7+'?m.mv<7:m.mv!==Number(mv)))return false;
 return true;
}
function addComboStyles(){
 if(document.getElementById('mana-combo-styles'))return;
 const style=document.createElement('style');style.id='mana-combo-styles';
 style.textContent=`
 .mana-combo-panel{flex:1 1 100%;min-width:0;width:100%;margin:1px 0 5px;padding:13px 15px 14px;border:1px solid #786449;background:linear-gradient(115deg,#252822,#1d2733);border-radius:11px;color:#e8e1d3}
 .mana-combo-panel[hidden]{display:none!important}
 .mana-combo-panel legend{font-size:12px;font-weight:750;color:#e5cc98;padding:0 6px}
 .mana-color-choices{display:flex;flex-wrap:wrap;gap:8px}
 .mana-choice{position:relative;display:inline-flex!important;align-items:center;gap:7px;min-width:0;cursor:pointer;background:#29313d;border:1px solid #4d596c;border-radius:9px;padding:8px 11px;font-size:12px;color:#e8edf5;transition:border-color .15s,background .15s}
 .mana-choice:hover{border-color:#d6b77a}
 .mana-choice:has(input:checked){background:#423923;border-color:#c3a36a;color:#f8e7c2}
 .mana-choice input{appearance:auto!important;width:14px!important;height:14px!important;min-width:14px!important;max-width:14px!important;flex:0 0 14px!important;margin:0!important;padding:0!important;accent-color:#d0ad70;cursor:pointer}
 .mana-combo-footer{margin-top:11px;display:flex;gap:11px;align-items:center;flex-wrap:wrap}
 .mana-combo-footer select{background:#242d3b;border:1px solid #60533c;color:#f4dfb6;border-radius:8px;padding:8px 10px;min-width:220px;min-height:37px;max-width:300px;height:auto!important;flex:0 1 auto}
 .mana-combo-hint{font-size:11px;color:#aab8c8;line-height:1.55;flex:1 1 230px}
 @media(max-width:700px){.mana-combo-panel{padding:10px}.mana-color-choices{gap:6px}.mana-choice{font-size:11px;padding:7px 9px}.mana-combo-footer select{min-width:0;max-width:none;flex:1 1 100%}}
 `;
 document.head.append(style);
}
addComboStyles();
window.MTG_FILTER_META={id,normalise,get,seed,missing,ensure,matching,makeCombos,comboValue,comboReset};
})();