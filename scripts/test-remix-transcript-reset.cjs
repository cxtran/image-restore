const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
(async()=>{
  let browser;try{browser=await chromium.launch({headless:true});}catch(_){browser=await chromium.launch({channel:'chrome',headless:true});}
  try{
    const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
    const origin='http://studio.test',a='11111111-1111-4111-a111-111111111111',b='22222222-2222-4222-a222-222222222222';
    const project=(id,name,lyrics)=>({id,name,lyrics,brief:'Acoustic instruments',arrangement:{model:'ace-step-1.5',mode:'cover',language:'en',change:'balanced',vocal_db:0,backing_db:0},tracks:{source:{file:id+'.audio',name:name+'.wav',seconds:30,url:'/api/source/'+id}}});
    let projects=[project(a,'Song A','Saved project A words'),project(b,'Song B','Saved project B words')];
    const transcript=words=>({id:'33333333-3333-4333-a333-333333333333',state:'done',source_matches_current:true,model:'whisper-medium',result:{lyrics:words,timing:'chunk',language:'en',segments:[{start:2,end:5,text:words}]}});
    let currentTranscript=transcript('Old extracted A words'),holdNext=false,held,heldStarted,postGate;
    const gate=()=>{let release;const promise=new Promise(resolve=>release=resolve);return {promise,release};};
    await page.route(origin+'/**',async route=>{
      const request=route.request(),url=new URL(request.url()),json=value=>route.fulfill({json:value});
      if(url.pathname==='/api/auth/me')return json({id:1,role:'user'});
      if(url.pathname==='/api/audio/remixes')return json(projects);
      if(url.pathname==='/api/audio/remixes/arrangement-models')return json({models:require('../utils/aceStepModels').models.slice(0,1)});
      if(url.pathname===`/api/audio/remixes/${a}/transcription`){
        if(request.method()==='POST'){if(postGate)await postGate.promise;currentTranscript=transcript('New extracted A words');return json({transcription:currentTranscript});}
        const snapshot=structuredClone(currentTranscript);
        if(holdNext){holdNext=false;held=gate();heldStarted();await held.promise;}
        return json({transcription:snapshot});
      }
      if(url.pathname===`/api/audio/remixes/${b}/transcription`)return json({transcription:null});
      if(url.pathname===`/api/audio/remixes/${a}/tracks/source`&&request.method()==='POST'){
        projects[0]={...projects[0],tracks:{source:{...projects[0].tracks.source,file:'44444444-4444-4444-a444-444444444444.audio',name:'Replacement.wav'}}};
        currentTranscript={...currentTranscript,source_matches_current:false};return json(projects[0]);
      }
      if(url.pathname.endsWith('/separation'))return json({separation:null});
      if(url.pathname.endsWith('/arrangement'))return json({arrangement:null});
      if(url.pathname.startsWith('/api/'))return json([]);
      const file=path.join(__dirname,'../public',url.pathname.slice(1));return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({path:file}):route.fulfill({status:404,body:''});
    });
    async function expectEmpty(){assert.equal(await page.locator('#remixExtractedText').inputValue(),'');assert.equal(await page.locator('#remixTranscriptSegments li').count(),0);assert.equal(await page.locator('#remixTranscriptionResult').isHidden(),true);assert.equal(await page.locator('#remixUseLyrics').isDisabled(),true);}
    async function waitWords(words){await page.waitForFunction(value=>document.querySelector('#remixExtractedText').value===value,words);}
    async function holdPoll(){held=null;holdNext=true;const started=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Expected an in-flight A transcript request')),3000);heldStarted=()=>{clearTimeout(timer);resolve();};});await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await started;assert.ok(held);}
    async function releasePoll(){const response=page.waitForResponse(response=>response.url()===origin+`/api/audio/remixes/${a}/transcription`);held.release();await response;await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));}
    await page.goto(origin+'/remix.html');await waitWords('Old extracted A words');
    await page.locator('[data-music-tab=lyrics]').click();assert.equal(await page.locator('#remixTranscriptSegments li').count(),1);
    await page.locator('#remixTranscriptionSource').selectOption('vocals');
    await holdPoll();await page.locator('#remixProjects').selectOption(b);await expectEmpty();
    assert.equal(await page.locator('#remixLyrics').inputValue(),'Saved project B words');assert.equal(await page.locator('#remixTranscriptionSource').inputValue(),'auto');
    await page.waitForFunction(()=>document.querySelector('#remixTranscriptionStatus').textContent.startsWith('Ready to transcribe'));
    await releasePoll();await expectEmpty();

    // Returning to the same ID must not make an earlier visit's response valid.
    await page.locator('#remixProjects').selectOption(a);await waitWords('Old extracted A words');await holdPoll();
    await page.locator('#remixProjects').selectOption(b);await expectEmpty();currentTranscript=transcript('Current visit A words');
    await page.locator('#remixProjects').selectOption(a);await waitWords('Current visit A words');await releasePoll();await waitWords('Current visit A words');

    // A status GET started before a new extraction cannot restore its old result.
    await holdPoll();postGate=gate();await page.locator('#remixExtract').click();await expectEmpty();
    assert.equal(await page.locator('#remixLyrics').inputValue(),'Saved project A words');
    await releasePoll();await expectEmpty();postGate.release();await waitWords('New extracted A words');postGate=null;

    // Replacing the song clears even the old, now stale transcript returned by API.
    await page.locator('#remixConsent').check();
    const source=page.locator('[data-slot=source]');await source.locator('input[type=file]').setInputFiles({name:'Replacement.wav',mimeType:'audio/wav',buffer:Buffer.from('fixture')});
    await source.getByRole('button',{name:'Replace track',exact:true}).click();await source.locator('.remix-upload-status').filter({hasText:'Track saved'}).waitFor();await expectEmpty();
    assert.equal(await page.locator('#remixLyrics').inputValue(),'Saved project A words');
    await page.locator('#remixNew').click();await expectEmpty();assert.equal(await page.locator('#remixLyrics').inputValue(),'');assert.equal(await page.locator('#remixUndoLyrics').isHidden(),true);
    assert.deepEqual(errors,[]);
    console.log('Passed transcript clearing, independent project loads, late responses, A/B/A visits, extraction races, source replacement and saved-lyrics preservation.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
