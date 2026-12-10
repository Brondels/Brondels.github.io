const { test, expect } = require('@playwright/test');

test('staging catalogue reads the winning snapshot from PostgREST', async ({page}) => {
 test.skip(!process.env.QA_LOCAL_API, 'Requires the isolated Supabase integration job');
 const response = page.waitForResponse(r => r.url().startsWith(process.env.QA_LOCAL_API + '/rest/v1/collection_public?') && r.ok());
 await page.goto('/');
 const rows = await (await response).json();
 expect(rows[0].revision).toBe(1);
 await page.getByRole('searchbox').fill('Race winner');
 await expect(page.locator('#catalog article.card h3')).toHaveText('Race winner');
 const art=page.locator('#catalog article.card img');
 const storageUrl=process.env.QA_LOCAL_API+'/storage/v1/object/public/mtg-art-cache/tst/1/normal.jpg';
 await art.scrollIntoViewIfNeeded();
 await expect.poll(()=>art.evaluate((img,url)=>img.currentSrc===url&&img.complete&&img.naturalWidth===1,storageUrl)).toBe(true);
 await page.locator('#catalog .open-card').click();
 await expect(page.locator('#versions article.version')).toHaveCount(1);
});


test('QA-014 card-meta excludes future cache entries without suppressing a refresh', async ({request})=>{
 test.skip(!process.env.QA_LOCAL_API, 'Requires the isolated Supabase integration job');
 const response=await request.get(process.env.QA_LOCAL_API+'/functions/v1/card-meta');
 expect(response.status(),await response.text()).toBe(200);
 const payload=await response.json();
 expect(payload.metadata['cmm/396']).toMatchObject({mv:1,type:'Artifact'});
 expect(payload.metadata).not.toHaveProperty('tst/1');
 expect(payload.unavailable).not.toContain('tst/1');
 expect(payload).toMatchObject({remaining:1,complete:false});
});

test('cold Storage miss loads through card-art and fills Storage',async({page,request})=>{
 test.skip(!process.env.QA_LOCAL_API, 'Requires the isolated Supabase integration job');
 const origin=process.env.QA_LOCAL_API;
 const storageUrl=origin+'/storage/v1/object/public/mtg-art-cache/tst/1/art_crop.jpg';
 await page.goto('/');
 await expect(page.locator('#catalog article.card h3')).toHaveText('Race winner');
 const before=await request.get(storageUrl);
 expect([400,404]).toContain(before.status());
 const traffic=[];
 const isArt=url=>url.startsWith(origin+'/functions/v1/card-art?')||url.includes('/storage/v1/object/public/mtg-art-cache/');
 page.on('response',r=>{if(isArt(r.url()))traffic.push([r.status(),r.url()]);});
 page.on('requestfailed',r=>{if(isArt(r.url()))traffic.push([r.failure()?.errorText,r.url()]);});

 try{
  const art=page.locator('#catalog article.card img');
  // Chromium can block the JSON error response for a cross-origin img (ORB).
  const [,response]=await Promise.all([
   page.waitForRequest(r=>r.url()===storageUrl&&r.resourceType()==='image',{timeout:12000}),
   page.waitForResponse(r=>r.url().startsWith(origin+'/functions/v1/card-art?')&&new URL(r.url()).searchParams.get('v')==='art_crop',{timeout:26000}),
   (async()=>{await page.locator('#galleryMode').click();await art.scrollIntoViewIfNeeded();})()
  ]);
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toBe('image/png');
  await expect.poll(()=>art.evaluate(img=>img.currentSrc.startsWith('blob:')&&img.complete&&img.naturalWidth===1)).toBe(true);
  const stored=await request.get(storageUrl);
  expect(stored.status()).toBe(200);
  expect(await stored.body()).toEqual(await response.body());
 }catch(error){
  console.log('Isolated artwork traffic:',JSON.stringify(traffic));
  throw error;
 }
});
