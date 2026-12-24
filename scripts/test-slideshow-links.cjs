const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
  let browser;try{browser=await chromium.launch({headless:true});}catch(_){browser=await chromium.launch({channel:'chrome',headless:true});}
  try{
    const context=await browser.newContext({hasTouch:true}),page=await context.newPage();page.setDefaultTimeout(8000);
    const errors=[];page.on('pageerror',error=>errors.push(error.message));let status=200,emptyShows=false;
    const config={name:'Mountain memories',slides:[{path:'/uploads/one.svg',name:'First'},{path:'/uploads/two.svg',name:'Second'}],speedSeconds:30,effect:'fade',layout:'single',music:[]};
    await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copiedLink=text;}}}));
    await page.context().route('**/*',async route=>{
      const url=new URL(route.request().url());if(url.origin!=='http://studio.test')return route.fulfill({status:404,body:''});
      if(url.pathname==='/api/auth/me')return route.fulfill({json:{id:9,email:'test@example.invalid',role:'user'}});
      if(url.pathname==='/api/slideshow/private')return route.fulfill({json:emptyShows?[]:[{id:7,name:config.name,updated_at:'2026-12-23T12:00:00Z',slide_count:2,cover:config.cover?.mode==='sample'?null:{path:config.cover?.path||'/uploads/one.svg'}}]});
      if(url.pathname==='/api/slideshow/private/7/cover'){config.cover=route.request().postDataJSON();return route.fulfill({json:{id:7,cover:config.cover}});}
      if(url.pathname==='/api/slideshow/private/7')return route.fulfill({status,json:status===200?{id:7,name:config.name,config}:{message:'Unavailable'}});
      if(url.pathname==='/api/slideshow/view/7'){assert.equal(route.request().headers().cookie,undefined);return route.fulfill({status,json:status===200?{config}:{message:'Unavailable'}});}
      if(url.pathname.startsWith('/api/'))return route.fulfill({json:[]});
      if(url.pathname.startsWith('/uploads/'))return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#789"/></svg>'});
      const file=path.join(__dirname,'../public',url.pathname.slice(1));return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({path:file}):route.fulfill({status:404,body:''});
    });
    await page.goto('http://studio.test/slideshow.html');
    const link=page.locator('.slideshow-direct-link');await link.waitFor();assert.equal(await link.getAttribute('href'),'/slideshow-player.html?id=7');
    await page.getByRole('button',{name:'Change cover',exact:true}).click();await page.getByRole('button',{name:'Sample cover',exact:true}).click();await page.getByRole('button',{name:'Save cover',exact:true}).click();await page.waitForFunction(()=>!document.getElementById('slideshowCoverDialog').open);assert.equal(config.cover.mode,'sample');
    assert.equal(await page.locator('.slideshow-cover img').getAttribute('src'),'/media/sample-cover.webp');
    await page.reload();await page.getByRole('button',{name:'Change cover',exact:true}).click();assert.equal(await page.locator('.album-cover-choice[aria-pressed=true]').textContent(),'Sample cover');
    await page.getByRole('button',{name:'Second',exact:true}).click();await page.getByRole('button',{name:'Save cover',exact:true}).click();await page.waitForFunction(()=>!document.getElementById('slideshowCoverDialog').open);assert.equal(config.cover.path,'/uploads/two.svg');
    await page.getByRole('button',{name:'Copy slideshow link'}).click();await page.waitForFunction(()=>window.copiedLink==='http://studio.test/slideshow-player.html?id=7');
    assert.equal(await link.textContent(),'Open link ↗');assert.equal(await page.locator('#slideshowSavedCount').textContent(),'1');await page.locator('.slideshow-cover img').waitFor({state:'visible'});
    await page.screenshot({path:'data/slideshow-library.png'});
    await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.setViewportSize({width:1280,height:720});
    const popupPromise=page.waitForEvent('popup');await page.locator('.slideshow-play').click();const popup=await popupPromise;await popup.waitForURL('**/slideshow-player.html?id=7');await popup.close();
    await context.addCookies([{name:'token',value:'test-session-not-sent-to-public-player',url:'http://studio.test'}]);
    await page.evaluate(()=>localStorage.clear());await page.goto('http://studio.test/slideshow-player.html?id=7');
    await page.waitForFunction(()=>document.getElementById('playerName').textContent==='Mountain memories');
    await page.locator('#slideImage').waitFor({state:'visible'});
    await page.mouse.move(80,80);
    await page.waitForFunction(()=>!document.body.classList.contains('player-controls-idle'));
    await page.mouse.move(-10,-10);
    await page.waitForFunction(()=>document.body.classList.contains('player-controls-idle'));
    assert.equal(await page.locator('.player-zoom-tools').evaluate(element=>getComputedStyle(element).pointerEvents),'none');
    await page.keyboard.press('Tab');await page.waitForFunction(()=>!document.body.classList.contains('player-controls-idle'));
    await page.mouse.move(80,80);
    const stage=await page.locator('#playerStage').boundingBox(),cx=stage.width/2,cy=stage.height/2;
    await page.mouse.click(stage.width*.75,cy);await page.waitForFunction(()=>document.getElementById('slideMeta').textContent.includes('2/2'));
    await page.mouse.click(stage.width*.25,cy);await page.waitForFunction(()=>document.getElementById('slideMeta').textContent.includes('1/2'));
    await page.locator('#playerZoomIn').click();assert.equal(await page.locator('#playerZoomValue').textContent(),'125%');assert.equal(await page.locator('#togglePlay').getAttribute('aria-label'),'Play slideshow');
    const transform=await page.locator('#playerCanvas').getAttribute('style');
    await page.mouse.move(cx,cy);await page.mouse.down();await page.mouse.move(cx-70,cy-35,{steps:5});await page.mouse.up();
    assert.notEqual(await page.locator('#playerCanvas').getAttribute('style'),transform);assert.match(await page.locator('#slideMeta').textContent(),/1\/2/);
    await page.mouse.wheel(0,-100);await page.waitForFunction(()=>parseInt(document.getElementById('playerZoomValue').value)>125);
    const cdp=await page.context().newCDPSession(page),beforePinch=parseInt(await page.locator('#playerZoomValue').textContent());
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:cx-30,y:cy,id:1},{x:cx+30,y:cy,id:2}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:cx-65,y:cy,id:1},{x:cx+65,y:cy,id:2}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    assert.ok(parseInt(await page.locator('#playerZoomValue').textContent())>beforePinch);assert.match(await page.locator('#slideMeta').textContent(),/1\/2/);
    await page.locator('#playerZoomFit').click();assert.equal(await page.locator('#playerZoomValue').textContent(),'100%');
    await page.locator('#playerStage').focus();await page.keyboard.press('+');assert.equal(await page.locator('#playerZoomValue').textContent(),'125%');await page.keyboard.press('0');assert.equal(await page.locator('#playerZoomValue').textContent(),'100%');
    await page.setViewportSize({width:390,height:844});await page.mouse.move(80,80);await page.locator('#playerEdgeNext').tap();await page.waitForFunction(()=>document.getElementById('slideMeta').textContent.includes('2/2'));
    await page.locator('#playerEdgePrevious').tap();await page.waitForFunction(()=>document.getElementById('slideMeta').textContent.includes('1/2'));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.screenshot({path:'data/slideshow-player-mobile.png'});await page.setViewportSize({width:1280,height:720});
    await page.locator('#playerStage').focus();
    await page.locator('#toolbarToggle').count().then(async count=>{if(count)await page.locator('#toolbarToggle').click();});
    await page.keyboard.press('ArrowRight');await page.waitForFunction(()=>document.getElementById('slideMeta').textContent.includes('2/2'));
    await page.reload();await page.waitForFunction(()=>document.getElementById('playerName').textContent==='Mountain memories');
    await page.evaluate(config=>localStorage.setItem('legacy-show',JSON.stringify(config)),config);await page.goto('http://studio.test/slideshow-player.html?cfg=legacy-show');await page.waitForFunction(()=>document.getElementById('playerName').textContent==='Mountain memories');
    status=404;await page.goto('http://studio.test/slideshow-player.html?id=7');await page.getByRole('alert').waitFor();assert.match(await page.getByRole('alert').textContent(),/unavailable/);
    status=503;await page.goto('http://studio.test/slideshow-player.html?id=7');await page.getByRole('alert').waitFor();assert.match(await page.getByRole('alert').textContent(),/try again/);
    status=401;await page.goto('http://studio.test/slideshow-player.html?id=7');await page.getByRole('alert').waitFor();assert.match(page.url(),/slideshow-player\.html\?id=7$/);
    emptyShows=true;await page.goto('http://studio.test/slideshow.html');await page.locator('.slideshow-empty').waitFor();await page.getByRole('button',{name:'Create your first slideshow',exact:false}).click();assert.equal(await page.locator('#createSlideshowModal').isVisible(),true);
    status=200;
    const hoverPage=await page.context().newPage();hoverPage.on('pageerror',error=>errors.push(error.message));await hoverPage.clock.install();
    await hoverPage.addInitScript(config=>{window.OFFLINE_SLIDESHOW_DATA=config;localStorage.setItem('offline_slideshow_config',JSON.stringify(config));},config);
    for(const route of ['/slideshow-player.html?id=7','/slideshow-player-offline.html']){
      await hoverPage.goto('http://studio.test'+route);await hoverPage.waitForFunction(()=>document.getElementById('playerName').textContent==='Mountain memories');
      await hoverPage.mouse.move(150,150);assert.equal(await hoverPage.locator('body').evaluate(body=>body.classList.contains('player-hover-paused')),true);
      await hoverPage.clock.fastForward(31000);assert.match(await hoverPage.locator('#slideMeta').textContent(),/1\/2/);
      await hoverPage.mouse.move(-10,-10);await hoverPage.clock.fastForward(31000);assert.match(await hoverPage.locator('#slideMeta').textContent(),/2\/2/);
      await hoverPage.locator('#playerStage').evaluate(stage=>{stage.tabIndex=0;stage.focus();});await hoverPage.keyboard.press(' ');
      await hoverPage.mouse.move(150,150);await hoverPage.mouse.move(-10,-10);await hoverPage.clock.fastForward(31000);assert.match(await hoverPage.locator('#slideMeta').textContent(),/2\/2/);
    }
    await hoverPage.close();
    assert.deepEqual(errors,[]);console.log('Passed login-free slideshow links without cookies, zoom/gestures, navigation, mobile layout, hover pause/resume, manual pause preservation, and load errors.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
