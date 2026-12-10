
'use strict';
const byId=id=>document.getElementById(id);
const app={cards:[],metadata:{},revision:-1,mode:'catalog',filtered:[],shown:0,opened:null,listMode:false};
const setStatus=(message,error=false)=>{const s=byId('status');s.textContent=message;s.classList.toggle('error',error);};
const sumQty=cards=>cards.reduce((total,c)=>total+Number(c.q||0),0);
const imageUrl=(c,version='normal',back=false)=>'https://api.scryfall.com/cards/'+encodeURIComponent(String(c.s).toLowerCase())+'/'+encodeURIComponent(String(c.c))+'?format=image&version='+version+(back?'&face=back':'');
const finish=c=>String(c.f||'').includes('*F*')?'Foil':String(c.f||'').includes('*E*')?'Etched':'Обычная';
function node(tag,klass,value){const n=document.createElement(tag);if(klass)n.className=klass;if(value!==undefined)n.textContent=String(value);return n;}
function setImage(img,card,version,back=false){MTG_CARD_IMAGES.set(img,card,version,back);}
function updateStats(){const names=new Set(app.cards.map(c=>c.n.toLocaleLowerCase()));byId('collectionStats').textContent=names.size.toLocaleString('ru-RU')+' названий · '+sumQty(app.cards).toLocaleString('ru-RU')+' карт';}
function fillSets(){const el=byId('set');const previous=el.value;el.replaceChildren(new Option('Все издания','all'));const codes=[...new Set(app.cards.map(c=>String(c.s||'').toUpperCase()))].sort();for(const code of codes)el.add(new Option(code,code));el.value=codes.includes(previous)?previous:'all';refreshEditionPicker();}
let nameIndex=new Map();
function groupCards(){nameIndex=new Map();for(const c of app.cards){const k=c.n.toLocaleLowerCase();if(!nameIndex.has(k))nameIndex.set(k,[]);nameIndex.get(k).push(c);}
const q=byId('search').value.toLocaleLowerCase().trim(),listItems=app.listMode?MTG_LIST_SEARCH.read(byId('listText').value):null,set=byId('set').value,offer=byId('offer').value;const characteristics={color:byId('color').value,identity:byId('identity').value,type:byId('type').value,rarity:byId('rarity').value,colorCombo:MTG_FILTER_META.comboValue('color'),identityCombo:MTG_FILTER_META.comboValue('identity')};
const filtered=app.cards.filter(c=>{
if(app.listMode?!MTG_LIST_SEARCH.matches(c,listItems):!(c.n+' '+c.s+' '+c.c).toLocaleLowerCase().includes(q))return false;
if(!app.listMode&&set!=='all'&&String(c.s).toUpperCase()!==set)return false;
if(!app.listMode&&offer!=='all'&&c.offer!==offer)return false;
if(!app.listMode&&!MTG_FILTER_META.matching(c,MTG_FILTER_META.get(c,app.metadata),characteristics))return false;
return true;
});
const groups=new Map();
for(const c of filtered){const key=c.n.toLocaleLowerCase();if(!groups.has(key))groups.set(key,[]);groups.get(key).push(c);}
const result=[...groups.values()],sort=app.listMode?'original':byId('sort').value;
if(sort==='name')result.sort((a,b)=>a[0].n.localeCompare(b[0].n));
if(sort==='qty')result.sort((a,b)=>sumQty(b)-sumQty(a));
return result;
}
let renderPending=false;
function requestRender(){if(renderPending)return;renderPending=true;requestAnimationFrame(()=>{renderPending=false;render();});}
function render(){renderListFeedback();app.filtered=groupCards();app.shown=0;byId('catalog').replaceChildren();const pending=!app.listMode&&metadataFilterActive()&&MTG_FILTER_META.missing(app.cards,app.metadata).length>0;byId('empty').textContent=pending?'Результаты неполные: характеристики части изданий пока недоступны.':'По вашему запросу карты не найдены.';byId('empty').hidden=app.filtered.length!==0&&!pending;appendCards();}
function appendCards(){const end=Math.min(app.shown+72,app.filtered.length);const fragment=document.createDocumentFragment();for(const group of app.filtered.slice(app.shown,end)){
const first=group[0],all=(nameIndex.get(first.n.toLocaleLowerCase())||[]);
const card=node('article','card');
card.append(node('div','card-tag','×'+sumQty(all)+' · '+all.length+' вариант(а)'));
const art=node('button','card-art');art.type='button';art.setAttribute('aria-label','Открыть все варианты: '+first.n);const img=node('img');setImage(img,first,app.mode==='gallery'?'art_crop':'normal');art.append(img);art.onclick=()=>openCard(first.n);card.append(art);
card.append(node('h3','',first.n));
card.append(node('p','card-desc','×'+sumQty(all)+' · '+first.s.toUpperCase()+' #'+first.c+(first.f?' · '+finish(first):'')));
const open=node('button','open-card','Все варианты ('+all.length+') →');open.type='button';open.onclick=()=>openCard(first.n);card.append(open);
fragment.append(card);
}
byId('catalog').append(fragment);app.shown=end;byId('more').hidden=end>=app.filtered.length;}
function mode(next){app.mode=next;document.body.classList.toggle('mode-gallery',next==='gallery');document.body.classList.toggle('mode-catalog',next==='catalog');byId('galleryMode').setAttribute('aria-pressed',String(next==='gallery'));byId('catalogMode').setAttribute('aria-pressed',String(next==='catalog'));render();}
function openCard(name){const variants=(nameIndex.get(name.toLocaleLowerCase())||[]);if(!variants.length)return;app.opened=name;byId('dialogTitle').textContent=name;byId('dialogMeta').textContent=variants.length+' вариант(а) · '+sumQty(variants)+' экземпляров';const container=byId('versions');container.replaceChildren();for(const c of variants){
const tile=node('article','version');const img=node('img');setImage(img,c,'normal');tile.append(img);
tile.append(node('strong','',c.s.toUpperCase()+' #'+c.c));
const badges=node('small',c.f?'foil':'',finish(c)+' · ×'+c.q+' экземпляров');tile.append(badges);
if(c.offer==='sell'||c.offer==='trade')tile.append(node('small','',c.offer==='sell'?'Продаётся':'Для обмена'));
const link=node('a','','Посмотреть издание на Scryfall ↗');link.href='https://scryfall.com/search?q='+encodeURIComponent('!"'+name+'" set:'+c.s.toLowerCase());link.target='_blank';link.rel='noopener noreferrer';tile.append(link);
if(c.n.includes(' // ')){let back=false;const flip=node('button','alt-face','Другая сторона ↔');flip.type='button';flip.onclick=()=>{back=!back;setImage(img,c,'normal',back);};tile.append(flip);}
container.append(tile);
}
byId('cardDialog').showModal();}
function closeCard(){app.opened=null;byId('cardDialog').close();}
/* Load full collection on entry; poll the lightweight revision only afterwards. */
const COLLECTION_POLL_MS=60000;
let fullRefreshTask=null;
let revisionCheckTask=null;
async function fetchCollectionRows(columns){
 const cfg=window.MTG_CONFIG;
 if(!cfg||!cfg.url||!cfg.key)throw new Error('Не настроено подключение коллекции');
 const url=cfg.url+'/rest/v1/collection_public?select='+encodeURIComponent(columns)+'&id=eq.1';
 const response=await fetch(url,{headers:{'apikey':cfg.key,'Accept':'application/json'},cache:'no-store'});
 if(!response.ok)throw new Error('Ошибка подключения ('+response.status+')');
 return response.json();
}
function refresh(isUpdate=false){
 if(fullRefreshTask)return fullRefreshTask;
 fullRefreshTask=(async()=>{
  try{
   const rows=await fetchCollectionRows('payload,revision');
   const data=rows[0];
   if(!data||!data.payload||!Array.isArray(data.payload.cards))throw new Error('Коллекция пока не опубликована');
   if(data.revision!==app.revision){
    if(!Number.isSafeInteger(data.revision)||data.revision<0)throw Error('Некорректная версия коллекции');
    const previous={...app};
    const previousSet=byId('set').value;
    try{
    app.cards=data.payload.cards;
    app.metadata=data.payload.metadata||{};
    MTG_FILTER_META.seed(app.cards,app.metadata);
    updateStats();fillSets();render();
    app.revision=data.revision;
    }catch(error){
     Object.assign(app,previous);
     updateStats();fillSets();byId('set').value=previousSet;refreshEditionPicker();render();
     throw error;
    }
    setStatus((isUpdate?'Коллекция обновлена':'Коллекция загружена')+' · '+app.cards.length.toLocaleString('ru-RU')+' позиций');
   }
  }catch(e){
   setStatus(app.revision<0?e.message:'Не удалось обновить коллекцию: '+e.message,true);
  }
 })().finally(()=>{fullRefreshTask=null;});
 return fullRefreshTask;
}
function checkCollectionRevision(){
 if(revisionCheckTask||fullRefreshTask||document.hidden||navigator.onLine===false)return Promise.resolve();
 revisionCheckTask=(async()=>{
  try{
   // Retry the full initial load if the page opened while offline.
   if(app.revision<0){await refresh();return;}
   const rows=await fetchCollectionRows('revision');
   if(!rows[0]||!Number.isInteger(rows[0].revision))throw new Error('Не удалось проверить версию коллекции');
   if(rows[0].revision!==app.revision)await refresh(true);
  }catch(e){
   // Keep the already loaded collection usable when a background check fails.
   console.warn('Не удалось проверить версию коллекции:',e);
  }
 })().finally(()=>{revisionCheckTask=null;});
 return revisionCheckTask;
}

