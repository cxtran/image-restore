const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'msedge'}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1100}}),errors=[],starts=[];page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));
  const original={id:crypto.randomUUID(),state:'saved',image_id:7,model:'majicmix',prompt:'An earlier portrait',negative_prompt:'',width:512,height:512,aspect_ratio:'1:1',path:'/uploads/old.png',created_at:new Date().toISOString()};let history=[original];
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url()),method=route.request().method();
   if(url.pathname==='/api/auth/me')return route.fulfill({json:{id:9,email:'test@example.invalid'}});
   if(url.pathname==='/api/generations/models')return route.fulfill({json:require('../public/generation-models').filter(m=>!m.retired)});
   if(url.pathname==='/api/generations'){
    if(method==='GET')return route.fulfill({json:history});const body=route.request().postDataJSON();starts.push(body);const row={...body,id:crypto.randomUUID(),state:'saved',image_id:10+starts.length,width:1024,height:1024,path:'/uploads/result.png',created_at:new Date().toISOString()};history.unshift(row);return route.fulfill({status:202,json:row});
   }
   if(url.pathname==='/api/images/upload')return route.fulfill({json:{imageId:42,path:'/uploads/ref.png'}});
   if(url.pathname.startsWith('/api/'))return route.fulfill({json:[]});
   if(url.pathname.startsWith('/uploads/'))return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="navy"/></svg>'});
   const file=path.join(__dirname,'../public',url.pathname.slice(1));return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({path:file}):route.fulfill({status:404,body:''});
  });
  const idle=()=>page.waitForFunction(()=>!document.querySelector('#generationHistoryRefresh').disabled);
  await page.goto('http://image.test/generate.html');await idle();
  for(const id of ['sd3-quality','sdxl','realistic-vision','majicmix','beautiful-realistic','detail-asian','japanese-realistic','dreamshaper','protogen'])assert.equal(await page.locator(`#generationModel option[value="${id}"]`).count(),0);
  assert.match(await page.locator('#generationResults').innerText(),/MajicMix/);
  await page.getByRole('button',{name:'Reuse settings'}).first().click();assert.equal(await page.locator('#generationSubmit').isDisabled(),true);assert.match(await page.locator('#generationStatus').innerText(),/unavailable/);
  await page.locator('#generationModel').selectOption('z-image');await page.locator('#generationPrompt').fill('A navy ceramic cup on a table.');await page.locator('#generationQualityGuide summary').click();
  assert.match(await page.locator('#generationModelEvidence').innerText(),/Locally rendered/);assert.match(await page.locator('#generationAuditCaption').innerText(),/1024/);
  await page.waitForFunction(()=>document.querySelector('#generationPortraitSample').naturalWidth>0);assert.match(await page.locator('#generationPortraitSample').getAttribute('src'),/z-image/);
  await page.locator('#generationSubmit').click();await idle();assert.equal(starts[0].model,'z-image');
  await page.locator('#generationReference').setInputFiles({name:'reference.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZXsAAAAASUVORK5CYII=','base64')});
  assert.equal(await page.locator('#generationSubmit').isDisabled(),true);assert.match(await page.locator('#generationModelHint').innerText(),/text-to-image/);
  await page.locator('#generationModel').selectOption('klein');assert.equal(await page.locator('#generationSubmit').isDisabled(),false);await page.locator('#generationSubmit').click();await idle();assert.equal(starts[1].reference_image_id,42);
  await page.locator('#generationReferenceRemove').click();await page.locator('#generationModel').selectOption('qwen');await page.locator('#generationPrompt').fill('A clean poster with readable lettering.');
  await page.reload();await idle();assert.equal(await page.locator('#generationModel').inputValue(),'qwen');assert.equal(await page.locator('#generationPrompt').inputValue(),'A clean poster with readable lettering.');
  await page.locator('#generationModel').selectOption('qwen-quality');await page.locator('#generationSubmit').click();await idle();assert.equal(starts[2].model,'qwen-quality');
  await page.setViewportSize({width:390,height:844});await page.locator('#generationQualityGuide summary').click();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);console.log('Passed curated image choices, saved legacy history/reuse, local sample gallery, supported reference editing, submissions, drafts and mobile layout.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
