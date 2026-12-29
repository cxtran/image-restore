const {chromium}=require('playwright');
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try {
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  await page.route('http://studio.test/**',route=>{
   const url=new URL(route.request().url());
   if(url.pathname.startsWith('/api/'))return route.fulfill({status:401,json:{error:'Sign in'}});
   const file=path.join(__dirname,'../public',url.pathname.slice(1));
   return fs.existsSync(file)?route.fulfill({path:file}):route.fulfill({status:404,body:''});
  });
  // Exercise shared navigation without running generation or requiring an account.
  await page.route('**/remix.js*',route=>route.fulfill({body:''}));
  await page.route('**/remix-karaoke.js*',route=>route.fulfill({body:''}));
  await page.goto('http://studio.test/remix.html#karaoke');
  await page.locator('.studio-navigation').waitFor();
  assert.equal(await page.locator('.studio-nav-heading').count(),4);
  assert.equal(await page.locator('.studio-top-navigation a').count(),0);
  assert.equal(await page.locator('.music-navigation').isVisible(),false);
  assert.equal(await page.locator('.studio-navigation [aria-current=page]').getAttribute('href'),'/remix.html#karaoke');
  assert.equal(await page.locator('.studio-navigation a[href="/remix.html#separate"],.studio-navigation a[href="/remix.html#lyrics"]').count(),0);
  assert.equal(await page.locator('.studio-tool-link').count(),10);
  assert.equal(await page.locator('.studio-tool-link[aria-current=page]').getAttribute('href'),'/remix.html#karaoke');
  await page.locator('#songTab-lyrics').click();
  await page.waitForFunction(()=>document.querySelector('.studio-tool-link[aria-current=page]')?.getAttribute('href')==='/remix.html#karaoke');
  assert.equal(await page.locator('#songPanel-lyrics').isVisible(),true);
  await page.locator('.studio-navigation a[href="/remix.html#brief"]').click();
  await page.locator('#songPanel-brief').waitFor({state:'visible'});
  assert.equal(await page.locator('#songTab-karaoke').isVisible(),false);
  assert.equal(await page.locator('.music-task-tabs button:visible').count(),3);
  await page.locator('#songTab-brief').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('#songTab-separate').evaluate(node=>node===document.activeElement),true);
  await page.locator('#songTab-brief').click();
  await page.waitForFunction(()=>document.querySelector('.studio-navigation [aria-current=page]')?.getAttribute('href')==='/remix.html#brief');
  await page.locator('.studio-appearance-toggle').click();
  assert.equal(await page.locator('#siteAppearanceControls').evaluate(el=>el.inert),false);
  await page.keyboard.press('Escape');
  await page.evaluate(()=>document.documentElement.lang='vi');
  await page.waitForFunction(()=>document.querySelector('.studio-nav-heading').textContent==='Ảnh');
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.locator('.studio-navigation').isVisible(),false);
  await page.locator('.site-menu-toggle').click();
  assert.equal(await page.locator('.studio-navigation').isVisible(),true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.studio-navigation').isVisible(),false);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  console.log('Navigation: groups, direct song tools, active state, language, settings and mobile menu passed.');
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});


