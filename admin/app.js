const cards=[];const $=id=>document.getElementById(id);let filtered=[],shown=0;let owner=false, hidePrices=false, cloudReady=false, cloud=null, dirty=false, revision=0;let metadata={};let listMode=false;let galleryView=false;let detailReturn=null;try{galleryView=localStorage.getItem("mtg-layout-v3")==="gallery"}catch(e){}const key=c=>[c.n,c.s,c.c,c.f].join('|');const inventoryKey='mtg-inventory-manager-v1';
function validCard(c){return c&&typeof c.n==='string'&&c.n.trim()&&typeof c.s==='string'&&c.s.trim()&&typeof c.c==='string'&&c.c.trim()&&['','*F*','*E*'].includes(c.f)&&Number.isSafeInteger(c.q)&&c.q>0;}

function mergeCards(){const m=new Map();for(const c of cards){const k=key(c);if(m.has(k))m.get(k).q+=c.q;else m.set(k,{...c});}cards.splice(0,cards.length,...m.values());}
function persistInventory(anchorOrState){mergeCards();try{localStorage.setItem(inventoryKey,JSON.stringify(cards));}catch(e){alert('Не удалось сохранить коллекцию в браузере. Экспортируй резервную копию.');}markDirty();renderPreserving(anchorOrState);}
mergeCards();
function manageQty(c,mode){if(running)return alert('Останови загрузку цен.');const raw=prompt(mode==='remove'?'Сколько экземпляров удалить?':mode==='add'?'Сколько экземпляров добавить?':'Новое количество экземпляров:',mode==='set'?String(c.q):'1');if(raw===null)return;const n=Number(raw);if(!Number.isSafeInteger(n)||n<1||(mode==='remove'&&n>c.q))return alert('Некорректное количество.');if(mode==='remove'&&!confirm('Удалить '+n+' экз. '+c.n+'?'))return;c.q=mode==='set'?n:mode==='add'?c.q+n:c.q-n;if(!c.q)cards.splice(cards.indexOf(c),1);persistInventory(c.n);}
const seed={};const provenance={};let prices={...seed};try{prices={...seed,...JSON.parse(localStorage.getItem('mtg-toptrade-prices-corrected-v2')||'{}')}}catch(e){}let sf={};try{sf=JSON.parse(localStorage.getItem('mtg-scryfall-usd-v1')||'{}')}catch(e){}const rate=()=>Number($('rate').value)>0?Number($('rate').value):83.7995;const price=c=>typeof prices[key(c)]==='number'?prices[key(c)]:typeof sf[key(c)]?.usd==='number'?Math.round(sf[key(c)].usd*rate()*100)/100:null;const rub=n=>n.toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₽';function save(){try{localStorage.setItem('mtg-toptrade-prices-corrected-v2',JSON.stringify(prices))}catch(e){}markDirty();}function totals(){const target=$('valuation');target.replaceChildren();const hidden=!owner&&hidePrices;const known=hidden?[]:cards.filter(c=>price(c)!==null);const total=hidden?null:rub(known.reduce((a,c)=>a+price(c)*c.q,0));const add=(tag,cls,value)=>{const el=document.createElement(tag);el.className=cls;el.textContent=value;target.append(el);return el;};const primary=add('div','valuation-primary','');const title=document.createElement('span');title.className='valuation-title';title.textContent=hidden?'Стоимость скрыта':'Оценка коллекции';const val=document.createElement('strong');val.className='valuation-number';val.textContent=hidden?'—':total;primary.append(title,val);const info=add('div','valuation-metrics','');const metric=(label,value)=>{const w=document.createElement('div');w.className='valuation-metric';const n=document.createElement('strong');n.textContent=value;const t=document.createElement('span');t.textContent=label;w.append(n,t);info.append(w)};metric('Названий',new Set(cards.map(c=>c.n.toLowerCase())).size.toLocaleString('ru-RU'));metric('Экземпляров',cards.reduce((n,c)=>n+c.q,0).toLocaleString('ru-RU'));if(!hidden){metric('Оценено',known.length+' / '+cards.length);metric('Без цены',String(cards.length-known.length))}const note=add('div','valuation-note',hidden?'Владелец отключил публичное отображение цен.':'Приблизительная сумма по сохранённым ценам. Не является предложением о продаже.');}const enc=encodeURIComponent;function url(c,version,face){return `https://api.scryfall.com/cards/${enc(c.s.toLowerCase())}/${enc(c.c)}?format=image&version=${version}${face?'&face=back':''}`;}function append(){const end=Math.min(shown+60,filtered.length);for(const group of filtered.slice(shown,end)){const slot=document.createElement('section');slot.className='group-slot';const head=document.createElement('div');head.className='group-head';const refreshHead=()=>{const known=group.filter(c=>price(c)!==null);if(!owner&&hidePrices){head.textContent='×'+group.reduce((n,c)=>n+c.q,0)+' · '+group.length+' вариант(а)';return;}head.textContent='×'+group.reduce((n,c)=>n+c.q,0)+' · '+group.length+' вариант(а) · '+(known.length?rub(known.reduce((n,c)=>n+price(c)*c.q,0)):'Нет оценки')+(known.length<group.length&&known.length?' (частично)':'');};refreshHead();slot.append(head);const details=document.createElement('details');const summary=document.createElement('summary');summary.textContent='Другие издания / варианты ('+(group.length-1)+')';details.append(summary);for(const [variantIndex,c] of group.entries()){const a=document.createElement('article'), im=document.createElement('img');let back=false;im.alt=c.n;im.loading='lazy';MTG_CARD_IMAGES.set(im,c,galleryView?'art_crop':$('mode').value,false);a.append(im);const h=document.createElement('h2'),link=document.createElement('a');link.textContent=c.n;link.href=`https://scryfall.com/search?q=${enc('!"'+c.n+'" set:'+c.s.toLowerCase())}`;link.target='_blank';link.rel='noopener';h.append(link);a.append(h);const meta=document.createElement('small');meta.textContent=`×${c.q} · ${c.s} #${c.c} ${c.f}`;if(c.f.includes('*F*'))meta.className='foil';a.append(meta);const tag=document.createElement('small');tag.textContent=c.offer==='sell'?' · Продаю':c.offer==='trade'?' · Обмен':'';a.append(tag);if(owner){const offer=document.createElement('select');for(const [v,t] of [['','Не предлагается'],['sell','Продаю'],['trade','Обмен']])offer.add(new Option(t,v));offer.value=c.offer||'';offer.onchange=()=>{c.offer=offer.value;persistInventory(c.n)};a.append(offer);}const edit=document.createElement('button');edit.className='editprint';edit.textContent='Изменить издание';edit.onclick=()=>openEditor(c);if(owner)a.append(edit);const actions=document.createElement('div');actions.style.cssText='display:flex;flex-wrap:wrap;gap:4px;margin-top:5px';for(const [label,mode] of [['+','add'],['−','remove'],['Кол-во','set']]){const b=document.createElement('button');b.textContent=label;b.style.cssText='padding:5px;font-size:12px';b.onclick=()=>manageQty(c,mode);actions.append(b);}if(owner)a.append(actions);const market=document.createElement('a');market.className='market';market.href='https://topdeck.ru/apps/toptrade/singles/search';market.target='_blank';market.rel='noopener';market.textContent='TOPTrade — поиск цены';a.append(market);const row=document.createElement('div');row.className='price';const inp=document.createElement('input');inp.type='number';inp.min='0';inp.step='0.01';inp.placeholder='Цена ₽';inp.setAttribute('aria-label','Цена за экземпляр '+c.n);inp.value=price(c)??'';const sum=document.createElement('small');const update=()=>sum.textContent=price(c)===null?'Нет оценки':rub(price(c)*c.q)+' всего';update();inp.onchange=()=>{if(inp.value===''||!Number.isFinite(+inp.value)||+inp.value<0)delete prices[key(c)];else prices[key(c)]=+inp.value;save();update();refreshHead();totals();};row.append(inp,sum);if(owner||!hidePrices){inp.readOnly=!owner;a.append(row);}if((owner||!hidePrices)&&typeof prices[key(c)]!=='number' && sf[key(c)]){const source=document.createElement('small');source.className='market';source.textContent='Scryfall · $'+sf[key(c)].usd+' · '+sf[key(c)].date;a.append(source);}if((owner||!hidePrices)&&provenance[key(c)]){const source=document.createElement('a');source.className='market';source.href=provenance[key(c)].url;source.target='_blank';source.rel='noopener';source.textContent=provenance[key(c)].text+' · TopDeck';a.append(source);}if(c.n.includes(' // ')){const b=document.createElement('button');b.textContent='Другая сторона';b.style.marginTop='8px';b.onclick=()=>{back=!back;MTG_CARD_IMAGES.set(im,c,galleryView?'art_crop':$('mode').value,back);};a.append(document.createElement('br'),b);} if(variantIndex===0){const peek=document.createElement('button');peek.className='gallery-peek';peek.type='button';peek.textContent='Подробнее о карте →';peek.onclick=()=>openCardDetails(c.n);a.append(peek);const catalogPeek=document.createElement('button');catalogPeek.className='catalog-peek';catalogPeek.type='button';catalogPeek.textContent=group.length>1?'Все варианты ('+group.length+') →':'Подробнее о карте →';catalogPeek.onclick=()=>openCardDetails(c.n);a.append(catalogPeek);slot.append(a);}else details.append(a);}if(detailReturn){slot.classList.add('detail-slot');const title=document.createElement('div');title.className='detail-section-heading';const quantity=group.reduce((n,c)=>n+c.q,0);title.textContent='Все варианты в коллекции · '+group.length+' изданий / покрытий · '+quantity+' экз.';slot.insertBefore(title,slot.children[1]);const variants=document.createElement('div');variants.className='detail-variants';for(const a of [...slot.querySelectorAll(':scope > article'),...details.querySelectorAll('article')])variants.append(a);slot.append(variants);}$('grid').append(slot);}shown=end;$('more').hidden=shown>=filtered.length;}function render(){restoreViewGeneration++;renderListFeedback();const nav=$('detailnav');nav.hidden=!detailReturn;$('backgallery').textContent=detailReturn?.view==='catalog'?'← Назад к каталогу':'← Назад к галерее';$('detailtitle').textContent=detailReturn?'Просмотр: '+detailReturn.title:'';document.body.classList.toggle('gallery',galleryView);document.body.classList.toggle('detail-mode',!!detailReturn);$('viewgallery').setAttribute('aria-pressed',String(galleryView));$('viewcatalog').setAttribute('aria-pressed',String(!galleryView));const q=$('search').value.toLowerCase().trim(),listItems=listMode?MTG_LIST_SEARCH.read($('listText').value):null;filtered=cards.filter(c=>detailReturn?c.n.toLowerCase()===detailReturn.title.toLowerCase():(listMode?MTG_LIST_SEARCH.matches(c,listItems):(c.n+' '+c.s+' '+c.c).toLowerCase().includes(q)));filtered=filtered.filter(c=>{if(detailReturn||listMode)return true;const m=MTG_FILTER_META.get(c,metadata),o=$('tradefilter').value;return (o==='all'||c.offer===o)&&MTG_FILTER_META.matching(c,m,{color:$('colorfilter').value,identity:$('identityfilter').value,type:$('typefilter').value,rarity:$('rarityfilter').value,colorCombo:MTG_FILTER_META.comboValue('colorfilter'),identityCombo:MTG_FILTER_META.comboValue('identityfilter')})});const s=listMode?'original':$('sort').value;if(s==='name')filtered.sort((a,b)=>a.n.localeCompare(b.n));if(s==='qty')filtered.sort((a,b)=>b.q-a.q);if(s==='price'||s==='total')filtered.sort((a,b)=>(price(b)===null?-1:price(b)*(s==='total'?b.q:1))-(price(a)===null?-1:price(a)*(s==='total'?a.q:1)));if(s==='set')filtered.sort((a,b)=>a.s.localeCompare(b.s));document.body.classList.toggle('art',!galleryView&&$('mode').value==='art_crop');const count=filtered.reduce((a,c)=>a+c.q,0);const groups=new Map();for(const c of filtered){const k=c.n.toLowerCase();if(!groups.has(k))groups.set(k,[]);groups.get(k).push(c);}filtered=[...groups.values()];const groupQty=g=>g.reduce((n,c)=>n+c.q,0);const groupTotal=g=>g.some(c=>price(c)!==null)?g.reduce((n,c)=>n+(price(c)??0)*c.q,0):-1;if(s==='qty')filtered.sort((a,b)=>groupQty(b)-groupQty(a));if(s==='total')filtered.sort((a,b)=>groupTotal(b)-groupTotal(a));$('stats').textContent=`${filtered.length} из ${new Set(cards.map(c=>c.n.toLowerCase())).size} названий · ${count} экземпляров`;totals();shown=0;$('grid').replaceChildren();append();}const filterIds=['search','sort','mode','tradefilter','colorfilter','identityfilter','typefilter','rarityfilter'];
function setView(mode,searchName){const state=captureViewState();detailReturn=null;galleryView=mode==='gallery';try{localStorage.setItem('mtg-layout-v3',mode)}catch(e){}if(searchName!==undefined)$('search').value=searchName;renderPreserving(state);}
function openCardDetails(name){if(detailReturn)return;detailReturn={title:name,view:galleryView?'gallery':'catalog',values:Object.fromEntries(filterIds.map(id=>[id,$(id).value])),scrollY:window.scrollY,shown,viewState:captureViewState(name)};galleryView=false;$('search').value=name;render();requestAnimationFrame(()=>$('detailnav').scrollIntoView({behavior:'smooth',block:'start'}));}
function returnToGallery(){if(!detailReturn)return;const previous=detailReturn;detailReturn=null;for(const [id,value] of Object.entries(previous.values))$(id).value=value;galleryView=previous.view==='gallery';try{localStorage.setItem('mtg-layout-v3',previous.view)}catch(e){}render();restoreViewState(previous.viewState||{shown:previous.shown,scrollY:previous.scrollY,anchorIndex:-1,anchorName:null,offset:null,expandedNames:[]});}
$('backgallery').onclick=returnToGallery;
$('viewgallery').onclick=()=>setView('gallery');$('viewcatalog').onclick=()=>setView('catalog');

