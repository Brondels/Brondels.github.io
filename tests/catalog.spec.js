const {test,expect}=require('@playwright/test');
const cards=[{n:'Sol Ring',s:'CMM',c:'396',f:'',q:2},{n:'Sol Ring',s:'C21',c:'263',f:'',q:1},{n:'Arcane Signet',s:'CMM',c:'375',f:'',q:1}];
async function fixture(page,status=200){
 await page.route('**/rest/v1/collection_public?**',route=>route.fulfill({status,json:status===200?[{revision:1,payload:{version:1,cards,metadata:{}}}]:{message:'Unavailable'},headers:{'access-control-allow-origin':'*'}}));
 await page.route('**/storage/v1/object/public/**',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'}));
}
test('catalog renders backend fixture, groups variants and searches positively and negatively',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await fixture(page);
 const response=page.waitForResponse(r=>r.url().includes('/rest/v1/collection_public?')&&r.status()===200);
 await page.goto('/');await response;
 const tiles=page.locator('#catalog article.card');
 await expect(tiles).toHaveCount(2);
 await page.locator('#search').fill('Sol Ring');
 await expect(tiles).toHaveCount(1);
 await expect(tiles.locator('h3')).toHaveText('Sol Ring');
 await expect(tiles.locator('.card-tag')).toContainText('×3');
 await tiles.locator('.open-card').click();
 await expect(page.locator('#versions article.version')).toHaveCount(2);
 expect(errors).toEqual([]);
});
test('negative search only after successful catalog load',async({page})=>{
 await fixture(page);await page.goto('/');
 await expect(page.locator('#catalog article.card')).toHaveCount(2);
 await page.locator('#search').fill('zzzz-no-such-card-12345');
 await expect(page.locator('#catalog article.card')).toHaveCount(0);
 await expect(page.locator('#empty')).toBeVisible();
});
test('backend failure does not masquerade as loaded collection',async({page})=>{
 await fixture(page,503);await page.goto('/');
 await expect(page.getByText('Ошибка подключения (503)',{exact:true})).toBeVisible();
 await expect(page.locator('#catalog article.card')).toHaveCount(0);
});
test('anonymous admin remains locked',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/admin/');await expect(page.locator('#adminLoginForm')).toBeVisible();
 await expect(page.locator('#adminApp')).toBeHidden();expect(errors).toEqual([]);
});
test('mobile catalog has no horizontal overflow',async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.goto('/');
 await expect(page.locator('#search')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
});
test('QA-012 retries the same revision after initial render fails',async({page})=>{
 await fixture(page);
 await page.addInitScript(()=>{
  const original=Element.prototype.replaceChildren;
  Element.prototype.replaceChildren=function(...args){
   if(this.id==='catalog'){
    Element.prototype.replaceChildren=original;
    throw Error('fixture render failure');
   }
   return original.apply(this,args);
  };
 });
 await page.goto('/');
 await expect(page.locator('#status')).toContainText('fixture render failure');
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await expect(page.locator('#catalog article.card')).toHaveCount(2);
 await expect(page.locator('#status')).toContainText('Коллекция загружена');
});

test('QA-003 unavailable metadata keeps the filtered result visibly incomplete',async({page})=>{
 await fixture(page);
 await page.route('**/functions/v1/card-meta',route=>route.fulfill({json:{
  metadata:{},unavailable:['cmm/396','c21/263','cmm/375'],remaining:0,complete:true
 }}));
 await page.goto('/');
 await expect(page.locator('#catalog article.card')).toHaveCount(2);
 await page.locator('#rarity').selectOption('rare');
 await expect(page.locator('#status')).toContainText('недоступных');
 await expect(page.locator('#empty')).toBeVisible();
 await expect(page.locator('#empty')).toContainText('Результаты неполные');
});


test('QA-013 removing a catalogue subtree releases an undecoded artwork Blob URL',async({page})=>{
 await fixture(page);
 await page.route('**/functions/v1/card-art?**',route=>route.fulfill({
  contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>',
  headers:{'access-control-allow-origin':'*'}
 }));
 await page.goto('/');
 await expect(page.locator('#catalog article.card')).toHaveCount(2);
 const result=await page.evaluate(async()=>{
  const revoked=[];
  const revoke=URL.revokeObjectURL;
  URL.revokeObjectURL=url=>{revoked.push(url);revoke.call(URL,url);};
  const image=document.createElement('img');
  const tile=document.createElement('article');
  tile.append(image);
  document.getElementById('catalog').append(tile);
  let requestUrl;
  let received;
  const assigned=new Promise(resolve=>{received=resolve;});
  // Hold the decode by intercepting src on this element only.
  Object.defineProperty(image,'src',{set(url){requestUrl=url;if(url.startsWith('blob:'))received(url);}});
  window.MTG_CARD_IMAGES.set(image,{n:'Sol Ring',s:'CMM',c:'396'});
  image.dispatchEvent(new Event('error'));
  const blob=await assigned;
  const wasCurrent=requestUrl===blob&&revoked.length===0;
  tile.remove();
  await new Promise(resolve=>setTimeout(resolve,0));
  return {wasCurrent,revoked,blob,callbacksCleared:!image.onload&&!image.onerror};
 });
 expect(result.wasCurrent).toBe(true);
 expect(result.revoked).toEqual([result.blob]);
 expect(result.callbacksCleared).toBe(true);
});
