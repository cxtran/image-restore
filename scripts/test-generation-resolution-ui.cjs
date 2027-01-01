const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'msedge'}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1100,height:950}}),errors=[],originalRequests=[];let failOriginal=true;
  page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
  const rows=Array.from({length:12},(_,i)=>({id:'image-'+i,state:'saved',image_id:i+1,model:'klein',prompt:'Resolution fixture '+i,width:1280,height:720,aspect_ratio:'16:9',path:'/uploads/original-'+i+'.png',thumbnail_path:'/uploads/thumb-original-'+i+'.png',created_at:'2027-01-01T00:00:00Z'}));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.pathname==='/api/auth/me')return route.fulfill({json:{id:9,email:'test@example.invalid'}});
   if(url.pathname==='/api/generations/models')return route.fulfill({json:require('../public/generation-models').filter(m=>!m.retired)});
   if(url.pathname==='/api/generations')return route.fulfill({json:rows});
   if(url.pathname.startsWith('/api/'))return route.fulfill({json:[]});
   if(url.pathname.startsWith('/uploads/')){
    const thumb=url.pathname.includes('thumb-');if(!thumb)originalRequests.push(url.pathname);
    if(!thumb&&url.pathname==='/uploads/original-1.png'&&failOriginal)return route.fulfill({status:503,body:''});
    const width=thumb?400:1280,height=thumb?225:720;
    return route.fulfill({contentType:'image/svg+xml',body:`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="navy"/><path d="M0 0L${width} ${height}" stroke="white" stroke-width="1"/></svg>`});
   }
   const file=path.join(__dirname,'../public',url.pathname.slice(1));return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({path:file}):route.fulfill({status:404,body:''});
  });
  await page.goto('http://resolution.test/generate.html');await page.waitForFunction(()=>!document.querySelector('#generationHistoryRefresh').disabled);
  const first=page.locator('[data-id="image-0"] .generation-result-preview img');await first.scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector('[data-id="image-0"] .generation-result-preview img').naturalWidth===400);
  assert.equal(originalRequests.length,0,'Visible history must use thumbnails');
  const last=page.locator('[data-id="image-11"] .generation-result-preview img');await last.scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector('[data-id="image-11"] .generation-result-preview img').naturalWidth===400);
  assert.equal(originalRequests.length,0,'Scrolling must not fetch originals');
  await last.click();await page.waitForFunction(()=>document.querySelector('#generationViewerImage').naturalWidth===400);
  assert.equal(originalRequests.length,0,'Fit viewer must use thumbnail');
  await page.locator('#generationViewerImage').dblclick();
  await page.waitForFunction(()=>document.querySelector('#generationViewerImage').naturalWidth===1280);
  assert.deepEqual(originalRequests,['/uploads/original-11.png']);
  await page.locator('#generationViewerClose').click();
  await page.locator('#generationHistoryRefresh').click();await page.waitForFunction(()=>!document.querySelector('#generationHistoryRefresh').disabled);
  assert.equal(await first.getAttribute('data-preview'),'true');assert.deepEqual(errors,[]);
  console.log('Passed: browsing, scrolling and fit viewer use thumbnails; zoom alone downloads the selected original.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
