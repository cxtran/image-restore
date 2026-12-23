const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
async function main(){
  let browser;try{browser=await chromium.launch({headless:true});}catch(_){browser=await chromium.launch({channel:'chrome',headless:true});}
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000},hasTouch:true});
    const errors=[];page.on('pageerror',error=>{errors.push(error.message);console.error('Browser error:',error.message);});
    const photo={id:1,photo:'test.svg',original_name:'Test photo',original_path:'/uploads/test.svg',current_path:'/uploads/test.svg',versions:[{id:1,version_num:1,file_path:'/uploads/test.svg'}]};
    let writes=0;
    await page.route('http://studio.test/**',async route=>{
      const url=new URL(route.request().url());
      if(route.request().method()!=='GET')writes++;
      if(url.pathname==='/api/auth/me')return route.fulfill({json:{id:9,email:'test@example.invalid',role:'user'}});
      if(url.pathname==='/api/images')return route.fulfill({json:[photo]});
      if(url.pathname==='/api/images/albums')return route.fulfill({json:[]});
      if(url.pathname==='/api/images/shared')return route.fulfill({json:[]});
      if(url.pathname.startsWith('/api/'))return route.fulfill({json:{available:false,session:null,jobs:[],models:[]}});
      if(url.pathname.startsWith('/uploads/'))return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="1200" height="900" fill="#67818b"/><circle cx="800" cy="200" r="130" fill="#d9c49c"/></svg>'});
      if(url.pathname==='/photo-tools.html')return route.fulfill({contentType:'text/html',body:fs.readFileSync(path.join(__dirname,'../public/your-images.html'),'utf8').replace('<body class="page-your">','<body class="page-your page-photo-tools">')});
      const file=path.join(__dirname,'../public',url.pathname.slice(1));
      if(fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({path:file});
      return route.fulfill({status:404,body:''});
    });
    await page.goto('http://studio.test/photo-tools.html');
    assert.deepEqual(errors,[]);
    await page.waitForFunction(()=>!!window.ImageEnhancement);
    await page.evaluate(photo=>window.ImageEnhancement.open(photo),photo);
    await page.waitForFunction(()=>document.getElementById('restoreBefore').naturalWidth>0);
    await page.evaluate(()=>{const image=document.getElementById('restoreAfter');image.src='/uploads/result.svg';document.getElementById('restoreAfterPlaceholder').hidden=true;});
    await page.waitForFunction(()=>document.getElementById('restoreAfter').naturalWidth>0);
    const preview=page.locator('#restoreModal');
    await preview.locator('.rm-iconbar').getByRole('button',{name:'Zoom in',exact:true}).click();
    assert.match(await page.locator('.rm-enhanced-surface').getAttribute('style'),/scale\(1\.25\)/);
    await page.locator('#restoreFitMask').click();
    assert.match(await page.locator('.rm-enhanced-surface').getAttribute('style'),/scale\(1\)/);
    const afterFrame=page.locator('#restoreAfter').locator('xpath=ancestor::*[contains(@class,"rm-frame")][1]');
    const frame=await afterFrame.boundingBox(),x=frame.x+frame.width/2,y=frame.y+frame.height/2;
    await page.mouse.move(x,y);await page.mouse.wheel(0,-120);
    await page.waitForFunction(()=>Number(document.getElementById('restoreMaskZoom').value)>1);
    const cdp=await page.context().newCDPSession(page);
    const pinch=async(cx,cy)=>{
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:cx-20,y:cy,id:1},{x:cx+20,y:cy,id:2}]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:cx-45,y:cy,id:1},{x:cx+45,y:cy,id:2}]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    };
    const beforePinch=Number(await page.locator('#restoreMaskZoom').inputValue());await pinch(x,y);
    assert.ok(Number(await page.locator('#restoreMaskZoom').inputValue())>beforePinch);
    await page.evaluate(()=>window.ImageEnhancement.viewImage('/uploads/result.svg','after'));
    const dialog=page.locator('.rm-photo-dialog');await dialog.locator('img').waitFor({state:'visible'});
    await dialog.getByRole('button',{name:'Zoom in',exact:true}).click();
    assert.equal(await dialog.locator('output').textContent(),'125%');
    await dialog.getByRole('button',{name:'Fit preview',exact:true}).click();assert.equal(await dialog.locator('output').textContent(),'100%');
    const surface=dialog.locator('.enhancement-zoom-viewport'),rect=await surface.boundingBox(),cx=rect.x+rect.width/2,cy=rect.y+rect.height/2;
    await page.mouse.move(cx,cy);await page.mouse.wheel(0,-120);
    await page.waitForFunction(()=>document.querySelector('.rm-photo-dialog output').textContent!=='100%');
    await pinch(cx,cy);const zoomed=await dialog.locator('output').textContent();assert.ok(parseInt(zoomed)>150);
    const transform=await dialog.locator('.enhancement-zoom-surface').getAttribute('style');
    await page.mouse.move(cx,cy);await page.mouse.down();await page.mouse.move(cx-80,cy-50,{steps:5});await page.mouse.up();
    assert.notEqual(await dialog.locator('.enhancement-zoom-surface').getAttribute('style'),transform);
    await surface.focus();await page.keyboard.press('0');assert.equal(await dialog.locator('output').textContent(),'100%');
    await dialog.getByRole('button',{name:'Zoom in',exact:true}).click();
    await dialog.locator('img').evaluate(image=>{image.src='/uploads/second.svg';});
    await page.waitForFunction(()=>document.querySelector('.rm-photo-dialog output').textContent==='100%');
    await page.setViewportSize({width:390,height:844});
    assert.equal(await dialog.evaluate(element=>element.scrollWidth>element.clientWidth),false);
    await dialog.locator('.rm-photo-close').click();
    await page.evaluate(()=>window.ImageEnhancement.viewImage('/uploads/test.svg','before'));
    assert.equal(await dialog.locator('output').textContent(),'100%');
    assert.equal(writes,0);assert.deepEqual(errors,[]);
    console.log('Passed enhancement preview: linked zoom buttons, wheel, pinch, full preview zoom/pan, fit/keyboard reset, source-change reset, mobile layout, no image mutations.');
  }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
