const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
(async()=>{
  let browser;try{browser=await chromium.launch({headless:true});}catch(_){browser=await chromium.launch({channel:'chrome',headless:true});}
  try{
    const page=await browser.newPage({viewport:{width:1100,height:900}}),errors=[],origin=process.env.COVER_UI_ORIGIN||'http://studio.test';
    page.on('pageerror',error=>errors.push(error.message));
    const projectId='11111111-1111-4111-a111-111111111111',sampleId='22222222-2222-4222-a222-222222222222',uploadedId='33333333-3333-4333-a333-333333333333';
    let project={id:projectId,name:'Cover voice test',brief:'An acoustic version',lyrics:'User supplied words',arrangement:{mode:'cover',voice_choice:'auto',change:'balanced',vocal_db:0,backing_db:0},tracks:{source:{name:'My song.wav',seconds:30,url:'/api/source'}}};
    let blockActive=false,activeRunning=null,blockOwner=projectId;
    let samples=[{id:sampleId,name:'My saved singing',seconds:12,url:`/api/audio/voices/${sampleId}/file`}],uploads=0,started=null;
    await page.route(origin+'/**',async route=>{
      const request=route.request(),url=new URL(request.url()),method=request.method(),json=value=>route.fulfill({json:value});
      if(url.pathname==='/api/auth/me')return json({id:1,role:'user'});
      if(url.pathname==='/api/audio/voices'){
        if(method==='POST'){uploads++;assert.match(request.postDataBuffer().toString(),/name="consent"/);const sample={id:uploadedId,name:'My new voice',seconds:15,url:`/api/audio/voices/${uploadedId}/file`};samples=[sample,...samples];return json(sample);}
        return json(samples);
      }
      if(url.pathname==='/api/audio/remixes')return json([project,{...project,id:'abababab-abab-4bab-abab-abababababab',name:'Other song'}]);
      if(url.pathname===`/api/audio/remixes/${projectId}`&&method==='PUT'){project={...project,...request.postDataJSON()};return json(project);}
      if(url.pathname.endsWith('/arrangement-models'))return json({models:[{id:'ace-step-1.5',description:'Source-guided vocal and arrangement processing.'}]});
      if(url.pathname.endsWith('/arrangement')){
        if(method==='POST'){started=request.postDataJSON();if(blockActive){activeRunning={id:sampleId,request_key:sampleId,state:'queued',phase:'running',checked_at:new Date().toISOString(),submitted_at:new Date().toISOString(),source_matches_current:true,settings:{mode:'voice-only'},progress:25,progress_scope:'generation',progress_label:'Generating audio',status:'Creating your existing voice-only version'};return route.fulfill({status:409,json:{message:'Your voice-only version is still processing.',active_arrangement:activeRunning,active_project:{id:blockOwner,name:blockOwner===projectId?project.name:'Other song',workspace:'covers'}}});}return json({arrangement:{id:uploadedId,state:'done',source_matches_current:true,settings:{...started,brief:project.brief},result:{song:{url:'/api/song'},backing:{url:'/api/backing'}}}});}
        return json({arrangement:activeRunning&&url.pathname.includes(blockOwner)?activeRunning:null});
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
    assert.match(await page.locator('#remixModeSummary').innerText(),/Keep: the original vocal recording/);
    await page.locator('#remixArrangementMode').selectOption('voice-only');
    assert.equal(await page.locator('#remixArrange').isDisabled(),true,'Voice only needs an instrumental');
    assert.equal(await page.locator('#remixArrangeSeparate').isVisible(),true);
    assert.match(await page.locator('#remixModeSummary').innerText(),/Keep: the current instrumental/);
    project.tracks.backing={name:'Current instrumental.wav',seconds:30,url:'/api/original-instrumental'};
    await open();await page.locator('#remixBrief').fill('');
    await page.locator('#remixArrangementMode').selectOption('voice-only');
    await page.locator('#remixVoiceChoice').selectOption('auto');assert.equal(await page.locator('#remixArrange').isDisabled(),true);
    await page.locator('#remixVoiceChoice').selectOption('reference:'+uploadedId);
    assert.equal(await page.locator('#remixArrange').isEnabled(),true);
    assert.equal(await page.locator('#remixArrangementDirection').isVisible(),false);
    assert.equal(await page.locator('#remixArrangementStrength').isVisible(),false);
    assert.equal(await page.locator('#remixInstruments').isVisible(),false);
    assert.equal(await page.locator('#remixCoverVoice').isVisible(),true);
    await page.locator('#remixArrange').click();await page.locator('#remixArrangementResults').waitFor({state:'visible'});
    assert.equal(started.mode,'voice-only');assert.equal(project.arrangement.mode,'voice-only');
    assert.match(await page.locator('#remixArrangementResultScope').innerText(),/Voice only/);
    await open();assert.equal(await page.locator('#remixArrangementMode').inputValue(),'voice-only');
    blockActive=true;await page.locator('#remixArrange').click();
    await page.waitForFunction(()=>document.querySelector('#remixStatus').textContent.includes('Reconnected to your existing version'));
    assert.equal(await page.locator('#remixArrange').isDisabled(),true);
    assert.equal(await page.locator('#remixArrangementRefreshStatus').isVisible(),true);
    assert.match(await page.locator('#remixArrangementStatus').innerText(),/existing voice-only version/);
    activeRunning.phase='saving';activeRunning.progress=44;activeRunning.progress_scope='transfer';activeRunning.progress_label='Downloading lossless song';activeRunning.transfer={file_index:3,file_count:4,loaded_bytes:14080000,total_bytes:32000000};activeRunning.status='Downloading lossless song · file 3/4 · 14.1 / 32.0 MB (44% of this file)';
    await page.locator('#remixArrangementRefreshStatus').click();
    await page.waitForFunction(()=>document.querySelector('#remixArrangementStatus').textContent.includes('Downloading lossless song'));
    assert.match(await page.locator('#remixArrangementHeartbeat').innerText(),/saving completed audio/);
    assert.equal(await page.locator('#remixArrangementProgress').getAttribute('value'),'44');
    assert.match(await page.locator('#remixArrangementProgressNote').innerText(),/Percentage of bytes/);
    await page.waitForFunction(()=>document.querySelector('[data-task="song-arrange"] .studio-activity-title')?.textContent.includes('44% · this file'));
    fs.mkdirSync('data/ui-audit',{recursive:true});await page.locator('[data-task="song-arrange"]').screenshot({path:'data/ui-audit/cover-measured-progress.png'});
    activeRunning.progress=null;activeRunning.progress_scope='validation';activeRunning.progress_label='Checking lossless song';activeRunning.status='Checking lossless song · file 3/4';
    await page.locator('#remixArrangementRefreshStatus').click();
    await page.waitForFunction(()=>document.querySelector('#remixArrangementStatus').textContent.includes('Checking lossless song'));
    assert.equal(await page.locator('#remixArrangementProgress').getAttribute('value'),null);
    assert.match(await page.locator('#remixArrangementProgressNote').innerText(),/does not report a measurable percentage/);


    blockActive=false;activeRunning=null;await page.locator('#remixArrangementRefreshStatus').click();
    await page.waitForFunction(()=>!document.querySelector('#remixArrange').disabled);
    blockActive=true;blockOwner='abababab-abab-4bab-abab-abababababab';await page.locator('#remixArrange').click();
    await page.locator('#remixArrangementOpenActive').waitFor({state:'visible'});
    assert.match(await page.locator('#remixArrangementOpenActive').innerText(),/Other song/);
    await page.locator('#remixArrangementOpenActive').click();
    await page.waitForFunction(()=>document.querySelector('#remixName').value==='Other song');
    await page.waitForFunction(()=>document.querySelector('#remixArrangementStatus').textContent.includes('existing voice-only version'));
    blockActive=false;activeRunning=null;blockOwner=projectId;
    await open();



    await page.locator('#remixArrangementMode').selectOption('cover');assert.equal(await page.locator('#remixVoiceChoice').inputValue(),'reference:'+uploadedId);
    samples=[];await open();assert.equal(await page.locator('#remixArrange').isDisabled(),true);assert.match(await page.locator('#remixVoiceHelp').textContent(),/unavailable/);
    await page.locator('#remixVoiceChoice').selectOption('ai:clear-tenor');assert.equal(await page.locator('#remixArrange').isEnabled(),true);assert.equal(await page.locator('#remixVoicePreview').isVisible(),false);
    await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.screenshot({path:'data/cover-voices-mobile.png',fullPage:true});assert.deepEqual(errors,[]);
    console.log('Passed Cover AI choices, reference preview/upload/consent, persistence, generation, missing references and mobile layout.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
