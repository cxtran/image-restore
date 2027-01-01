const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'msedge'}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],requests=[],starts=[];let empty=false;
  page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));
  const photos=[{id:7,original_name:'Pink flower',original_path:'/uploads/flower.png',current_path:'/uploads/flower.png',icon_path:'/uploads/icons/flower.webp'},{id:8,original_name:'Blue cup',original_path:'/uploads/cup.png',current_path:'/uploads/edited-cup.png',icon_path:'/uploads/thumb-edited-cup.png'},{id:9,original_name:'Missing photo',original_path:'/uploads/missing.png'}];
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.pathname==='/api/auth/me')return route.fulfill({json:{id:9,email:'test@example.invalid'}});
   if(url.pathname==='/api/images')return route.fulfill({json:empty?[]:photos});
   if(url.pathname==='/api/videos/models')return route.fulfill({json:[{id:'wan22-fast',name:'Wan Fast',mode:'both',fps:16,max_seconds:60}]});
   if(url.pathname==='/api/videos'){
    if(route.request().method()==='GET')return route.fulfill({json:[]});
    const body=route.request().postDataJSON();starts.push(body);return route.fulfill({status:202,json:{...body,id:'test-video',state:'queued',width:832,height:480,fps:16}});
   }
   if(url.pathname.startsWith('/api/'))return route.fulfill({json:[]});
   if(url.pathname.startsWith('/uploads/')){
    requests.push(url.pathname);if(url.pathname.includes('missing')||url.pathname==='/uploads/thumb-cup.png')return route.fulfill({status:404,body:''});
    return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="teal"/></svg>'});
   }
   const file=path.join(__dirname,'../public',url.pathname.slice(1));return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({path:file}):route.fulfill({status:404,body:''});
  });
  await page.goto('http://picker.test/video.html');await page.waitForFunction(()=>!document.querySelector('#videoRefresh').disabled);
  const toggle=page.locator('#videoPhotoLibraryToggle');await toggle.click();assert.equal(await toggle.getAttribute('aria-expanded'),'true');assert.equal(await page.locator('#videoPhotoSearch').evaluate(e=>e===document.activeElement),true);
  assert.equal(await page.locator('#videoPhotoChoices button').count(),3);assert.equal(await page.locator('#videoPhotoChoices button').first().textContent(),'');
  await page.waitForFunction(()=>document.querySelector('#videoPhotoChoices [data-photo-id="8"] img').getAttribute('src')==='/uploads/cup.png');assert.equal(requests.includes('/uploads/thumb-edited-cup.png'),false,'The picker must not use a thumbnail from a different edited version');
  await page.locator('#videoPhotoSearch').fill('pink');assert.equal(await page.locator('#videoPhotoChoices button').count(),1);await page.locator('#videoPhotoSearch').press('ArrowDown');await page.keyboard.press('Enter');
  assert.equal(await page.locator('#videoPhotoLibrary').inputValue(),'7');assert.equal(await page.locator('#videoPhotoPicker').isVisible(),false);assert.equal(await toggle.evaluate(e=>e===document.activeElement),true);assert.equal(await page.locator('#videoPhotoImage').isVisible(),true);
  await toggle.click();assert.equal(await page.locator('[data-photo-id="7"]').getAttribute('aria-pressed'),'true');await page.locator('#videoPhotoSearch').fill('nothing-matches');assert.match(await page.locator('#videoPhotoPickerEmpty').innerText(),/No matching/);await page.keyboard.press('Escape');assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  await page.setViewportSize({width:390,height:844});await toggle.click();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);const box=await page.locator('#videoPhotoPicker').boundingBox();assert.ok(box.x>=0&&box.x+box.width<=390);
  await page.locator('#videoPhotoChoices [data-photo-id="8"]').click();assert.equal(await page.locator('#videoPhotoLibrary').inputValue(),'8');await page.locator('#videoPrompt').fill('A cup on a quiet table.');await page.locator('#videoSubmit').click();await page.waitForFunction(()=>document.querySelector('#videoStatus').textContent.includes('generating'));assert.equal(starts[0].reference_image_id,8);
  empty=true;await page.reload();await page.waitForFunction(()=>!document.querySelector('#videoRefresh').disabled);await toggle.click();assert.match(await page.locator('#videoPhotoPickerEmpty').innerText(),/Library is empty/);assert.equal(await page.locator('#videoPhotoPick').isDisabled(),false);
  await page.keyboard.press('Escape');await page.locator('#videoPhotoFile').setInputFiles({name:'desktop.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZXsAAAAASUVORK5CYII=','base64')});
  assert.equal(await page.locator('#videoPhotoPreview').isVisible(),true);assert.equal(await page.locator('.video-reference-card img').count(),1);assert.equal(await page.locator('#videoPhotoLibraryLabel').innerText(),'Library');assert.equal(await page.locator('#videoPhotoLibrary').inputValue(),'');
  await page.locator('#videoPhotoFile').setInputFiles({name:'Courtyard portrait.webp',mimeType:'image/webp',buffer:fs.readFileSync(path.join(__dirname,'../public/model-samples/klein-portrait.webp'))});await page.waitForFunction(()=>document.querySelector('#videoPhotoImage').naturalWidth>10);
  await page.setViewportSize({width:1200,height:900});await page.locator('.video-reference').screenshot({path:'data/video-photo-control-desktop.png'});await page.setViewportSize({width:390,height:844});await page.locator('.video-reference').screenshot({path:'data/video-photo-control-mobile.png'});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);console.log('Passed thumbnail-only Library choices, correct-version previews/fallback, search, keyboard/focus, selection payload, empty Library and mobile layout.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
