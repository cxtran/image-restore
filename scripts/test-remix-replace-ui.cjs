const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
(async()=>{
  let browser;try{browser=await chromium.launch({headless:true});}catch(_){browser=await chromium.launch({channel:'chrome',headless:true});}
  try{
    const page=await browser.newPage(),errors=[],origin=process.env.REMIX_UI_ORIGIN||'http://studio.test';
    page.on('pageerror',error=>errors.push(error.message));
    const id='11111111-1111-4111-a111-111111111111';let uploads=0,saves=0,failUpload=false,arrangement=null;
    let project={id,name:'Replace song regression',brief:'Acoustic cover',lyrics:'Saved lyrics',arrangement:{mode:'cover',voice_choice:'auto',change:'balanced',vocal_db:0,backing_db:0},tracks:{source:{file:'22222222-2222-4222-a222-222222222222.audio',name:'Old song.wav',seconds:30,url:`/api/audio/remixes/${id}/tracks/source?v=old`}}};
    await page.route(origin+'/**',async route=>{
      const request=route.request(),url=new URL(request.url()),method=request.method(),json=value=>route.fulfill({json:value});
      if(url.pathname==='/api/auth/me')return json({id:1,role:'user'});
      if(url.pathname==='/api/audio/remixes')return json([project]);
      if(url.pathname===`/api/audio/remixes/${id}`&&method==='PUT'){saves++;project={...project,...request.postDataJSON()};return json(project);}
      if(url.pathname===`/api/audio/remixes/${id}/tracks/source`&&method==='POST'){
        uploads++;assert.match(request.postDataBuffer().toString(),/filename="(?:New song|Broken)\.wav"/);
        if(failUpload)return route.fulfill({status:422,json:{message:'Could not read this audio file.'}});
        project.tracks.source={file:'33333333-3333-4333-a333-333333333333.audio',name:'New song.wav',seconds:45,url:`/api/audio/remixes/${id}/tracks/source?v=new`};return json(project);
      }
      if(url.pathname.endsWith('/arrangement'))return json({arrangement});
      if(url.pathname.endsWith('/separation'))return json({separation:null});
      if(url.pathname.endsWith('/transcription'))return json({transcription:null});
      if(url.pathname==='/api/audio/voices')return json([]);
      if(url.pathname.startsWith('/api/'))return route.fulfill({status:204,body:''});
      if(origin!=='http://studio.test')return route.continue();
      const file=path.join(__dirname,'../public',url.pathname.slice(1));return fs.existsSync(file)?route.fulfill({path:file}):route.fulfill({status:404,body:''});
    });
    async function reload(){await page.goto(origin+'/remix.html');await page.reload();await page.waitForFunction(()=>!document.querySelector('#remixSave').disabled);}
    await reload();const source=page.locator('[data-slot=source]'),input=source.locator('input[type=file]'),feedback=source.locator('.remix-upload-status');
    const originalUrl=await source.locator('audio').getAttribute('src');
    await input.setInputFiles({name:'New song.wav',mimeType:'audio/wav',buffer:Buffer.from('mock replacement upload fixture')});
    assert.match(await feedback.textContent(),/Selected: New song.wav/);await source.getByRole('button',{name:'Replace track',exact:true}).click();
    assert.equal(uploads,0);assert.match(await feedback.textContent(),/Confirm ownership/);assert.equal(await page.locator('#remixConsent').evaluate(node=>node===document.activeElement),true);
    await page.locator('#remixConsent').check();await source.getByRole('button',{name:'Replace track',exact:true}).click();await feedback.filter({hasText:'Track saved: New song.wav'}).waitFor();
    assert.equal(uploads,1);assert.equal(saves,0);assert.match(await source.textContent(),/New song.wav · 45 seconds/);assert.notEqual(await source.locator('audio').getAttribute('src'),originalUrl);
    await reload();assert.match(await source.textContent(),/New song.wav · 45 seconds/);assert.equal(await source.locator('audio').getAttribute('src'),project.tracks.source.url);
    failUpload=true;await page.locator('#remixConsent').check();await input.setInputFiles({name:'Broken.wav',mimeType:'audio/wav',buffer:Buffer.from('mock invalid upload fixture')});await source.getByRole('button',{name:'Replace track',exact:true}).click();await feedback.filter({hasText:'Could not read this audio file.'}).waitFor();assert.match(await source.textContent(),/New song.wav · 45 seconds/);assert.equal(await feedback.getAttribute('data-error'),'true');assert.equal(await input.evaluate(node=>node.files.length),1);
    arrangement={id,state:'queued',source_matches_current:true,status:'Creating cover',progress:10};await reload();await page.waitForFunction(()=>document.querySelector('[data-slot=source] .remix-upload-status').textContent.includes('job is running'));assert.equal(await source.getByRole('button',{name:'Wait for processing'}).isDisabled(),true);assert.match(await feedback.textContent(),/replacement is available when it finishes/);
    assert.deepEqual(errors,[]);console.log('Passed song replacement, inline consent/errors, new playback URL, reload persistence, failed-upload retention and processing explanation.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