let metaLoading=false;
let metadataRetry;
function metadataFilterActive(){return ['color','identity','type','rarity'].some(id=>byId(id).value!=='all');}
function startMetadataLoad(){
 // Characteristics are optional; do not hammer Scryfall for every visitor.
 if(!metadataFilterActive()||metaLoading||!app.cards.length||!MTG_FILTER_META.missing(app.cards,app.metadata).length)return;
 clearTimeout(metadataRetry);
 metaLoading=true;
 MTG_FILTER_META.ensure(app.cards,app.metadata,
  message=>setStatus(message),
  ()=>{if(metadataFilterActive())requestRender();}
 ).then(()=>{
  metaLoading=false;
  if(metadataFilterActive())requestRender();
  if(metadataFilterActive()&&MTG_FILTER_META.missing(app.cards,app.metadata).length){
   metadataRetry=setTimeout(startMetadataLoad,5*60*1000);
  }
 }).catch(e=>{metaLoading=false;setStatus('Не все характеристики доступны: '+e.message,true);});
}

function renderListFeedback(){
 if(!app.listMode)return;
 const items=MTG_LIST_SEARCH.read(byId('listText').value),container=byId('listFeedback');
 container.replaceChildren();
 if(!items.length){container.textContent='Пока список пуст, показана вся коллекция. Вставь или введи названия — останутся только найденные карты.';return;}
 const result=MTG_LIST_SEARCH.results(items,app.cards);
 const summary=document.createElement('span');summary.textContent='Найдено: '+result.found.length+' из '+items.length+' названий';summary.className='list-count';container.append(summary);
 if(result.missing.length){const missing=document.createElement('details');missing.className='missing-list';const title=document.createElement('summary');title.textContent='Нет в коллекции ('+result.missing.length+')';missing.append(title);const list=document.createElement('div');list.textContent=result.missing.map(x=>x.label).join(' · ');missing.append(list);container.append(missing);}
}
function resizeListText(){
 const area=byId('listText');
 if(byId('listSearchArea').hidden)return;
 area.style.height='auto';
 area.style.height=Math.max(110,area.scrollHeight)+'px';
}
function setSearchMode(isList){
 app.listMode=isList;
 byId('listSearchArea').hidden=!isList;
 byId('search').hidden=isList;
 document.querySelector('.filters-panel').hidden=isList;
 if(isList)closeEditionPicker();
 byId('singleSearch').setAttribute('aria-pressed',String(!isList));
 byId('listSearch').setAttribute('aria-pressed',String(isList));
 render();
 if(isList)requestAnimationFrame(resizeListText);
}
byId('singleSearch').onclick=()=>setSearchMode(false);
byId('listSearch').onclick=()=>setSearchMode(true);
byId('listText').addEventListener('input',()=>{resizeListText();requestRender();});
window.addEventListener('resize',resizeListText);


