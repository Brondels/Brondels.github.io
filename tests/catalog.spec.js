const {test,expect}=require('@playwright/test');
test('catalog loads and search responds',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/');await expect(page.locator('#search')).toBeVisible();
 await page.locator('#search').fill('zzzz-no-such-card-12345');
 await expect(page.locator('#empty')).toBeVisible();
 expect(errors).toEqual([]);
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