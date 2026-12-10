'use strict';
const { performance } = require('node:perf_hooks');

const site = process.env.TEST_BASE_URL;
const backend = process.env.TEST_SUPABASE_URL;
const card = process.env.TEST_CARD_NAME || 'Sol Ring';
const users = Number(process.env.TEST_USERS || 70);
if (!site || !backend || process.env.TEST_CONFIRM_STAGING !== '1') {
 throw new Error('Set TEST_BASE_URL, TEST_SUPABASE_URL and TEST_CONFIRM_STAGING=1 for the isolated test environment.');
}
if (!Number.isInteger(users) || users < 1 || users > 70) throw new Error('TEST_USERS must be an integer from 1 to 70.');
const siteOrigin = new URL(site).origin;
const backendOrigin = new URL(backend).origin;
if ([siteOrigin, backendOrigin].some(origin => [
 'https://brondels.github.io', 'https://bykbzpwkebcfjzsslnrl.supabase.co',
].includes(origin))) throw new Error('Use staging or a local site configured for staging.');
const { chromium, expect } = require('@playwright/test');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function visit(browser, index) {
 await delay(Math.floor(index / 10) * 1000);
 const start = performance.now();
 const context = await browser.newContext({
  viewport: index % 3 === 0 ? { width: 390, height: 844 } : { width: 1280, height: 900 },
  serviceWorkers: 'block',
 });
 try {
  await context.route('**/*', route => {
   const url = new URL(route.request().url());
   return [siteOrigin, backendOrigin].includes(url.origin) ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  const backendStatuses = {};
  page.on('response', response => {
   const url = new URL(response.url());
   if (url.origin !== backendOrigin) return;
   const endpoint = url.pathname.includes('/storage/') ? 'storage' : url.pathname.split('/').pop();
   const key = endpoint + ':' + response.status();
   backendStatuses[key] = (backendStatuses[key] || 0) + 1;
  });
  const loaded = page.waitForResponse(response => {
   const url = new URL(response.url());
   return url.origin === backendOrigin && url.pathname === '/rest/v1/collection_public' && response.ok();
  });
  try {
   await Promise.all([page.goto(site, { waitUntil: 'domcontentloaded' }), loaded]);
   await page.locator('#search').fill(card);
   const tile = page.locator('#catalog article.card').filter({ has: page.getByRole('heading', { name: card, exact: true }) });
   await expect(tile).toHaveCount(1, { timeout: 15000 });
   await expect.poll(() => tile.locator('img').evaluate(img => img.complete && img.naturalWidth > 0 && !img.src.startsWith('data:')),
    { timeout: 30000 }).toBe(true);
   await tile.locator('.open-card').click();
   await expect(page.locator('#versions article.version').first()).toBeVisible();
   return { user: index + 1, durationMs: Math.round(performance.now() - start), backendStatuses };
  } catch (error) {
   return { user: index + 1, error: error.message, backendStatuses };
  }
 } finally {
  await context.close();
 }
}

async function main() {
 const browser = await chromium.launch();
 try {
  const results = await Promise.all(Array.from({ length: users }, (_, i) => visit(browser, i).catch(error => ({ user: i + 1, error: error.message, backendStatuses: {} }))));
  const durations = results.flatMap(result => result.error ? [] : [result.durationMs]).sort((a, b) => a - b);
  const p95Ms = durations.length ? durations[Math.ceil(durations.length * 0.95) - 1] : null;
  console.log(JSON.stringify({ users, passed: durations.length, failed: users - durations.length, successRate: durations.length / users, successfulSessionP95Ms: p95Ms, results }, null, 2));
  if (durations.length !== users) process.exitCode = 1;
 } finally {
  await browser.close();
 }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