/* A single, cached Scryfall set-directory request when the picker is first opened.
   Filtering and image loading never wait for this request. */
const SET_DIRECTORY_CACHE='brondels-set-directory-v1';
const SET_DIRECTORY_AGE=30*24*60*60*1000;
let setNames=Object.create(null),setNamesFetchedAt=0,setNamesLoading=null;
try{
 const saved=JSON.parse(localStorage.getItem(SET_DIRECTORY_CACHE)||'null');
 if(saved&&saved.names&&typeof saved.names==='object'&&!Array.isArray(saved.names)){
  setNames=Object.assign(Object.create(null),saved.names);
  setNamesFetchedAt=Number(saved.at)||0;
 }
}catch(e){}
function setLabel(code){
 const name=setNames[String(code).toLowerCase()];
 return name?code+' · '+name:code;
}
function ensureSetNames(){
 if(setNamesFetchedAt&&Date.now()-setNamesFetchedAt<SET_DIRECTORY_AGE)return Promise.resolve();
 if(setNamesLoading)return setNamesLoading;
 setNamesLoading=(async()=>{
  try{
   const response=await fetch('https://api.scryfall.com/sets',{headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000)});
   if(!response.ok)throw Error('HTTP '+response.status);
   const payload=await response.json();
   if(!Array.isArray(payload.data))throw Error('Invalid set directory');
   const fresh=Object.create(null);
   for(const set of payload.data){
    if(set&&typeof set.code==='string'&&typeof set.name==='string'){
     fresh[set.code.toLowerCase()]=set.name;
    }
   }
   if(!Object.keys(fresh).length)throw Error('Empty set directory');
   setNames=fresh;
   setNamesFetchedAt=Date.now();
   try{localStorage.setItem(SET_DIRECTORY_CACHE,JSON.stringify({at:setNamesFetchedAt,names:setNames}));}catch(e){}
   refreshEditionPicker();
  }catch(e){
   // Continue to support searching by set code if Scryfall is unavailable.
   // Avoid repeated calls when the picker is reopened in this session.
   setNamesFetchedAt=Date.now()-SET_DIRECTORY_AGE+60*60*1000;
  }
 })().finally(()=>{setNamesLoading=null;});
 return setNamesLoading;
}
function refreshEditionPicker(){
 const selected=byId('set').value;
 byId('editionToggleLabel').textContent=selected==='all'?'Все издания':setLabel(selected);
 if(!byId('editionPanel').hidden)renderEditionOptions();
}
function renderEditionOptions(){
  const el=byId('editionOptions'),codes=[...byId('set').options].map(o=>({value:o.value,label:o.value==='all'?o.textContent:setLabel(o.value)}));
  const needle=byId('editionSearch').value.trim().toLocaleLowerCase();
  const counts=new Map();
  for(const card of app.cards){
    const code=String(card.s||'').toUpperCase();
    counts.set(code,(counts.get(code)||0)+1);
  }
  el.replaceChildren();
  const visible=codes.filter(o=>o.value==='all'||o.label.toLocaleLowerCase().includes(needle));
  for(const opt of visible){
    const button=document.createElement('button');button.type='button';button.className='edition-option';
    const name=node('span','',opt.label);
    const count=node('span','edition-count',(opt.value==='all'?app.cards.length:(counts.get(opt.value)||0)).toLocaleString('ru-RU'));
    button.append(name,count);
    button.setAttribute('aria-pressed',String(byId('set').value===opt.value));
    button.onclick=()=>{
      byId('set').value=opt.value;
      closeEditionPicker();
      refreshEditionPicker();
      byId('set').dispatchEvent(new Event('change',{bubbles:true}));
      byId('editionToggle').focus();
    };
    el.append(button);
  }
  if(!visible.length)el.append(Object.assign(document.createElement('p'),{textContent:'Сеты не найдены'}));
}
function closeEditionPicker(){
 byId('editionPanel').hidden=true;
 byId('editionToggle').setAttribute('aria-expanded','false');
}
byId('editionToggle').onclick=()=>{
 const panel=byId('editionPanel'),opening=panel.hidden;
 panel.hidden=!opening;byId('editionToggle').setAttribute('aria-expanded',String(opening));
 if(opening){byId('editionSearch').value='';renderEditionOptions();byId('editionSearch').focus();ensureSetNames();}
};
byId('editionSearch').addEventListener('input',renderEditionOptions);
byId('editionControl').addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!byId('editionPanel').hidden){
    e.preventDefault();closeEditionPicker();byId('editionToggle').focus();
  }
});
document.addEventListener('pointerdown',e=>{
  if(!byId('editionPanel').hidden&&!byId('editionControl').contains(e.target))closeEditionPicker();
});

