const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
(async()=>{
 let browser;try{browser=await chromium.launch({headless:true});}catch(_){browser=await chromium.launch({channel:'chrome',headless:true});}
 try{
  const page=await browser.newPage({viewport:{width:1366,height:900}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
  const id='11111111-1111-4111-a111-111111111111',jobId='22222222-2222-4222-a222-222222222222';
  const project={id,name:'Automatic karaoke',lyrics:'Saved project words',brief:'Saved cover direction',arrangement:{mode:'cover',language:'en'},tracks:{source:{file:id+'.audio',name:'My song.wav',seconds:30,url:'/api/source'}}};
  let job=null,complete=false,starts=0,assistCalls=0,lastBody;
  await page.route('http://studio.test/**',async route=>{
   const request=route.request(),url=new URL(request.url()),json=value=>route.fulfill({json:value});
   if(url.pathname==='/api/auth/me')return json({id:1,role:'user'});
   if(url.pathname==='/api/audio/remixes'){
    const workspace=url.searchParams.get('workspace');assert.ok(['covers','karaoke'].includes(workspace));
    return json(workspace==='karaoke'?[{...project,workspace:'karaoke'}]:[{...project,id:'33333333-3333-4333-a333-333333333333',name:'Independent cover song',workspace:'covers',lyrics:'Cover-only words',tracks:{}}]);
   }
   if(url.pathname==='/api/audio/remixes/arrangement-models')return json({models:require('../utils/aceStepModels').models});
   if(url.pathname==='/api/videos/models')return json(require('../utils/videoWorkflow').videoModels);
      if(url.pathname==='/api/generations/models')return json(require('../public/generation-models')); 
   if(url.pathname.endsWith('/karaoke/prepare'))return json({source_ready:true,backing_ready:false,seconds:30,transcripts:[]});
   if(url.pathname.endsWith('/karaoke/prompt-assist')){assistCalls++;assert.equal(request.postDataJSON().prompt,'Rainy Hanoi in warm light');return json({suggestion:'Rainy Hanoi streets in warm cinematic light, with gentle natural movement.'});}
   if(url.pathname===`/api/audio/remixes/${id}/karaoke`){
    if(request.method()==='POST'){starts++;lastBody=request.postDataJSON();job={id:jobId,request_key:lastBody.request_key,state:'running',progress:6,source_matches_current:true,settings:{...lastBody},progress_detail:{phase:'separation',label:'Separating vocals and backing',stage_percent:20}};return json({karaoke:job});}
    if(job&&complete)job={...job,state:'done',progress:100,result:{off:{url:'/off.mp4'},on:{url:'/on.mp4'},switchable:{url:'/switchable.mp4'},lyrics:{url:'/lyrics.srt'}}};
    return json({karaoke:job,completed_export:complete?job:null,stages:{}});
   }
   if(url.pathname.endsWith('/cancel')){job={...job,state:'cancelled'};return json({karaoke:job});}
   if(url.pathname.endsWith('/arrangement'))return json({arrangement:null});if(url.pathname.endsWith('/transcription'))return json({transcription:null});if(url.pathname.endsWith('/separation'))return json({separation:null});
   if(url.pathname.startsWith('/api/'))return json([]);
   const file=path.join(__dirname,'../public',url.pathname.slice(1));return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({path:file}):route.fulfill({status:404,body:''});
  });
  await page.goto('http://studio.test/remix.html#karaoke');
  await page.locator('#karaokeCreationMode').selectOption('automatic');await page.waitForFunction(()=>!document.querySelector('#karaokeAutoCreate').disabled);
  assert.equal(await page.locator('#karaokeCreationMode').inputValue(),'automatic');assert.equal(await page.locator('.karaoke-guide').isVisible(),false);assert.equal(await page.locator('#songPanel-brief').isVisible(),false);
  assert.equal(await page.locator('#karaokeSceneStyle').inputValue(),'auto');assert.equal(await page.locator('#karaokeSceneModel').inputValue(),'auto');assert.equal(await page.locator('#karaokeVideoModel').inputValue(),'auto');
  assert.equal(await page.locator('#karaokeBoardApproved').isVisible(),false);assert.equal(await page.locator('#karaokePreviewApproved').isVisible(),false);
  await page.locator('#karaokeSceneDirection').fill('Rainy Hanoi in warm light');await page.locator('#karaokePromptAssist').click();await page.locator('#karaokePromptSuggestion').waitFor({state:'visible'});
  assert.equal(await page.locator('#karaokeSceneDirection').inputValue(),'Rainy Hanoi in warm light');await page.locator('#karaokePromptApply').click();assert.match(await page.locator('#karaokeSceneDirection').inputValue(),/gentle natural movement/);assert.equal(assistCalls,1);
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:'data/karaoke-automatic-mobile.png',fullPage:true});
  await page.setViewportSize({width:1366,height:900});await page.screenshot({path:'data/karaoke-automatic-desktop.png',fullPage:true});
  await page.locator('#karaokeAutoCreate').click();await page.waitForFunction(()=>document.querySelector('#karaokeProgressDetails').textContent.includes('Separating vocals'));
  assert.equal(starts,1);assert.equal(lastBody.creation_mode,'automatic');assert.deepEqual(lastBody.cues,[]);assert.equal(lastBody.storyboard_approved,false);assert.equal(lastBody.scene_video_model,'auto');
  assert.equal(await page.locator('#karaokeAutoCancel').isVisible(),true);assert.equal(project.lyrics,'Saved project words');assert.equal(project.brief,'Saved cover direction');
  await page.reload();await page.waitForFunction(()=>document.querySelector('#karaokeAutoCancel')&&!document.querySelector('#karaokeAutoCancel').hidden);assert.equal(await page.locator('#karaokeCreationMode').inputValue(),'automatic');assert.match(await page.locator('#karaokeSceneDirection').inputValue(),/gentle natural movement/);assert.equal(starts,1,'Reload must not submit another export');
  complete=true;await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await page.locator('#karaokeDownloadVideo').waitFor({state:'visible'});assert.match(await page.locator('#karaokeDownloadVideo').getAttribute('href'),/off.mp4\?download=1/);
  complete=false;await page.locator('#karaokeAutoCreate').click();await page.locator('#karaokeAutoCancel').waitFor({state:'visible'});assert.equal(await page.locator('#karaokeDownloadVideo').isVisible(),true);await page.locator('#karaokeAutoCancel').click();await page.waitForFunction(()=>document.querySelector('#karaokeStatus').textContent.includes('Generation cancelled'));assert.equal(starts,2);assert.equal(await page.locator('#karaokeDownloadVideo').isVisible(),true);
  await page.locator('.studio-navigation a[href="/remix.html#brief"]').click();await page.locator('#songPanel-brief').waitFor({state:'visible'});assert.equal(await page.locator('#karaokeCreationMode').isVisible(),false);assert.equal(await page.evaluate(()=>document.body.classList.contains('karaoke-automatic')),false);
  await page.waitForFunction(()=>document.querySelector('#remixName').value==='Independent cover song');
  assert.equal(await page.locator('#remixLyrics').inputValue(),'Cover-only words');
  assert.equal(await page.locator('#remixProjects option').filter({hasText:'Automatic karaoke'}).count(),0);
  await page.locator('.studio-navigation a[href="/remix.html#karaoke"]').click();
  await page.waitForFunction(()=>document.querySelector('#remixName').value==='Automatic karaoke');
  assert.equal(await page.locator('#remixLyrics').inputValue(),'Saved project words');
  assert.equal(await page.locator('#remixProjects option').filter({hasText:'Independent cover song'}).count(),0);
  await page.locator('#karaokeCreationMode').selectOption('manual');assert.equal(await page.locator('.karaoke-guide').isVisible(),true);
  await page.locator('#remixNew').click();
  if(await page.locator('#remixConfirmAccept').isVisible())await page.locator('#remixConfirmAccept').click();
  await page.waitForFunction(()=>document.querySelector('#remixName').value==='');
  assert.equal(await page.locator('#karaokeCreationMode').inputValue(),'manual');
  assert.equal(await page.locator('.karaoke-guide').isVisible(),true);
  assert.equal(await page.locator('.remix-source').isVisible(),true);
  assert.equal(await page.locator('[data-slot="source"] input[type="file"]').isVisible(),true);
  assert.equal(await page.locator('.karaoke-guide-steps [aria-current="step"]').getAttribute('aria-label'),'Step 1: Upload song');
  assert.equal(await page.locator('#karaokeNext').isDisabled(),true);
  assert.equal(new URL(page.url()).hash,'#karaoke');
  assert.equal(await page.locator('#karaokeOneClickMode').isEnabled(),true);
  await page.locator('#karaokeOneClickMode').click();
  assert.equal(await page.locator('#karaokeCreationMode').inputValue(),'automatic');
  assert.equal(await page.locator('.remix-source').isVisible(),true);
  assert.equal(await page.locator('#karaokeAutoCreate').isVisible(),true);
  assert.equal(await page.locator('#karaokeAutoCreate').isDisabled(),true);
  await page.evaluate(()=>document.dispatchEvent(new CustomEvent('song-project-change',{detail:{id:'44444444-4444-4444-a444-444444444444',name:'New one-click song',workspace:'karaoke',tracks:{source:{file:'new.audio',name:'New song.wav',seconds:30,url:'/api/source'}}}})));
  await page.waitForFunction(()=>!document.querySelector('#karaokeAutoCreate').disabled);
  assert.equal(await page.locator('#karaokeCreationMode').inputValue(),'automatic');
  for(const width of [320,390,1366]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
  assert.deepEqual(errors,[]);console.log('Passed automatic creation, mode switching, guided new-project upload, five-step flow, downloads and mobile layout.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
