const {chromium}=require('playwright');
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try {
  const page=await browser.newPage({viewport:{width:1440,height:1000},hasTouch:true});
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
  assert.equal(await page.locator('.studio-appearance-toggle').count(),0);
  assert.equal((await page.locator('.site-corner-tools').boundingBox()).y,0,'Settings hover area sits flush with the top edge');
  await page.locator('.studio-settings-label').hover();
  assert.equal(await page.locator('#siteAppearanceControls').evaluate(el=>el.inert),false);
  assert.equal((await page.locator('#siteAppearanceControls').boundingBox()).y,8,'Visible settings widget has a small top gap');
  const themeBox=await page.locator('#studioTheme').boundingBox();
  await page.mouse.move(themeBox.x+themeBox.width/2,themeBox.y+themeBox.height/2,{steps:20});
  assert.equal(await page.locator('#siteAppearanceControls').isVisible(),true);
  await page.locator('#studioTheme').selectOption('graphite');
  assert.equal(await page.locator('html').getAttribute('data-studio-theme'),'graphite');
  await page.locator('#languageToggle').selectOption('vi');
  assert.equal(await page.locator('html').getAttribute('lang'),'vi');
  await page.locator('.site-corner-tools').focus();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#siteAppearanceControls').evaluate(el=>el.inert),true);
  await page.locator('.site-corner-tools').blur();
  await page.locator('.site-corner-tools').focus();
  assert.equal(await page.locator('#siteAppearanceControls').evaluate(el=>el.inert),false);
  await page.evaluate(()=>document.documentElement.lang='vi');
  await page.waitForFunction(()=>document.querySelector('.studio-nav-heading').textContent==='Ảnh');
  await page.setViewportSize({width:390,height:844});
  assert.equal((await page.locator('.site-corner-tools').boundingBox()).y,0,'Mobile settings hover area sits flush with the top edge');
  await page.locator('.site-corner-tools').blur();
  await page.mouse.move(10,300);
  await page.keyboard.press('Escape');
  const settingsArea=await page.locator('.site-corner-tools').boundingBox();
  await page.touchscreen.tap(settingsArea.x+settingsArea.width/2,settingsArea.y+5);
  assert.equal(await page.locator('#siteAppearanceControls').isVisible(),true);
  assert.equal((await page.locator('#siteAppearanceControls').boundingBox()).y,8,'Visible mobile settings widget has a small top gap');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.studio-navigation').isVisible(),false);
  await page.locator('.site-menu-toggle').click();
  assert.equal(await page.locator('.studio-navigation').isVisible(),true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.studio-navigation').isVisible(),false);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  console.log('Navigation: groups, direct song tools, active state, language, settings and mobile menu passed.');
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});