byId('galleryMode').onclick=()=>mode('gallery');
byId('catalogMode').onclick=()=>mode('catalog');
let searchDebounce;byId('search').addEventListener('input',()=>{clearTimeout(searchDebounce);searchDebounce=setTimeout(requestRender,150);});
const onFilterUpdate=()=>{requestRender();if(metadataFilterActive()&&!app.listMode)startMetadataLoad();};
for(const id of ['sort','set','offer'])byId(id).addEventListener('change',render);
for(const id of ['type','rarity'])byId(id).addEventListener('change',onFilterUpdate);
MTG_FILTER_META.makeCombos('color',onFilterUpdate);
MTG_FILTER_META.makeCombos('identity',onFilterUpdate);
byId('resetfilters').onclick=()=>{byId('search').value='';byId('listText').value='';resizeListText();for(const id of ['set','offer','color','identity','type','rarity'])byId(id).value='all';MTG_FILTER_META.comboReset('color');MTG_FILTER_META.comboReset('identity');byId('sort').value='original';refreshEditionPicker();closeEditionPicker();render();};
byId('more').onclick=appendCards;
byId('closeDialog').onclick=closeCard;
byId('cardDialog').addEventListener('close',()=>{app.opened=null;});
byId('cardDialog').onclick=e=>{if(e.target===byId('cardDialog'))closeCard();};
refresh();
setInterval(checkCollectionRevision,COLLECTION_POLL_MS);
document.addEventListener('visibilitychange',()=>{
 if(!document.hidden)checkCollectionRevision();
});
window.addEventListener('online',checkCollectionRevision);