function renderListFeedback(){
 if(!listMode)return;
 const items=MTG_LIST_SEARCH.read($('listText').value),container=$('listFeedback');
 container.replaceChildren();
 if(!items.length){container.textContent='Пока список пуст, показана вся коллекция. Вставь или введи названия — останутся только найденные карты.';return;}
 const result=MTG_LIST_SEARCH.results(items,cards);
 const count=document.createElement('span');count.className='list-count';count.textContent='Найдено: '+result.found.length+' из '+items.length+' названий';container.append(count);
 if(result.missing.length){const missing=document.createElement('details');missing.className='missing-list';const title=document.createElement('summary');title.textContent='Нет в коллекции ('+result.missing.length+')';missing.append(title);const text=document.createElement('div');text.textContent=result.missing.map(c=>c.label).join(' · ');missing.append(text);container.append(missing);}
}
function resizeListText(){
 const area=$('listText');
 if($('listSearchArea').hidden)return;
 area.style.height='auto';
 area.style.height=Math.max(112,area.scrollHeight)+'px';
}
function setSearchMode(isList){
 listMode=isList;
 $('listSearchArea').hidden=!isList;
 $('search').closest('.search-wrap').hidden=isList;
 document.querySelector('.filters-panel').hidden=isList;
 $('singleSearch').setAttribute('aria-pressed',String(!isList));
 $('listSearch').setAttribute('aria-pressed',String(isList));
 render();
 if(isList)requestAnimationFrame(resizeListText);
}
$('singleSearch').onclick=()=>setSearchMode(false);
$('listSearch').onclick=()=>setSearchMode(true);
$('listText').addEventListener('input',()=>{resizeListText();render();});
window.addEventListener('resize',resizeListText);


