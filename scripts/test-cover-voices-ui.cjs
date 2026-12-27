const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
(async()=>{
  let browser;try{browser=await chromium.launch({headless:true});}catch(_){browser=await chromium.launch({channel:'chrome',headless:true});}
  try{
    const page=await browser.newPage({viewport:{width:1100,height:900}}),errors=[],origin=process.env.COVER_UI_ORIGIN||'http://studio.test';
    page.on('pageerror',error=>errors.push(error.message));
    const projectId='11111111-1111-4111-a111-111111111111',sampleId='22222222-2222-4222-a222-222222222222',uploadedId='33333333-3333-4333-a333-333333333333';
    let project={id:projectId,name:'Cover voice test',brief:'An acoustic version',lyrics:'User supplied words',arrangement:{mode:'cover',voice_choice:'auto',change:'balanced',vocal_db:0,backing_db:0},tracks:{source:{name:'My song.wav',seconds:30,url:'/api/source'}}};
    let samples=[{id:sampleId,name:'My saved singing',seconds:12,url:`/api/audio/voices/${sampleId}/file`}],uploads=0,started=null;
    await page.route(origin+'/**',async route=>{
      const request=route.request(),url=new URL(request.url()),method=request.method(),json=value=>route.fulfill({json:value});
      if(url.pathname==='/api/auth/me')return json({id:1,role:'user'});
      if(url.pathname==='/api/audio/voices'){
        if(method==='POST'){uploads++;assert.match(request.postDataBuffer().toString(),/name="consent"/);const sample={id:uploadedId,name:'My new voice',seconds:15,url:`/api/audio/voices/${uploadedId}/file`};samples=[sample,...samples];return json(sample);}
        return json(samples);
      }
      if(url.pathname==='/api/audio/remixes')return json([project]);
      if(url.pathname===`/api/audio/remixes/${projectId}`&&method==='PUT'){project={...project,...request.postDataJSON()};return json(project);}
      if(url.pathname.endsWith('/arrangement')){
        if(method==='POST'){started=request.postDataJSON();return json({arrangement:{id:uploadedId,state:'done',source_matches_current:true,settings:{brief:project.brief,voice_choice:started.voice_choice},result:{song:{url:'/api/song'},backing:{url:'/api/backing'}}}});}
        return json({arrangement:null});
      }
      if(url.pathname.endsWith('/transcription'))return json({transcription:null});
      if(url.pathname.endsWith('/separation'))return json({separation:null});
      if(url.pathname.startsWith('/api/'))return route.fulfill({status:204,body:''});
      if(origin!=='http://studio.test')return route.continue();
      const file=path.join(__dirname,'../public',url.pathname.slice(1));return fs.existsSync(file)?route.fulfill({path:file}):route.fulfill({status:404,body:''});
    });
    async function open(){if(page.url()===origin+'/remix.html#brief')await page.reload();else await page.goto(origin+'/remix.html#brief');await page.waitForFunction(()=>!document.querySelector('#remixVoiceRefresh').disabled);}
    await open();assert.equal(await page.locator('#remixCoverVoice').isVisible(),true);
    assert.equal(await page.locator('#remixVoiceChoice optgroup[label="AI voice styles"] option').count(),8);
    await page.locator('#remixVoiceChoice').selectOption('ai:warm-alto');assert.match(await page.locator('#remixVoiceHelp').textContent(),/Warm female alto/);
    await page.locator('#remixSave').click();await page.waitForFunction(()=>document.querySelector('#remixStatus').textContent.includes('Project saved'));await open();
    assert.equal(await page.locator('#remixVoiceChoice').inputValue(),'ai:warm-alto');
    await page.locator('#remixVoiceChoice').selectOption('reference:'+sampleId);assert.equal(await page.locator('#remixVoicePreview').isVisible(),true);assert.equal(await page.locator('#remixVoicePreview').getAttribute('src'),samples[0].url);
    await page.locator('#remixCoverVoice summary').click();await page.locator('#remixVoiceName').fill('My new voice');
    await page.locator('#remixVoiceFile').setInputFiles({name:'voice.wav',mimeType:'audio/wav',buffer:Buffer.from('mock upload fixture')});
    await page.locator('#remixVoiceUpload').click();assert.equal(uploads,0);assert.match(await page.locator('#remixVoiceStatus').textContent(),/permission/);
    await page.locator('#remixVoiceConsent').check();await page.locator('#remixVoiceUpload').click();await page.waitForFunction(()=>document.querySelector('#remixVoiceStatus').textContent.includes('Voice saved'));
    assert.equal(uploads,1);assert.equal(await page.locator('#remixVoiceChoice').inputValue(),'reference:'+uploadedId);assert.equal(await page.locator('#remixVoiceConsent').isChecked(),false);
    await page.locator('#remixArrange').click();assert.equal(started,null);assert.match(await page.locator('#remixVoiceStatus').textContent(),/original song language/);await page.locator('#remixCoverLanguage').selectOption('vi');await page.locator('#remixArrange').click();await page.locator('#remixArrangementResults').waitFor({state:'visible'});
    assert.equal(started.voice_choice,'reference:'+uploadedId);assert.equal(started.mode,'cover');assert.equal(started.language,'vi');assert.equal(project.arrangement.voice_choice,started.voice_choice);
    await open();assert.equal(await page.locator('#remixVoiceChoice').inputValue(),'reference:'+uploadedId);assert.equal(await page.locator('#remixCoverLanguage').inputValue(),'vi');
    await page.locator('#remixArrangementMode').selectOption('accompaniment');assert.equal(await page.locator('#remixCoverVoice').isVisible(),false);
    await page.locator('#remixArrangementMode').selectOption('cover');assert.equal(await page.locator('#remixVoiceChoice').inputValue(),'reference:'+uploadedId);
    samples=[];await open();assert.equal(await page.locator('#remixArrange').isDisabled(),true);assert.match(await page.locator('#remixVoiceHelp').textContent(),/unavailable/);
    await page.locator('#remixVoiceChoice').selectOption('ai:clear-tenor');assert.equal(await page.locator('#remixArrange').isEnabled(),true);assert.equal(await page.locator('#remixVoicePreview').isVisible(),false);
    await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.screenshot({path:'data/cover-voices-mobile.png',fullPage:true});assert.deepEqual(errors,[]);
    console.log('Passed Cover AI choices, reference preview/upload/consent, persistence, generation, missing references and mobile layout.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
