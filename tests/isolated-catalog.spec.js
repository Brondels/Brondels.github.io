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
