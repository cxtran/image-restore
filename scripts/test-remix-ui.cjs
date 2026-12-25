const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
(async()=>{let browser;try{browser=await chromium.launch({headless:true});}catch(_){browser=await chromium.launch({channel:'chrome',headless:true});}
try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async dialog=>{errors.push('Unexpected native browser dialog: '+dialog.type());await dialog.dismiss();});let projects=[],uploads=0,transcription=null,transcriptionReads=0;
  const id='11111111-1111-4111-a111-111111111111';let separation=null,separationReads=0,arrangement=null,arrangementReads=0,arrangementStarts=0;
  await page.addInitScript(()=>localStorage.setItem('imageRestore.studioTheme.v1','charcoal'));
  await page.route('http://studio.test/**',async route=>{
    const req=route.request(),url=new URL(req.url()),method=req.method(),json=value=>route.fulfill({json:value});
    if(url.pathname==='/api/auth/me')return json({id:1,email:'test@example.invalid',role:'user'});
    if(url.pathname===`/api/audio/remixes/${id}/transcription`){
      if(method==='POST'){const input=req.postDataJSON();assert.equal(input.language,'vi');transcription={id:'22222222-2222-4222-a222-222222222222',state:'queued',source_matches_current:true,status:'Queued · position 1',progress:0};return json({transcription});}
      if(transcription?.state==='queued'&&transcriptionReads++>0)transcription={...transcription,state:'done',status:'Transcript ready',progress:100,result:{lyrics:'Hà Nội trong tim tôi',language:'vi',segments:[{start:1,end:4,text:'Hà Nội trong tim tôi',review:false}]}};
      return json({transcription});
    }
    if(url.pathname===`/api/audio/remixes/${id}/arrangement`){
      if(method==='POST'){const input=req.postDataJSON();assert.equal(input.change,'bold');assert.equal(input.vocal_db,0);assert.equal(input.backing_db,-6);arrangementStarts++;arrangement={id:'77777777-7777-4777-a777-777777777777',state:'queued',source_matches_current:true,status:'Creating accompaniment',progress:10,settings:{brief:projects[0].brief}};return json({arrangement});}
      if(arrangement?.state==='queued'&&arrangementReads++>0)arrangement={...arrangement,state:'done',progress:100,result:{song:{url:'/api/arranged/song'},backing:{url:'/api/arranged/backing'}}};
      return json({arrangement});
    }
    if(url.pathname===`/api/audio/remixes/${id}/separation`){
      if(method==='POST'){separation={id:'55555555-5555-4555-a555-555555555555',state:'queued',status:'Separating vocals',source_matches_current:true};return json({separation});}
      if(separation?.state==='queued'&&separationReads++>0)separation={...separation,state:'done',result:{vocals:{url:'/api/stems/vocals'},instrumental:{url:'/api/stems/instrumental'}}};
      return json({separation});
    }
    if(url.pathname.includes('/separation/')&&url.pathname.endsWith('/use')){const slot=url.pathname.includes('/vocals/')?'vocals':'backing';projects[0].tracks[slot]={name:slot+'.mp3',seconds:30,extension:'mp3',url:`/api/audio/remixes/${id}/tracks/${slot}`};return json(projects[0]);}
    if(url.pathname==='/api/audio/remixes'){
      if(method==='POST'){projects=[{id,...req.postDataJSON(),preserve_melody:true,tracks:{}}];return json(projects[0]);}return json(projects);
    }
    if(url.pathname===`/api/audio/remixes/${id}`){
      if(method==='PUT'){projects[0]={...projects[0],...req.postDataJSON()};return json(projects[0]);}
      if(method==='DELETE'){projects=[];return json({message:'Deleted'});}
    }
    if(url.pathname.startsWith(`/api/audio/remixes/${id}/tracks/`)){
      if(method==='POST'){uploads++;const slot=url.pathname.split('/').pop();projects[0].tracks[slot]={name:'Source.wav',seconds:30,url:`/api/audio/remixes/${id}/tracks/${slot}`};return json(projects[0]);}
      return route.fulfill({status:204,body:''});
    }
    if(url.pathname.startsWith('/api/'))return json([]);
    const file=path.join(__dirname,'../public',url.pathname.slice(1));return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({path:file}):route.fulfill({status:404,body:''});
  });
  await page.goto('http://studio.test/remix.html');await page.waitForFunction(()=>!document.querySelector('#remixSave').disabled);
  await page.locator('#remixName').fill('My future acoustic remix');await page.locator('[data-music-tab=brief]').click();await page.locator('#remixBrief').fill('Keep the original singing and melody. Simplify the backing.');await page.locator('[data-music-tab=lyrics]').click();await page.locator('#remixLyrics').fill('My existing edited lyrics');await page.locator('#remixSave').click();
  await page.locator('#remixStatus').filter({hasText:'Project saved'}).waitFor();assert.equal(projects.length,1);assert.deepEqual(projects[0].tracks,{});
  await page.reload();await page.waitForFunction(()=>document.querySelector('#remixName').value==='My future acoustic remix');assert.match(await page.locator('#remixBrief').inputValue(),/original singing/);assert.equal(await page.locator('#songPanel-lyrics').isVisible(),true);
  await page.getByLabel('Choose Original song',{exact:true}).setInputFiles({name:'source.wav',mimeType:'audio/wav',buffer:Buffer.from('mock upload fixture')});
  await page.locator('.remix-track').first().getByRole('button',{name:'Upload track',exact:true}).click();await page.locator('#remixStatus').filter({hasText:'Confirm ownership'}).waitFor();assert.equal(uploads,0);
  await page.locator('#remixConsent').check();await page.locator('.remix-track').first().getByRole('button',{name:'Upload track',exact:true}).click();await page.locator('#remixStatus').filter({hasText:'Track saved'}).waitFor();assert.equal(uploads,1);assert.equal(await page.locator('#remixTracks audio').getAttribute('preload'),'none');
  await page.locator('[data-music-tab=separate]').click();await page.locator('#remixSeparate').click();await page.locator('#remixSeparationResults').waitFor({state:'visible'});
  assert.equal(await page.locator('#remixVocalPlayer').getAttribute('preload'),'none');assert.equal(await page.locator('#remixInstrumentalDownload').getAttribute('href'),'/api/stems/instrumental?download=1');
  assert.equal(projects[0].tracks.vocals,undefined);await page.locator('#remixUseVocals').click();await page.waitForFunction(()=>document.querySelector('#remixTranscriptionSource').value==='vocals');assert.ok(projects[0].tracks.vocals);assert.ok(projects[0].tracks.source);
  await page.locator('[data-music-tab=separate]').click();await page.locator('#remixUseInstrumental').click();await page.locator('#remixStatus').filter({hasText:'Instrumental saved'}).waitFor();assert.ok(projects[0].tracks.backing);
  await page.locator('#remixUseInstrumental').click();await page.locator('#remixConfirmCancel').click();await page.locator('#remixConfirm').waitFor({state:'hidden'});assert.ok(projects[0].tracks.backing);await page.locator('#remixUseInstrumental').click();await page.locator('#remixConfirmAccept').click();await page.locator('#remixConfirm').waitFor({state:'hidden'});await page.waitForFunction(()=>!document.querySelector('#remixUseInstrumental').disabled);
  await page.locator('[data-music-tab=lyrics]').click();await page.locator('#remixTranscriptionLanguage').selectOption('vi');await page.locator('#remixExtract').click();
  await page.waitForFunction(()=>document.querySelector('#remixExtractedText').value==='Hà Nội trong tim tôi');
  assert.equal(await page.locator('#remixLyrics').inputValue(),'My existing edited lyrics');assert.equal(projects[0].lyrics,'My existing edited lyrics');
  await page.locator('#remixUseLyrics').click();await page.locator('#remixConfirmCancel').waitFor({state:'visible'});assert.equal(await page.locator('#remixConfirmCancel').evaluate(el=>el===document.activeElement),true);await page.keyboard.press('Escape');await page.locator('#remixConfirm').waitFor({state:'hidden'});assert.equal(await page.locator('#remixLyrics').inputValue(),'My existing edited lyrics');assert.equal(await page.locator('#remixUseLyrics').evaluate(el=>el===document.activeElement),true);
  await page.locator('#remixUseLyrics').click();await page.locator('#remixConfirmAccept').click();await page.waitForFunction(()=>document.querySelector('#remixLyrics').value==='Hà Nội trong tim tôi');assert.equal(await page.locator('#remixLyrics').inputValue(),'Hà Nội trong tim tôi');
  await page.locator('#remixUndoLyrics').click();assert.equal(await page.locator('#remixLyrics').inputValue(),'My existing edited lyrics');
  await page.locator('#remixUseLyrics').click();await page.locator('#remixConfirmAccept').click();await page.waitForFunction(()=>document.querySelector('#remixLyrics').value==='Hà Nội trong tim tôi');await page.locator('#remixSave').click();await page.locator('#remixStatus').filter({hasText:'Project saved'}).waitFor();assert.equal(projects[0].lyrics,'Hà Nội trong tim tôi');
  await page.locator('#remixName').fill('Unsaved title');await page.locator('#remixNew').click();await page.locator('#remixConfirmCancel').click();assert.equal(await page.locator('#remixName').inputValue(),'Unsaved title');await page.locator('#remixProjects').selectOption('');await page.locator('#remixConfirm').waitFor({state:'visible'});await page.keyboard.press('Escape');await page.locator('#remixConfirm').waitFor({state:'hidden'});assert.equal(await page.locator('#remixProjects').inputValue(),id);await page.locator('#remixSave').click();await page.locator('#remixStatus').filter({hasText:'Project saved'}).waitFor();
  await page.locator('[data-music-tab=brief]').click();await page.locator('#remixArrangementChange').selectOption('bold');await page.locator('#remixArrange').click();await page.waitForFunction(()=>document.querySelector('#remixArrange').textContent.includes('Creating'));assert.equal(await page.locator('#remixRemove').isDisabled(),true);assert.equal(await page.locator('#remixTracks button').isDisabled(),true);await page.locator('[data-music-tab=lyrics]').click();assert.equal(await page.locator('#remixLyrics').inputValue(),'Hà Nội trong tim tôi');await page.locator('[data-music-tab=brief]').click();await page.locator('#remixArrangementResults').waitFor({state:'visible'});assert.equal(arrangementStarts,1);assert.equal(projects[0].arrangement.change,'bold');assert.equal(await page.locator('#remixArrangementSongPlayer').getAttribute('preload'),'none');assert.equal(await page.locator('#remixArrangementBackingDownload').getAttribute('href'),'/api/arranged/backing?download=1');await page.screenshot({path:'data/arrangement-workspace.png',fullPage:true});await page.locator('[data-music-tab=lyrics]').click();
  const download=page.waitForEvent('download');await page.locator('#remixDownloadLyrics').click();assert.equal((await download).suggestedFilename(),'extracted-lyrics.txt');
  assert.equal(await page.locator('#songPanel-separate').isVisible(),false);await page.locator('[data-music-tab=lyrics]').focus();await page.keyboard.press('ArrowRight');assert.equal(await page.locator('#songPanel-brief').isVisible(),true);assert.equal(await page.locator('.remix-preserve input:not(#remixKeepLyrics)').isDisabled(),true);await page.keyboard.press('Home');assert.equal(await page.locator('#songPanel-separate').isVisible(),true);await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:'data/remix-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:'data/remix-mobile.png',fullPage:true});
  await page.locator('#remixRemove').click();await page.locator('#remixDeleteConfirm').click();await page.waitForFunction(()=>!document.querySelector('#remixDelete').open);assert.equal(projects.length,0);await page.locator('#remixName').fill('Discard me');await page.locator('#remixNew').click();await page.locator('#remixConfirmAccept').click();await page.waitForFunction(()=>document.querySelector('#remixName').value==='');assert.deepEqual(errors,[]);
  console.log('Passed Remix draft-before-upload, server persistence, consent, source preview, scoped deletion and desktop/mobile layouts.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
