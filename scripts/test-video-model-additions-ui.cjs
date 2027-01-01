const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'msedge'}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],starts=[];let videos=[],guides=[],uploads=0;
  page.setDefaultTimeout(8000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url()),method=route.request().method();
   if(url.pathname==='/api/auth/me')return route.fulfill({json:{id:9,email:'test@example.invalid'}});
   if(url.pathname==='/api/images')return route.fulfill({json:[{id:7,original_path:'/ref.png',original_name:'Starting photo'},{id:8,original_path:'/ref.png',original_name:'Ending photo'}]});
   if(url.pathname==='/api/videos/models')return route.fulfill({json:require('../utils/videoWorkflow').videoModels.filter(m=>!m.retired).map(m=>({...m,max_seconds:m.single_segment?5:60}))});
   if(url.pathname==='/api/videos/control-references'){
    if(method==='GET')return route.fulfill({json:guides});
    uploads++;guides=[{id:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',name:'guide.mp4',seconds:5}];return route.fulfill({status:201,json:guides[0]});
   }
   if(url.pathname.startsWith('/api/videos/control-references/')){guides=[];return route.fulfill({json:{removed:true}});}
   if(url.pathname==='/api/videos'){
    if(method==='GET')return route.fulfill({json:videos});const body=route.request().postDataJSON();starts.push(body);
    const video={...body,id:'video-'+starts.length,state:'saved',fps:16,width:832,height:480,path:'/out.mp4',download:'/download.mp4'};videos.unshift(video);return route.fulfill({status:202,json:video});
   }
   if(url.pathname==='/ref.png')return route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZXsAAAAASUVORK5CYII=','base64')});
   if(url.pathname.startsWith('/api/'))return route.fulfill({status:404,body:''});
   const file=path.join(__dirname,'../public',url.pathname.slice(1));return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({path:file}):route.fulfill({status:404,body:''});
  });
  const idle=()=>page.waitForFunction(()=>!document.querySelector('#videoRefresh').disabled);
  await page.goto('http://video.test/video.html');await idle();
  assert.equal(await page.locator('#videoModel option[value=ltx23]').count(),0);assert.equal(await page.locator('#videoModel option[value=hunyuan15-photo]').count(),0);
  await page.locator('#videoPrompt').fill('A person turns gently in a quiet garden.');await page.locator('#videoDuration').selectOption('2');
  await page.locator('#videoModel').selectOption('wan22-first-last');assert.equal(await page.locator('#videoEndControls').isVisible(),true);assert.equal(await page.locator('#videoGuideControls').isVisible(),false);
  assert.equal(await page.locator('#videoSubmit').isDisabled(),true);await page.locator('#videoPhotoLibraryToggle').click();await page.locator('#videoPhotoChoices [data-photo-id="7"]').click();await page.locator('#videoEndLibrary').selectOption('8');
  assert.match(await page.locator('#videoModelEvidence').innerText(),/Experimental/);assert.equal(await page.locator('#videoDuration option[value="8"]').isDisabled(),true);
  await page.locator('#videoPrompt').fill('A quiet garden. Duration: 8 seconds');assert.equal(await page.locator('#videoSubmit').isDisabled(),true);await page.locator('#videoPrompt').fill('A person turns gently in a quiet garden.');
  await page.locator('#videoSubmit').click();await idle();await page.waitForFunction(()=>document.querySelectorAll('.video-card').length===1);
  assert.equal(starts[0].reference_image_id,7);assert.equal(starts[0].end_image_id,8);assert.equal(starts[0].seconds,2);
  await page.locator('#videoModel').selectOption('wan22-fun-control');assert.equal(await page.locator('#videoEndControls').isVisible(),false);assert.equal(await page.locator('#videoGuideControls').isVisible(),true);assert.equal(await page.locator('#videoSubmit').isDisabled(),true);
  await page.locator('#videoGuideFile').setInputFiles({name:'guide.mp4',mimeType:'video/mp4',buffer:Buffer.from('UI upload fixture')});await page.waitForFunction(()=>document.querySelector('#videoGuideName').textContent.includes('guide.mp4'));await idle();assert.equal(uploads,1);
  await page.locator('#videoGuideMode').selectOption('prepared');await page.reload();await idle();assert.equal(await page.locator('#videoModel').inputValue(),'wan22-fun-control');assert.equal(await page.locator('#videoPhotoLibrary').inputValue(),'7');assert.equal(await page.locator('#videoGuideMode').inputValue(),'prepared');assert.match(await page.locator('#videoGuideName').innerText(),/guide.mp4/);
  await page.locator('#videoSubmit').click();await idle();await page.waitForFunction(()=>document.querySelectorAll('.video-card').length===2);
  assert.equal(starts[1].control_reference_id,guides[0].id);assert.equal(starts[1].control_mode,'prepared');assert.equal(starts[1].end_image_id,undefined);
  await page.getByRole('button',{name:'Use settings'}).last().click();assert.equal(await page.locator('#videoModel').inputValue(),'wan22-first-last');assert.equal(await page.locator('#videoEndLibrary').inputValue(),'8');
  await page.locator('#videoModel').selectOption('wan22-fun-control');await page.locator('#videoGuideLibrary').selectOption('aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa');await page.locator('#videoGuideRemove').click();await idle();assert.equal(guides.length,0);assert.equal(await page.locator('#videoSubmit').isDisabled(),true);
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.locator('#videoModelGuide summary').click();assert.match(await page.locator('#videoModelGuide').innerText(),/51 seconds/);assert.deepEqual(errors,[]);
  console.log('Passed experimental model choices, first/last frame submission, guide upload/reuse/deletion, prompt duration limits, draft restoration and mobile layout.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