$('resetfilters').onclick=()=>{detailReturn=null;$('search').value='';$('listText').value='';resizeListText();$('sort').value='original';$('mode').value='normal';for(const id of ['tradefilter','colorfilter','identityfilter','typefilter','rarityfilter'])$(id).value='all';MTG_FILTER_META.comboReset('colorfilter');MTG_FILTER_META.comboReset('identityfilter');render();};
MTG_FILTER_META.makeCombos('colorfilter',render);
MTG_FILTER_META.makeCombos('identityfilter',render);
let searchTimer;for(const id of ['search','sort','mode','tradefilter','typefilter','rarityfilter'])$(id).addEventListener(id==='search'?'input':'change',()=>{clearTimeout(searchTimer);if(id==='search')searchTimer=setTimeout(render,150);else render();});$('more').onclick=append;$('exportcollection').onclick=()=>{const u=URL.createObjectURL(new Blob([cards.map(c=>`${c.q} ${c.n} (${c.s}) ${c.c}${c.f?' '+c.f:''}`).join('\n')],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=u;a.download='mtg_collection_edited.txt';a.click();URL.revokeObjectURL(u);};$('export').onclick=()=>{const lines=['id;name;set;number;foil;quantity;price_rub',...cards.map((c,i)=>[i+1,c.n,c.s,c.c,c.f,c.q,price(c)??''].join(';'))];const u=URL.createObjectURL(new Blob(['\ufeff'+lines.join('\n')],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=u;a.download='mtg_toptrade_prices.csv';a.click();URL.revokeObjectURL(u);};$('import').onclick=()=>$('csv').click();$('csv').onchange=async()=>{const file=$('csv').files[0];if(!file)return;let count=0;for(const line of (await file.text()).replace(/^\uFEFF/,'').split(/\r?\n/).slice(1)){const [id,n,s,num,f,q,p]=line.split(';');const c=cards.find(c=>c.n===n&&c.s===s&&c.c===num&&c.f===f);if(c&&p&&Number.isFinite(Number(p.replace(',','.')))&&Number(p.replace(',','.'))>=0){prices[key(c)]=Number(p.replace(',','.'));count++;}}save();renderPreserving();alert('Импортировано цен: '+count);$('csv').value='';};let running=false,stop=false;const wait=ms=>new Promise(r=>setTimeout(r,ms));$('rate').onchange=()=>{markDirty();renderPreserving()};$('stopprices').onclick=()=>{stop=true};$('fetchprices').onclick=async()=>{if(running)return;running=true;stop=false;$('fetchprices').disabled=true;let done=0,errors=0;try{for(let i=0;i<cards.length&&!stop;i+=75){const batch=cards.slice(i,i+75);const identifiers=[...new Map(batch.map(c=>[c.s.toLowerCase()+'/'+c.c,{set:c.s.toLowerCase(),collector_number:c.c}])).values()];try{const res=await fetch('https://api.scryfall.com/cards/collection',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({identifiers})});if(!res.ok)throw Error('HTTP '+res.status);const data=await res.json();const lookup=new Map(data.data.map(d=>[d.set+'/'+d.collector_number,d]));for(const c of batch){const d=lookup.get(c.s.toLowerCase()+'/'+c.c);if(d)metadata[key(c)]=MTG_FILTER_META.normalise(d);const field=c.f.includes('*F*')?'usd_foil':c.f.includes('*E*')?'usd_etched':'usd';const v=d?.prices?.[field];if(v!=null&&v!==''&&Number.isFinite(Number(v)))sf[key(c)]={usd:Number(v),date:new Date().toISOString().slice(0,10)};else delete sf[key(c)];}try{localStorage.setItem('mtg-scryfall-usd-v1',JSON.stringify(sf))}catch(e){}done+=batch.length;markDirty();}catch(e){errors++;$('progress').textContent='Ошибка загрузки: '+e.message;if(errors>=3)break;} $('progress').textContent=`Проверено ${done} / ${cards.length}; цены Scryfall: ${Object.keys(sf).length}; ошибок пакетов: ${errors}`;totals();await wait(250);}}finally{running=false;if(done)markDirty();$('fetchprices').disabled=false;renderPreserving();$('progress').textContent=`${stop?'Остановлено':'Загрузка завершена'}: проверено ${done} из ${cards.length}; цен Scryfall ${Object.keys(sf).length}; ошибок пакетов ${errors}.`;}};

/* ADMIN_VIEW_STATE_START
   Keep the same card in the same viewport position whenever collection data
   changes. Search/filter changes remain deliberate navigations. */
let restoreViewGeneration=0;
function captureViewState(preferredName){
 const slots=$('grid').children;
 const limit=Math.min(shown,slots.length,filtered.length);
 const expandedNames=[];
 for(let i=0;i<limit;i++){
  const name=filtered[i]?.[0]?.n;
  if(name&&slots[i].querySelector(':scope > details')?.open)expandedNames.push(name.toLocaleLowerCase());
 }
 let anchorIndex=-1;
 if(typeof preferredName==='string'&&preferredName){
  const wanted=preferredName.toLocaleLowerCase();
  const index=filtered.findIndex(g=>g[0]?.n.toLocaleLowerCase()===wanted);
  if(index>=0&&index<limit)anchorIndex=index;
 }
 if(anchorIndex<0&&limit){
  const line=Math.min(Math.max(window.innerHeight*0.18,30),180);
  let nearest=Infinity;
  for(let i=0;i<limit;i++){
   const rect=slots[i].getBoundingClientRect();
   if(rect.bottom>line&&rect.top<window.innerHeight){anchorIndex=i;break;}
   const distance=Math.abs(rect.top-line);
   if(distance<nearest){nearest=distance;anchorIndex=i;}
  }
 }
 const slot=anchorIndex>=0?slots[anchorIndex]:null;
 return {
  shown,scrollY:window.scrollY,anchorIndex,
  anchorName:anchorIndex>=0?filtered[anchorIndex]?.[0]?.n.toLocaleLowerCase():null,
  offset:slot?slot.getBoundingClientRect().top:null,
  expandedNames
 };
}
function restoreViewState(state){
 if(!state)return;
 const token=++restoreViewGeneration;
 const index=state.anchorName?filtered.findIndex(g=>g[0]?.n.toLocaleLowerCase()===state.anchorName):-1;
 const needed=Math.max(state.shown||0,index+1);
 while(shown<Math.min(needed,filtered.length))append();
 const expanded=new Set(state.expandedNames||[]);
 const slots=$('grid').children;
 for(let i=0;i<Math.min(shown,slots.length);i++){
  if(expanded.has(filtered[i]?.[0]?.n.toLocaleLowerCase())){
   const details=slots[i].querySelector(':scope > details');
   if(details)details.open=true;
  }
 }
 // The edited card can disappear from the current filter. In that case keep
 // the nearest remaining group instead of jumping to the top of the document.
 const anchor=index>=0?index:Math.min(Math.max(state.anchorIndex??-1,0),shown-1);
 requestAnimationFrame(()=>requestAnimationFrame(()=>{
  if(token!==restoreViewGeneration)return;
  const slot=anchor>=0?$('grid').children[anchor]:null;
  if(slot&&Number.isFinite(state.offset)){
   window.scrollTo({top:Math.max(0,window.scrollY+slot.getBoundingClientRect().top-state.offset),behavior:'instant'});
  }else if(Number.isFinite(state.scrollY)){
   window.scrollTo({top:Math.max(0,state.scrollY),behavior:'instant'});
  }
 }));
}
function renderPreserving(stateOrName){
 const state=stateOrName&&typeof stateOrName==='object'&&Number.isFinite(stateOrName.scrollY)
  ?stateOrName:captureViewState(stateOrName);
 render();
 restoreViewState(state);
}
/* ADMIN_VIEW_STATE_END */

let editorToken=0;
$('edclose').onclick=()=>$('editor').close();
$('editor').addEventListener('close',()=>{editorToken++});
async function openEditor(c){
 if(running){alert('Сначала дождись завершения загрузки цен или останови её.');return;}
 const token=++editorToken;const i=cards.indexOf(c);$('edtitle').textContent=c.n;$('edlist').replaceChildren();$('edstatus').textContent='Загрузка изданий…';$('edfinish').value=c.f.includes('*F*')?'*F*':c.f.includes('*E*')?'*E*':'';$('edqty').max=c.q;$('edqty').value=1;$('editor').showModal();
 try{let next='https://api.scryfall.com/cards/search?unique=prints&order=released&q='+enc('!"'+c.n.split(' // ')[0]+'" game:paper');let results=[];while(next){const r=await fetch(next);if(!r.ok)throw Error('HTTP '+r.status);const d=await r.json();results.push(...d.data);next=d.has_more?d.next_page:null;if(token!==editorToken)return;if(next)await wait(150);}
 function display(){if(token!==editorToken)return;const f=$('edfinish').value,finish=f==='*F*'?'foil':f==='*E*'?'etched':'nonfoil';const available=results.filter(d=>d.finishes?.includes(finish));$('edlist').replaceChildren();$('edstatus').textContent=available.length+' вариантов. Выбери количество от 1 до '+c.q+' экз.';for(const d of available){const b=document.createElement('button');const im=document.createElement('img');im.loading='lazy';im.src=d.image_uris?.normal||d.card_faces?.[0]?.image_uris?.normal||url({s:d.set,c:d.collector_number},'normal',false);im.alt=d.name;const label=document.createElement('div');label.textContent=d.set_name+' · '+d.set.toUpperCase()+' #'+d.collector_number;const v=d.prices?.[f==='*F*'?'usd_foil':f==='*E*'?'usd_etched':'usd'];const cost=document.createElement('small');cost.textContent=v!=null?rub(Number(v)*rate()):'Нет цены';b.append(im,label,cost);b.onclick=()=>{const qty=Number($('edqty').value);if(!Number.isSafeInteger(qty)||qty<1||qty>c.q)return alert('Некорректное количество.');const changed={...c,q:qty,s:d.set.toUpperCase(),c:d.collector_number,f};if(key(changed)===key(c))return $('editor').close();if(!confirm('Заменить издание для '+qty+' экз.?'))return;const position=captureViewState(c.n);c.q-=qty;if(!c.q)cards.splice(cards.indexOf(c),1);cards.push(changed);if(v!=null&&Number.isFinite(Number(v)))sf[key(changed)]={usd:Number(v),date:new Date().toISOString().slice(0,10)};try{localStorage.setItem('mtg-scryfall-usd-v1',JSON.stringify(sf))}catch(e){}$('editor').close();persistInventory(position);};$('edlist').append(b);}}
 $('edfinish').onchange=display;display();}catch(e){if(token===editorToken)$('edstatus').textContent='Не удалось загрузить издания: '+e.message;}
}
$('addcard').onclick=()=>{if(running)return alert('Останови загрузку цен.');const n=prompt('Точное английское название карты');if(!n)return;const set=prompt('Код издания (например M20)');if(!set)return;const num=prompt('Коллекционный номер');if(!num)return;const finish=prompt('Покрытие: N (обычная), F (foil), E (etched)','N');if(finish===null)return;const f=({N:'',F:'*F*',E:'*E*'})[finish.toUpperCase()];const q=Number(prompt('Количество','1'));const c={n:n.trim(),s:set.trim().toUpperCase(),c:num.trim(),f,q};if(!validCard(c))return alert('Некорректные данные.');cards.push(c);persistInventory();};
$('backup').onclick=()=>{const blob=new Blob([JSON.stringify({version:1,cards,prices,sf,metadata,hidePrices,rate:$('rate').value},null,2)],{type:'application/json'});const u=URL.createObjectURL(blob);const a=document.createElement('a');a.href=u;a.download='mtg_inventory_backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
$('restore').onclick=()=>{if(!running)$('backupfile').click();};$('backupfile').onchange=async()=>{try{if(running)throw Error('Останови загрузку цен');const d=JSON.parse(await $('backupfile').files[0].text());if(d.version!==1||!Array.isArray(d.cards)||!d.cards.every(validCard)||!d.prices||!d.sf)throw Error('Неверный формат');if(!confirm('Заменить коллекцию и цены данными резервной копии?'))return;cards.splice(0,cards.length,...d.cards);for(const k of Object.keys(prices))delete prices[k];for(const k of Object.keys(sf))delete sf[k];Object.assign(prices,d.prices);Object.assign(sf,d.sf);metadata=d.metadata||{};MTG_FILTER_META.seed(cards,metadata);hidePrices=!!d.hidePrices;$('hidevalue').checked=hidePrices;if(Number(d.rate)>0)$('rate').value=d.rate;save();localStorage.setItem('mtg-scryfall-usd-v1',JSON.stringify(sf));persistInventory();}catch(e){alert(e.message)}finally{$('backupfile').value='';}};
const actionMenu=$('actionmenu');actionMenu.addEventListener('click',e=>{if(e.target.closest('button')&&!e.target.closest('button').disabled)actionMenu.open=false;});document.addEventListener('click',e=>{if(!actionMenu.contains(e.target))actionMenu.open=false;});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&actionMenu.open){actionMenu.open=false;actionMenu.querySelector('summary').focus();}});
function ui(){for(const id of ['logout','publish','privacy','actionmenu','mfaSetup'])$(id).hidden=!owner;$('rate').disabled=!owner;$('hidevalue').checked=hidePrices;render()}
function snapshot(){return {version:1,cards,prices,sf,metadata,hidePrices,rate:$('rate').value}}
function apply(d){if(!d||!Array.isArray(d.cards)||!d.cards.every(validCard))throw Error('Некорректная база');cards.splice(0,cards.length,...d.cards);prices=d.prices||{};sf=d.sf||{};metadata=d.metadata||{};hidePrices=!!d.hidePrices;$('rate').value=d.rate||83.7995;dirty=false;ui()}
async function load(){const {data,error}=await cloud.from(owner?'collection_private':'collection_public').select('payload,revision').eq('id',1).maybeSingle();if(error)throw error;if(data){revision=data.revision;apply(data.payload)}else if(!owner){cards.splice(0);prices={};sf={};ui()}$('cloudstatus').textContent=data?'Коллекция синхронизирована':'Коллекция ещё не опубликована';}


let draftOwnerId=null,pendingDraft=null,draftSaveErrorShown=false;
function markDirty(){
 dirty=true;
 if(!owner||!cloudReady||!draftOwnerId)return;
 try{
  MTG_ADMIN_DRAFTS.save(draftOwnerId,revision,snapshot());
  draftSaveErrorShown=false;
  $('cloudstatus').textContent='Есть неопубликованные изменения · черновик сохранён в браузере';
 }catch(e){
  $('cloudstatus').textContent='Не удалось сохранить черновик на устройстве';
  if(!draftSaveErrorShown){
   draftSaveErrorShown=true;
   alert('Не удалось сохранить локальный черновик. Скачай резервную копию JSON перед закрытием страницы.');
  }
 }
}
function clearDraft(){
 if(draftOwnerId)try{MTG_ADMIN_DRAFTS.clear(draftOwnerId);}catch(e){console.warn('Не удалось очистить черновик',e);}
 pendingDraft=null;
}
function maybeRecoverDraft(){
 if(!draftOwnerId)return false;
 try{pendingDraft=MTG_ADMIN_DRAFTS.read(draftOwnerId,validCard);}
 catch(e){
  alert('Локальный черновик повреждён. Он не был удалён. Сохрани его копию и не редактируй коллекцию, пока не разберёшься с восстановлением.');
  return true; // Do not automatically start metadata updates that might overwrite it.
 }
 if(!pendingDraft)return false;
 const stale=pendingDraft.baseRevision!==revision;
 $('draftRecoveryText').textContent='Черновик от '+new Date(pendingDraft.savedAt).toLocaleString('ru-RU')+' (версия '+pendingDraft.baseRevision+'). '+
 (stale?'На сервере версия '+revision+'. После восстановления публикация будет заблокирована конфликтом версий, пока изменения не будут сверены.':'На сервере та же версия. Можно восстановить неопубликованные изменения.');
 $('draftRecoveryDialog').showModal();
 return true;
}
$('draftRecoveryDialog').addEventListener('cancel',e=>e.preventDefault());
$('draftRecover').onclick=()=>{
 if(!pendingDraft)return;
 const draft=pendingDraft;
 apply(draft.data);
 // Preserve optimistic concurrency; never silently overwrite newer data.
 revision=draft.baseRevision;
 pendingDraft=null;
 $('draftRecoveryDialog').close();
 markDirty();
 startAdminMetadataLoad();
};
$('draftDownload').onclick=()=>{
 if(!pendingDraft)return;
 const blob=new Blob([JSON.stringify(pendingDraft.data,null,2)],{type:'application/json'});
 const url=URL.createObjectURL(blob);
 const a=document.createElement('a');a.href=url;a.download='brondels_unpublished_draft.json';a.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
};
$('draftDiscard').onclick=()=>{
 if(!pendingDraft)return;
 if(!confirm('Удалить неопубликованный черновик с этого устройства и оставить серверную коллекцию? Восстановить его после удаления без скачанной копии будет нельзя.'))return;
 clearDraft();
 $('draftRecoveryDialog').close();
 $('cloudstatus').textContent='Загружена серверная коллекция';
 startAdminMetadataLoad();
};

let mfaEnrollingId=null;
function showAuthGate(mode,message=''){
 owner=false;cloudReady=false;
 $('adminApp').hidden=true;$('authGate').hidden=false;
 $('adminLoginForm').hidden=mode!=='login';
 $('mfaForm').hidden=mode!=='mfa';
 $('deniedInfo').hidden=mode!=='denied';
 $('authDescription').textContent=mode==='mfa'?'Для доступа к коллекции нужен второй фактор.':mode==='denied'?'Доступ запрещён.':'Панель управления доступна только владельцу коллекции.';
 $('authStatus').textContent=message;
}
function unlockAdmin(){
 $('authGate').hidden=true;$('adminApp').hidden=false;
}
$('adminLoginForm').onsubmit=async e=>{
 e.preventDefault();const button=$('authLoginButton');
 if(!cloud)return showAuthGate('login','Не настроено подключение к серверу.');
 button.disabled=true;$('authStatus').textContent='Проверяем учётную запись…';
 try{
  const {error}=await cloud.auth.signInWithPassword({email:$('authEmail').value.trim(),password:$('authPassword').value});
  $('authPassword').value='';
  if(error)throw error;
  await init();
 }catch(err){showAuthGate('login','Не удалось войти. Проверь почту и пароль.');}
 finally{button.disabled=false;}
};
$('mfaForm').onsubmit=async e=>{
 e.preventDefault();const button=$('mfaVerifyButton');button.disabled=true;
 try{
  const {data,error}=await cloud.auth.mfa.listFactors();if(error)throw error;
  const factor=data.totp.find(f=>f.status==='verified');
  if(!factor)throw Error('Не найден подтверждённый второй фактор.');
  const result=await cloud.auth.mfa.challengeAndVerify({factorId:factor.id,code:$('mfaCode').value.trim()});
  if(result.error)throw result.error;
  $('mfaCode').value='';
  await init();
 }catch(err){$('authStatus').textContent='Не удалось подтвердить код. Попробуй ещё раз.';}
 finally{button.disabled=false;}
};
async function leaveGate(){if(cloud)await cloud.auth.signOut({scope:'local'});$('mfaCode').value='';showAuthGate('login');}
$('mfaCancel').onclick=leaveGate;
$('deniedLogout').onclick=leaveGate;
$('mfaSetup').onclick=async()=>{
 if(!owner)return;
 try{
  const factors=await cloud.auth.mfa.listFactors();
  if(factors.error)throw factors.error;
  if(factors.data.totp.some(f=>f.status==='verified'))return alert('2FA уже подключена. Для управления устройствами используй Supabase Auth.');
  const {data,error}=await cloud.auth.mfa.enroll({factorType:'totp',friendlyName:'Brondels Archive'});
  if(error)throw error;
  mfaEnrollingId=data.id;
  const qr=String(data.totp.qr_code||'');
  $('mfaQr').src=qr.startsWith('data:image/')?qr:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(qr);
  $('mfaSecret').textContent=data.totp.secret;
  $('mfaEnrollCode').value='';$('mfaEnrollStatus').textContent='';
  $('mfaSetupDialog').showModal();
 }catch(err){alert('Не удалось начать подключение 2FA: '+err.message);}
};
$('mfaEnrollForm').onsubmit=async e=>{
 e.preventDefault();if(!mfaEnrollingId)return;
 try{
  const {error}=await cloud.auth.mfa.challengeAndVerify({factorId:mfaEnrollingId,code:$('mfaEnrollCode').value.trim()});
  if(error)throw error;
  mfaEnrollingId=null;$('mfaSecret').textContent='';$('mfaQr').removeAttribute('src');
  $('mfaSetupDialog').close();
  await init();
  alert('2FA включена. При следующем входе понадобится код из приложения.');
 }catch(err){$('mfaEnrollStatus').textContent='Проверь код: '+err.message;}
};
$('mfaEnrollCancel').onclick=async()=>{
 $('mfaSetupDialog').close();
 if(mfaEnrollingId){const id=mfaEnrollingId;mfaEnrollingId=null;await cloud.auth.mfa.unenroll({factorId:id}).catch(()=>{});}
 $('mfaSecret').textContent='';$('mfaQr').removeAttribute('src');
};

$('logout').onclick=async()=>{if(publishing||running)return alert('Дождись завершения операции');if(dirty&&!confirm('Неопубликованные изменения будут удалены с этого устройства. Выйти?'))return;const {error}=await cloud.auth.signOut({scope:'local'});if(error)return alert('Не удалось выйти: '+error.message);clearDraft();for(const k of [inventoryKey,'mtg-toptrade-prices-corrected-v2','mtg-scryfall-usd-v1'])localStorage.removeItem(k);location.reload()};
$('hidevalue').onchange=()=>{hidePrices=$('hidevalue').checked;markDirty()};
let publishing=false;
$('publish').onclick=async()=>{
 if(publishing)return;
 if(!owner||running)return alert('Дождись загрузки цен');
 publishing=true;
 const button=$('publish'),app=$('adminApp');
 const oldInert=app.inert;
 button.disabled=true;app.inert=true;
 try{
  const payload=JSON.stringify(snapshot());
  const {error}=await cloud.rpc('publish_collection',{p:JSON.parse(payload),expected:revision});
  if(error)throw error;
  revision++;
  if(JSON.stringify(snapshot())===payload){
   dirty=false;clearDraft();
   $('cloudstatus').textContent='Опубликовано '+new Date().toLocaleTimeString();
  }else{
   markDirty();
  }
 }catch(error){
  alert('Не опубликовано: '+(error?.message||error)+'\nЧерновик остаётся сохранённым на этом устройстве.');
 }finally{
  publishing=false;button.disabled=false;app.inert=oldInert;
 }
};

// Shared card characteristics live in Supabase; loading them is not an edit
// to the owner's private collection and should not create a dirty draft.
let adminMetadataLoading=false;
function startAdminMetadataLoad(){
 if(adminMetadataLoading||!owner||!cards.length)return;
 MTG_FILTER_META.seed(cards,metadata);
 const count=MTG_FILTER_META.missing(cards,metadata).length;
 if(!count){renderPreserving();return;}
 adminMetadataLoading=true;
 MTG_FILTER_META.ensure(cards,null,
  msg=>{$('progress').textContent=msg;},
  ()=>{renderPreserving();}
 ).then(()=>{adminMetadataLoading=false;renderPreserving();$('progress').textContent='Характеристики доступны через общий кеш.';})
 .catch(e=>{adminMetadataLoading=false;$('progress').textContent='Не удалось загрузить характеристики: '+e.message;});
}
async function init(){
 try{
  const cfg=window.MTG_CONFIG;
  if(!cfg?.url||!cfg?.key)throw Error('Нет настроек Supabase.');
  cloud=cloud||supabase.createClient(cfg.url,cfg.key,{auth:{storage:sessionStorage,storageKey:'brondels-archive-admin-session',persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
  const {data:account,error:authError}=await cloud.auth.getUser();
  if(authError&&!account?.user){showAuthGate('login');return;}
  if(!account?.user){showAuthGate('login');return;}
  const {data:factors,error:factorsError}=await cloud.auth.mfa.listFactors();
  if(factorsError)throw factorsError;
  if(factors.totp.some(f=>f.status==='verified')){
   const {data:level,error:levelError}=await cloud.auth.mfa.getAuthenticatorAssuranceLevel();
   if(levelError)throw levelError;
   if(level.currentLevel!=='aal2'){showAuthGate('mfa');return;}
  }
  const ownership=await cloud.rpc('is_collection_owner');
  if(ownership.error)throw ownership.error;
  if(ownership.data!==true){showAuthGate('denied');return;}
  owner=true;draftOwnerId=account.user.id;ui();
  await load();cloudReady=true;unlockAdmin();
  const has2FA=factors.totp.some(f=>f.status==='verified');
  $('mfaSetup').textContent=has2FA?'✓ 2FA подключена':'⚠ Включить 2FA';
  $('mfaSetup').classList.toggle('mfa-needed',!has2FA);
  if(!maybeRecoverDraft())startAdminMetadataLoad();
 }catch(err){showAuthGate('login','Ошибка проверки доступа: '+(err?.message||'Соединение недоступно'));}
}
window.addEventListener('beforeunload',e=>{if(owner&&dirty&&cloudReady){markDirty();e.preventDefault();e.returnValue=''}});init();