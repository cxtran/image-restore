const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), assert = require('node:assert/strict');
(async()=>{
  let browser;try{browser=await chromium.launch({headless:true});}catch(_){browser=await chromium.launch({channel:'chrome',headless:true});}
  try {
    fs.mkdirSync('data',{recursive:true});
    const page=await browser.newPage({viewport:{width:1440,height:1050}});page.setDefaultTimeout(8000);
    const errors=[],starts=[],shares=[];let lyricsFail=false,createFail=false;
    const saved={id:'11111111-1111-4111-a111-111111111111',state:'saved',title:'Morning light',prompt:'Warm piano with a reflective mood.',kind:'instrumental',lyrics:'',seconds:30,bpm:90,language:'en',key:'C major',model:'ace-step-1.5',seed:53,created_at:'2026-12-24T12:00:00Z',status:'Ready to play'};
    saved.path=`/api/audio/${saved.id}/file`;saved.download=`/api/audio/${saved.id}/download`;
    let tracks=[saved],calls=0,voiceSamples=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('dialog',async dialog=>{errors.push('Unexpected native browser dialog: '+dialog.type());await dialog.dismiss();});
    await page.addInitScript(()=>localStorage.setItem('imageRestore.studioTheme.v1','charcoal'));
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url()),method=req.method();
      if(url.origin!=='http://studio.test')return route.fulfill({status:404,body:''});
      if(url.pathname==='/api/auth/me')return route.fulfill({json:{id:9,email:'test@example.invalid',role:'admin'}});
      if(url.pathname==='/api/audio/models')return route.fulfill({json:{models:require('../utils/audioWorkflow').definitions}});
      if(url.pathname==='/api/audio/voices'){
        if(method==='POST'){assert.match(req.postData(),/name="consent"/);voiceSamples=[{id:'33333333-3333-4333-a333-333333333333',name:'My sample',seconds:10,url:'/api/audio/voices/33333333-3333-4333-a333-333333333333/file'}];return route.fulfill({status:201,json:voiceSamples[0]});}
        return route.fulfill({json:voiceSamples});
      }
      if(url.pathname.startsWith('/api/audio/voices/')&&method==='DELETE'){voiceSamples=[];return route.fulfill({json:{message:'Removed'}});}
      if(url.pathname==='/api/audio/lyrics'){
        assert.equal(req.postDataJSON().language,'vi');assert.equal(req.postDataJSON().seconds,240);assert.equal(req.postDataJSON().fit_to_length,true);assert.equal(req.postDataJSON().bpm,88);calls++;if(lyricsFail)return route.fulfill({status:503,json:{message:'Lyrics service unavailable. Your lyrics are unchanged.'}});
        return route.fulfill({json:{lyrics:'[Verse]\nA new original lyric from the mocked text model',fit_to_length:true,target_seconds:240,bpm:88,trimmed:false}});
      }
      if(url.pathname==='/api/audio'&&method==='GET')return route.fulfill({json:tracks});
      if(url.pathname==='/api/audio'&&method==='POST'){
        const input=req.postDataJSON();starts.push(input);if(createFail)return route.fulfill({status:503,json:{message:'Connection interrupted. Check your audio collection.'}});
        const result={...saved,...input,title:input.title||'New creation',id:'22222222-2222-4222-a222-222222222222',path:null,download:null,state:'queued',phase:'queued',submitted_at:new Date(Date.now()-65000).toISOString(),checked_at:new Date().toISOString(),status:'Queued · position 1'};tracks=[result,...tracks];return route.fulfill({status:202,json:result});
      }
      if(url.pathname.endsWith('/share')){shares.push(url.pathname);return route.fulfill({json:{name:saved.title,audio_id:saved.id,url:'/api/audio/listen/'+ 'a'.repeat(64)}});}
      if(method==='DELETE'){tracks=tracks.filter(track=>!url.pathname.includes(track.id));return route.fulfill({json:{message:'Deleted'}});}
      if(url.pathname==='/api/slideshow/music')return route.fulfill({json:[{name:saved.title,audio_id:saved.id,url:saved.path}]});
      if(url.pathname.startsWith('/api/'))return route.fulfill({json:[]});
      const file=path.join(__dirname,'../public',url.pathname.slice(1));return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({path:file}):route.fulfill({status:404,body:''});
    });
    await page.goto('http://studio.test/audio.html');await page.locator('#audioConnection[data-ready=true]').waitFor();await page.locator('.audio-card audio').waitFor();
    assert.equal(await page.locator('.section-nav a[href="/audio.html"]').getAttribute('aria-current'),'page');
    assert.equal(await page.locator('.audio-card audio').getAttribute('preload'),'none');
    await page.locator('button[aria-label="Reuse these settings"]').click();
    assert.equal(await page.locator('#audioPrompt').inputValue(),saved.prompt);
    assert.equal(await page.locator('#audioLegacyBriefNotice').isVisible(),true);
    await page.locator('label:has(input[value=song])').click();
    await page.locator('#audioStyleTemplate').selectOption('pop');
    assert.equal(await page.locator('#audioPrompt').inputValue(),saved.prompt);
    await page.locator('#audioTempoMode').selectOption('auto');await page.locator('#audioKeyMode').selectOption('auto');
    await page.locator('#audioInstruments > summary').click();
    await page.locator('#audioInstrumentMode').selectOption('custom');assert.equal(await page.locator('#audioSubmit').isDisabled(),true);
    for(const value of ['nylon-guitar','piano','dan-bau'])await page.locator(`#audioInstrumentChoices input[value="${value}"]`).check();
    assert.equal(await page.locator('#audioInstrumentSummary').innerText(),'3 selected');
    assert.equal(await page.locator('#audioStyleTemplate option').count(),25);
    await page.locator('#audioPrompt').fill('A hopeful story about returning home.');
    await page.locator('#audioLyrics').fill('Keep my existing lyrics');
    await page.locator('#audioStyleTemplate').selectOption('classical');
    assert.match(await page.locator('#audioCustomStyle').inputValue(),/classical-style song/);
    assert.equal(await page.locator('#audioPrompt').inputValue(),'A hopeful story about returning home.');
    await page.locator('#audioStyleTemplate').selectOption('bolero');
    assert.equal(await page.locator('#audioBpm').inputValue(),'70');
    assert.equal(await page.locator('#audioKey').inputValue(),'C major');
    assert.equal(await page.locator('#audioLyrics').inputValue(),'Keep my existing lyrics');
    await page.locator('#audioPrompt').fill('A sad story about loss and heartbreak.');
    assert.equal(await page.locator('#audioKey').inputValue(),'A minor');
    await page.locator('#audioBpm').fill('84');await page.locator('#audioKey').selectOption('D major');
    assert.equal(await page.locator('#audioTempoMode').inputValue(),'manual');assert.equal(await page.locator('#audioKeyMode').inputValue(),'manual');
    await page.locator('#audioStyleTemplate').selectOption('french-pop');
    assert.equal(await page.locator('#audioBpm').inputValue(),'84');assert.equal(await page.locator('#audioKey').inputValue(),'D major');
    assert.equal(await page.locator('#audioPrompt').inputValue(),'A sad story about loss and heartbreak.');
    await page.locator('#audioTempoMode').selectOption('auto');await page.locator('#audioKeyMode').selectOption('auto');
    assert.equal(await page.locator('#audioBpm').inputValue(),'94');assert.equal(await page.locator('#audioKey').inputValue(),'A minor');
    await page.locator('#audioUndoTemplate').click();assert.match(await page.locator('#audioCustomStyle').inputValue(),/Vietnamese bolero/);
    assert.equal(await page.locator('#audioBpm').inputValue(),'70');
    assert.equal(await page.locator('#audioPrompt').inputValue(),'A sad story about loss and heartbreak.');
    await page.locator('#audioStyleTemplate').selectOption('custom');
    await page.locator('#audioCustomStyle').fill('Warm piano, brushed drums, relaxed 4/4 rhythm.');
    await page.locator('#audioApplyCustomStyle').click();
    await page.locator('#audioBpm').fill('88');await page.locator('#audioKey').selectOption('G major');
    await page.reload();await page.locator('#audioConnection[data-ready=true]').waitFor();
    assert.equal(await page.locator('#audioCustomStyle').inputValue(),'Warm piano, brushed drums, relaxed 4/4 rhythm.');
    assert.equal(await page.locator('#audioPrompt').inputValue(),'A sad story about loss and heartbreak.');
    assert.equal(await page.locator('#audioBpm').inputValue(),'88');assert.equal(await page.locator('#audioKey').inputValue(),'G major');assert.equal(await page.locator('#audioInstrumentMode').inputValue(),'custom');assert.equal(await page.locator('#audioInstrumentChoices input:checked').count(),3);
    assert.equal(await page.locator('#audioLyrics').inputValue(),'Keep my existing lyrics');assert.equal(starts.length,0);
    await page.locator('.studio-navigation a[href="/audio.html#collection"]').click();await page.waitForURL('**/audio.html#collection');await page.waitForFunction(()=>document.querySelector('.studio-navigation a[href="/audio.html#collection"]').getAttribute('aria-current')==='page');
    await page.locator('.studio-navigation a[href="/audio.html"]').click();await page.locator('#audioConnection[data-ready=true]').waitFor();
    await page.locator('#audioVocalRange').selectOption('low_male');await page.locator('#audioVocalTone').selectOption('husky');await page.locator('#audioVocalDelivery').selectOption('gentle');
    await page.reload();await page.locator('#audioConnection[data-ready=true]').waitFor();
    assert.equal(await page.locator('#audioVocalRange').inputValue(),'low_male');assert.equal(await page.locator('#audioVocalTone').inputValue(),'husky');assert.equal(await page.locator('#audioVocalDelivery').inputValue(),'gentle');
    await page.locator('#audioVoiceReference > summary').click();await page.locator('.audio-voice-upload > summary').click();await page.locator('#audioVoiceName').fill('My sample');
    await page.locator('#audioVoiceFile').setInputFiles({name:'sample.wav',mimeType:'audio/wav',buffer:Buffer.from('mock upload fixture')});await page.locator('#audioVoiceConsent').check();await page.locator('#audioVoiceUpload').click();
    await page.locator('#audioVoiceStatus').filter({hasText:'Sample saved and selected'}).waitFor();assert.equal(await page.locator('#audioVoicePreview').isVisible(),true);
    await page.reload();await page.locator('#audioConnection[data-ready=true]').waitFor();assert.equal(await page.locator('#audioVoiceSelect').inputValue(),'33333333-3333-4333-a333-333333333333');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.screenshot({path:'data/audio-workspace-desktop.png',fullPage:true});
    await page.locator('#audioFitLyrics').uncheck();await page.reload();await page.locator('#audioConnection[data-ready=true]').waitFor();
    assert.equal(await page.locator('#audioFitLyrics').isChecked(),false);await page.locator('#audioFitLyrics').check();
    await page.locator('#audioPrompt').fill('A gentle song about a journey home');await page.locator('#audioLyrics').fill('My existing lyrics');
    await page.locator('#audioLanguage').selectOption('vi');await page.locator('#audioSeconds').fill('240');assert.ok(await page.evaluate(()=>Boolean(document.querySelector('#audioLanguage').compareDocumentPosition(document.querySelector('#audioWriteLyrics')) & Node.DOCUMENT_POSITION_FOLLOWING)));await page.locator('#audioWriteLyrics').click();await page.waitForFunction(()=>document.querySelector('#audioLyrics').value.startsWith('[Verse]'));assert.match(await page.locator('#audioStatus').innerText(),/Lyrics sized for 240 seconds at 88 BPM/);
    await page.locator('#audioLyricsRevert').click();assert.equal(await page.locator('#audioLyrics').inputValue(),'My existing lyrics');
    lyricsFail=true;await page.locator('#audioWriteLyrics').click();await page.locator('#audioStatus').filter({hasText:'unavailable'}).waitFor();assert.equal(await page.locator('#audioLyrics').inputValue(),'My existing lyrics');assert.equal(calls,2);
    await page.locator('label:has(input[value=ambience])').click();assert.equal(await page.locator('#audioLyricsSection').isVisible(),false);assert.equal(await page.locator('#audioStyleTemplates').isVisible(),false);assert.equal(await page.locator('#audioSeconds').getAttribute('max'),'47');assert.equal(await page.locator('#audioSeconds').inputValue(),'47');
    await page.locator('#audioExamples button').first().click();assert.match(await page.locator('#audioPrompt').inputValue(),/rain/i);
    await page.locator('#audioSeconds').fill('4');createFail=true;await page.locator('#audioSubmit').click();await page.locator('#audioStatus').filter({hasText:'interrupted'}).waitFor();
    const firstKey=starts[0].request_key;assert.equal(starts[0].kind,'ambience');assert.equal(starts[0].lyrics,'');assert.equal(starts[0].seconds,4);
    assert.equal(await page.locator('#audioVocalStyle').isVisible(),false);assert.equal(starts[0].vocal_range,undefined);
    assert.equal(starts[0].voice_reference_id,undefined);
    createFail=false;await page.locator('#audioSubmit').click();await page.locator('#audioActive .audio-card').waitFor();assert.equal(starts[1].request_key,firstKey);assert.equal(await page.locator('#audioSubmit').isDisabled(),true);
    await page.waitForFunction(()=>document.querySelector('.audio-elapsed')?.textContent.includes('Elapsed 1:'));
    assert.match(await page.locator('.audio-heartbeat').innerText(),/AI server confirmed queued/);
    await page.evaluate(()=>{window.audioOriginalNow=Date.now;Date.now=()=>window.audioOriginalNow()+33000;});
    await page.waitForFunction(()=>document.querySelector('.audio-heartbeat')?.textContent.includes('Status updates are delayed'));
    await page.evaluate(()=>{Date.now=window.audioOriginalNow;});
    await page.reload();await page.locator('#audioActive .audio-card').waitFor();
    assert.match(await page.locator('.audio-elapsed').innerText(),/Elapsed 1:/);
    assert.match(await page.locator('#audioActive').innerText(),/Queued/);assert.equal(await page.locator('#audioActive audio').count(),0);
    tracks=tracks.filter(track=>track.id===saved.id);await page.locator('#audioRefresh').click();await page.waitForFunction(()=>!document.querySelector('#audioSubmit').disabled);assert.equal(await page.locator('.audio-elapsed').count(),0);
    await page.evaluate(()=>window.originalAudio=document.querySelector('.audio-card audio'));await page.locator('#audioRefresh').click();await page.waitForFunction(()=>!document.querySelector('#audioRefresh').disabled);assert.equal(await page.evaluate(()=>window.originalAudio===document.querySelector('.audio-card audio')),true);
    await page.locator('#audioSearch').fill('missing track');assert.equal(await page.locator('#audioResults .audio-card').count(),0);await page.locator('#audioSearch').fill('');
    await page.locator('button[aria-label="Use in a slideshow"]').click();await page.waitForURL('**/slideshow.html?audio=*');await page.locator('#createSlideshowModal:not([hidden])').waitFor();await page.locator('.music-tile.selected').waitFor();assert.ok(shares.length>=2);assert.match(await page.locator('.music-tile.selected').innerText(),/Morning light/);
    await page.goto('http://studio.test/audio.html');await page.locator('.audio-card audio').waitFor();
    await page.setViewportSize({width:390,height:844});await page.locator('#audioInstruments').evaluate(node=>node.open=true);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:'data/audio-workspace-mobile.png',fullPage:true});
    await page.setViewportSize({width:320,height:740});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.locator('button[aria-label="Delete track"]').click();await page.locator('#audioDeleteConfirm').click();await page.locator('#audioEmpty:not([hidden])').waitFor();
    await page.locator('label:has(input[value=song])').click();await page.locator('#audioVoiceReference > summary').click();await page.locator('#audioVoiceSelect').selectOption('33333333-3333-4333-a333-333333333333');
    await page.locator('#audioVoiceRemove').click();await page.locator('#audioVoiceDeleteConfirm').click();await page.waitForFunction(()=>!document.querySelector('#audioVoiceDelete').open);assert.equal(voiceSamples.length,0);
    await page.locator('#audioPrompt').fill('Gentle original acoustic song');
    await page.locator('#audioLanguage').selectOption('vi');await page.locator('#audioBpm').fill('90');
    await page.locator('#audioLyrics').fill(Array(80).fill('Một ngày mới trong tim ánh nắng dịu dàng bên thềm nhà').join('\n'));
    await page.locator('#audioDurationMode').selectOption('auto');
    assert.equal(await page.locator('#audioFitLyrics').isDisabled(),true);
    assert.equal(await page.locator('#audioSubmit').isDisabled(),true);assert.match(await page.locator('#audioAutoDuration').innerText(),/exceeds/);
    await page.locator('#audioLyrics').fill('Nắng lên bên thềm nhà\nMột ngày mới trong tim');
    assert.equal(await page.locator('#audioSeconds').isDisabled(),true);assert.equal(await page.locator('#audioManualDuration').isVisible(),false);
    await page.reload();await page.waitForFunction(()=>!document.querySelector('#audioSubmit').disabled);
    assert.equal(await page.locator('#audioDurationMode').inputValue(),'auto');
    const expected=await page.evaluate(()=>window.PhotokiaAudioDuration.estimate(document.querySelector('#audioLyrics').value,90,'vi'));
    const beforeAuto=starts.length;await page.locator('#audioSubmit').click();await page.locator('#audioActive .audio-card').waitFor();
    assert.equal(starts.length,beforeAuto+1);assert.equal(starts.at(-1).duration_mode,'auto');assert.equal(starts.at(-1).seconds,expected);assert.equal(starts.at(-1).content,'Gentle original acoustic song');assert.ok(starts.at(-1).style_prompt);assert.match(starts.at(-1).prompt,/Musical style:/);assert.match(starts.at(-1).prompt,/Song content:/);assert.equal(starts.at(-1).instrument_mode,'custom');assert.deepEqual(starts.at(-1).instruments,['nylon-guitar','piano','dan-bau']);assert.match(starts.at(-1).prompt,/Main instrument selection:/);
    assert.deepEqual(errors,[]);console.log('Passed audio modes, lyrics/revert/failure retention, idempotent retry, queue, stable audio controls, filtering, slideshow sharing/selection, delete, and 320px/390px/desktop layouts.');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
