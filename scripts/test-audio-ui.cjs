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
        calls++;if(lyricsFail)return route.fulfill({status:503,json:{message:'Lyrics service unavailable. Your lyrics are unchanged.'}});
        return route.fulfill({json:{lyrics:'[Verse]\nA new original lyric from the mocked text model'}});
      }
      if(url.pathname==='/api/audio'&&method==='GET')return route.fulfill({json:tracks});
      if(url.pathname==='/api/audio'&&method==='POST'){
        const input=req.postDataJSON();starts.push(input);if(createFail)return route.fulfill({status:503,json:{message:'Connection interrupted. Check your audio collection.'}});
        const result={...saved,...input,title:input.title||'New creation',id:'22222222-2222-4222-a222-222222222222',path:null,download:null,state:'queued',status:'Queued · position 1'};tracks=[result,...tracks];return route.fulfill({status:202,json:result});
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
    assert.equal(await page.locator('#audioStyleTemplate option').count(),11);await page.locator('#audioLyrics').fill('Keep my existing lyrics');await page.locator('#audioStyleTemplate').selectOption('classical');assert.equal(await page.locator('#audioPrompt').inputValue(),'');await page.locator('#audioUseTemplate').click();assert.match(await page.locator('#audioPrompt').inputValue(),/classical-style song/);assert.ok(!(await page.locator('#audioPrompt').inputValue()).includes('original song'));assert.equal(await page.locator('#audioLyrics').inputValue(),'Keep my existing lyrics');assert.equal(starts.length,0);await page.locator('#audioUndoTemplate').click();assert.equal(await page.locator('#audioPrompt').inputValue(),'');
    await page.locator('#audioPrompt').fill('My custom song idea');await page.locator('#audioStyleTemplate').selectOption('pop');await page.locator('#audioUseTemplate').click();await page.locator('#audioTemplateCancel').click();assert.equal(await page.locator('#audioPrompt').inputValue(),'My custom song idea');await page.locator('#audioUseTemplate').click();await page.locator('#audioTemplateAccept').click();await page.waitForFunction(()=>document.querySelector('#audioPrompt').value.includes('polished pop song'));await page.locator('#audioUndoTemplate').click();assert.equal(await page.locator('#audioPrompt').inputValue(),'My custom song idea');assert.equal(await page.locator('#audioLyrics').inputValue(),'Keep my existing lyrics');
    await page.locator('.music-collection-link').click();await page.waitForURL('**/audio.html#collection');await page.waitForFunction(()=>document.querySelector('.music-collection-link').getAttribute('aria-current')==='location');
    await page.locator('.music-navigation a[href="/audio.html"]').click();await page.locator('#audioConnection[data-ready=true]').waitFor();
    await page.locator('#audioVocalRange').selectOption('low_male');await page.locator('#audioVocalTone').selectOption('husky');await page.locator('#audioVocalDelivery').selectOption('gentle');
    await page.reload();await page.locator('#audioConnection[data-ready=true]').waitFor();
    assert.equal(await page.locator('#audioVocalRange').inputValue(),'low_male');assert.equal(await page.locator('#audioVocalTone').inputValue(),'husky');assert.equal(await page.locator('#audioVocalDelivery').inputValue(),'gentle');
    await page.locator('#audioVoiceReference > summary').click();await page.locator('.audio-voice-upload > summary').click();await page.locator('#audioVoiceName').fill('My sample');
    await page.locator('#audioVoiceFile').setInputFiles({name:'sample.wav',mimeType:'audio/wav',buffer:Buffer.from('mock upload fixture')});await page.locator('#audioVoiceConsent').check();await page.locator('#audioVoiceUpload').click();
    await page.locator('#audioVoiceStatus').filter({hasText:'Sample saved and selected'}).waitFor();assert.equal(await page.locator('#audioVoicePreview').isVisible(),true);
    await page.reload();await page.locator('#audioConnection[data-ready=true]').waitFor();assert.equal(await page.locator('#audioVoiceSelect').inputValue(),'33333333-3333-4333-a333-333333333333');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.screenshot({path:'data/audio-workspace-desktop.png',fullPage:true});
    await page.locator('#audioPrompt').fill('A gentle song about a journey home');await page.locator('#audioLyrics').fill('My existing lyrics');
    await page.locator('#audioWriteLyrics').click();await page.waitForFunction(()=>document.querySelector('#audioLyrics').value.startsWith('[Verse]'));
    await page.locator('#audioLyricsRevert').click();assert.equal(await page.locator('#audioLyrics').inputValue(),'My existing lyrics');
    lyricsFail=true;await page.locator('#audioWriteLyrics').click();await page.locator('#audioStatus').filter({hasText:'unavailable'}).waitFor();assert.equal(await page.locator('#audioLyrics').inputValue(),'My existing lyrics');assert.equal(calls,2);
    await page.locator('label:has(input[value=ambience])').click();assert.equal(await page.locator('#audioLyricsSection').isVisible(),false);assert.equal(await page.locator('#audioStyleTemplates').isVisible(),false);assert.equal(await page.locator('#audioSeconds').getAttribute('max'),'47');assert.equal(await page.locator('#audioSeconds').inputValue(),'47');
    await page.locator('#audioExamples button').first().click();assert.match(await page.locator('#audioPrompt').inputValue(),/rain/i);
    await page.locator('#audioSeconds').fill('4');createFail=true;await page.locator('#audioSubmit').click();await page.locator('#audioStatus').filter({hasText:'interrupted'}).waitFor();
    const firstKey=starts[0].request_key;assert.equal(starts[0].kind,'ambience');assert.equal(starts[0].lyrics,'');assert.equal(starts[0].seconds,4);
    assert.equal(await page.locator('#audioVocalStyle').isVisible(),false);assert.equal(starts[0].vocal_range,undefined);
    assert.equal(starts[0].voice_reference_id,undefined);
    createFail=false;await page.locator('#audioSubmit').click();await page.locator('#audioActive .audio-card').waitFor();assert.equal(starts[1].request_key,firstKey);assert.equal(await page.locator('#audioSubmit').isDisabled(),true);
    assert.match(await page.locator('#audioActive').innerText(),/Queued/);assert.equal(await page.locator('#audioActive audio').count(),0);
    tracks=tracks.filter(track=>track.id===saved.id);await page.locator('#audioRefresh').click();await page.waitForFunction(()=>!document.querySelector('#audioSubmit').disabled);
    await page.evaluate(()=>window.originalAudio=document.querySelector('.audio-card audio'));await page.locator('#audioRefresh').click();await page.waitForFunction(()=>!document.querySelector('#audioRefresh').disabled);assert.equal(await page.evaluate(()=>window.originalAudio===document.querySelector('.audio-card audio')),true);
    await page.locator('#audioSearch').fill('missing track');assert.equal(await page.locator('#audioResults .audio-card').count(),0);await page.locator('#audioSearch').fill('');
    await page.locator('button[aria-label="Use in a slideshow"]').click();await page.waitForURL('**/slideshow.html?audio=*');await page.locator('#createSlideshowModal:not([hidden])').waitFor();await page.locator('.music-tile.selected').waitFor();assert.ok(shares.length>=2);assert.match(await page.locator('.music-tile.selected').innerText(),/Morning light/);
    await page.goto('http://studio.test/audio.html');await page.locator('.audio-card audio').waitFor();
    await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:'data/audio-workspace-mobile.png',fullPage:true});
    await page.setViewportSize({width:320,height:740});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.locator('button[aria-label="Delete track"]').click();await page.locator('#audioDeleteConfirm').click();await page.locator('#audioEmpty:not([hidden])').waitFor();
    await page.locator('label:has(input[value=song])').click();await page.locator('#audioVoiceReference > summary').click();await page.locator('#audioVoiceSelect').selectOption('33333333-3333-4333-a333-333333333333');
    await page.locator('#audioVoiceRemove').click();await page.locator('#audioVoiceDeleteConfirm').click();await page.waitForFunction(()=>!document.querySelector('#audioVoiceDelete').open);assert.equal(voiceSamples.length,0);
    assert.deepEqual(errors,[]);console.log('Passed audio modes, lyrics/revert/failure retention, idempotent retry, queue, stable audio controls, filtering, slideshow sharing/selection, delete, and 320px/390px/desktop layouts.');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
