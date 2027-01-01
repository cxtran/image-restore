const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
  let browser;try{browser=await chromium.launch({headless:true});}catch(_){browser=await chromium.launch({channel:'chrome',headless:true});}
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(8000);
    const errors=[],writes=[];page.on('pageerror',error=>errors.push(error.message));
    const photo={id:1,original_name:'Mountain morning',caption:'A quiet mountain lake in the morning',original_path:'/uploads/lake.svg',current_path:'/uploads/lake.svg',versions:[{version_num:1,file_path:'/uploads/lake.svg',kind:'generated',prompt:'A quiet mountain lake in the morning'}]};
    await page.addInitScript(()=>localStorage.setItem('imageRestore.studioTheme.v1','charcoal'));
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!=='http://studio.test')return route.fulfill({status:404,body:''});
      if(url.pathname.startsWith('/api/')&&route.request().method()!=='GET')writes.push(url.pathname);
      if(url.pathname==='/api/auth/me')return route.fulfill({json:{id:9,email:'test@example.invalid',role:'admin'}});
      if(url.pathname==='/api/generations/models')return route.fulfill({json:require('../public/generation-models')});
      if(url.pathname==='/api/videos/models')return route.fulfill({json:require('../utils/videoWorkflow').videoModels});
      if(url.pathname==='/api/images')return route.fulfill({json:[photo]});
      if(url.pathname.includes('/restore/'))return route.fulfill({json:{available:false,session:null}});
      if(url.pathname.startsWith('/api/'))return route.fulfill({json:[]});
      if(url.pathname.startsWith('/uploads/'))return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="720"><rect width="960" height="720" fill="#9fb4bb"/><path d="M0 450L310 90 600 450 800 150 960 400V720H0" fill="#3d5d66"/><path d="M0 510Q400 440 960 520V720H0" fill="#718e94"/></svg>'});
      if(url.pathname==='/photo-tools.html')return route.fulfill({contentType:'text/html',body:fs.readFileSync(path.join(__dirname,'../public/your-images.html'),'utf8').replace('class="page-your"','class="page-your page-photo-tools"')});
      const file=path.join(__dirname,'../public',url.pathname.slice(1));
      return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({path:file}):route.fulfill({status:404,body:''});
    });
    const expected=['/generate.html','/photo-tools.html','/audio.html','/remix.html#brief','/remix.html#karaoke','/video.html','/music-video.html','/slideshow.html','/library.html','/audio.html#collection','/shared-images.html','/admin.html'];
    for(const name of ['library','generate','photo-tools','video','slideshow','audio','shared-images','admin','login']){
      await page.goto(`http://studio.test/${name}.html`);
      await page.locator('.workspace-search').waitFor();
      await page.locator('link[href^="/workspace.css"]').evaluate(link=>link.sheet?true:new Promise(resolve=>link.addEventListener('load',resolve,{once:true})));
      assert.deepEqual(await page.locator('.section-nav > a').evaluateAll(links=>links.map(link=>link.getAttribute('href')).filter(href=>!['/login.html'].includes(href)).slice(1)),expected,name+' navigation order');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,name+' desktop overflow');
      await page.keyboard.press('Control+k');assert.equal(await page.locator('.workspace-command').evaluate(dialog=>dialog.open),true);
      await page.locator('.workspace-command input').fill('zzzz-no-such-tool');assert.equal(await page.locator('.workspace-command-results button').count(),0);
      await page.locator('.workspace-command input').fill('Library');assert.ok(await page.locator('.workspace-command-results button').count()>0);
      await page.keyboard.press('ArrowDown');assert.equal(await page.locator('.workspace-command-results button').first().evaluate(button=>button===document.activeElement),true);
      await page.keyboard.press('Escape');assert.equal(await page.locator('.workspace-command').evaluate(dialog=>dialog.open),false);
      if(['library','generate','photo-tools'].includes(name))await page.screenshot({path:`data/redesign-${name}.png`,fullPage:true});
      await page.setViewportSize({width:390,height:844});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,name+' mobile overflow');
      await page.locator('.site-menu-toggle').click();assert.equal(await page.locator('.section-nav').isVisible(),true);
      await page.locator('.workspace-search').click();assert.equal(await page.locator('.workspace-command').evaluate(dialog=>dialog.open),true);
      await page.keyboard.press('Escape');await page.keyboard.press('Escape');
      await page.setViewportSize({width:1440,height:1000});
    }
    await page.goto('http://studio.test/library.html');await page.locator('.workspace-search').click();await page.locator('.workspace-command input').fill('Batch restore');await page.locator('.workspace-command-results button').click();
    await page.waitForURL('**/photo-tools.html?tool=batch');await page.locator('.studio-tools-modal[open],.st-dialog[open],dialog[open]').first().waitFor({state:'visible'});
    await page.goto('http://studio.test/library.html');
    await page.locator('.photo-library-card').waitFor();
    await page.evaluate(()=>document.documentElement.lang='vi');await page.locator('.workspace-search').click();assert.equal(await page.locator('.workspace-command input').getAttribute('placeholder'),'Tìm trang và công cụ…');await page.keyboard.press('Escape');
    await page.evaluate(()=>{document.documentElement.dataset.studioTheme='light';document.documentElement.lang='en';});await page.screenshot({path:'data/redesign-library-light.png',fullPage:true});
    await page.evaluate(()=>{const spacer=document.createElement('div');spacer.style.height='2000px';document.querySelector('.app-shell').append(spacer);window.scrollTo(0,1000);});
    await page.locator('.workspace-back-top').waitFor({state:'visible'});await page.locator('.workspace-back-top').click();await page.waitForFunction(()=>window.scrollY<10);
    assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
    console.log('Passed nine-page desktop/mobile layout, fixed navigation order, command search/keyboard/focus, direct batch tool, bilingual labels, light theme, and back-to-top without write requests.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
