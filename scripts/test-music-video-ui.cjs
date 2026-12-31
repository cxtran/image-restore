// Browser integration against deterministic local API fixtures. No production requests or GPU jobs.
const {chromium}=require('playwright');
const fs=require('fs/promises'),path=require('path'),assert=require('node:assert/strict'),crypto=require('crypto');
const {emptyProject}=require('../utils/musicVideoProject');
(async()=>{
 const browser=await chromium.launch({channel:process.platform==='win32'?'chrome':undefined,headless:true});
 try {
  const page=await browser.newPage({viewport:{width:1600,height:1100}}),errors=[],starts=[],projects=new Map();let conflict=false,holdSave=false,held=null;
  const useUuidFallback=process.argv.includes('--no-random-uuid');
  if(useUuidFallback)await page.addInitScript(()=>{
   Object.defineProperty(globalThis.crypto,'randomUUID',{configurable:true,value:undefined});
   const getRandomValues=globalThis.crypto.getRandomValues.bind(globalThis.crypto);window.mvSecureRandomCalls=0;
   globalThis.crypto.getRandomValues=bytes=>{window.mvSecureRandomCalls++;return getRandomValues(bytes);};
  });
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);
  const capabilities={worker:{available:true,gpus:[{name:'Test GPU',vram_total:16*1024**3,vram_free:12*1024**3}]},ffmpeg:true,modes:['singing','cinematic','scenery','draft','character','separation'].map(type=>({type,available:true,model:'Installed model'}))};
  await page.route('https://studio.test/**',async route=>{
   const req=route.request(),url=new URL(req.url()),parts=url.pathname.split('/').filter(Boolean),method=req.method();
   if(url.pathname==='/fixture-audio.wav'){
    const samples=44100*6,wav=Buffer.alloc(44+samples*2);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(44100,24);wav.writeUInt32LE(88200,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(samples*2,40);return route.fulfill({body:wav,contentType:'audio/wav'});
   }
   if(url.pathname==='/fixture-video.mp4')return route.fulfill({status:204,body:''});
   if(url.pathname==='/api/auth/me')return route.fulfill({json:{id:10,role:'user'}});
   if(url.pathname==='/api/music-videos/capabilities')return route.fulfill({json:capabilities});
   if(url.pathname==='/api/music-videos'&&method==='GET')return route.fulfill({json:[...projects.values()].map(p=>({id:p.id,name:p.config.name,revision:p.revision}))});
   if(url.pathname==='/api/music-videos'&&method==='POST'){
    const p={id:crypto.randomUUID(),revision:1,config:emptyProject(req.postDataJSON().name),assets:[],jobs:[],archived:false};projects.set(p.id,p);return route.fulfill({json:structuredClone(p)});
   }
   const p=projects.get(parts[2]);
   if(p&&parts.length===3&&method==='GET')return route.fulfill({json:structuredClone(p)});
   if(p&&parts.length===3&&method==='PUT'){
    const body=req.postDataJSON();if(conflict||body.revision!==p.revision){conflict=false;return route.fulfill({status:409,json:{message:'This project changed in another tab. Your local edits are preserved.'}});}
    p.config=body.config;p.revision++;p.archived=body.archived;
    if(holdSave){holdSave=false;held={route,snapshot:structuredClone(p)};return;}return route.fulfill({json:structuredClone(p)});
   }
   if(p&&parts[3]==='storyboard')return route.fulfill({json:{scenes:[{id:crypto.randomUUID(),name:'Lake',type:'scenery',start:0,end:3,prompt:p.config.direction,reference:null,character:null,camera:'Static camera',quality:'standard',transition:'cut'}],method:'Timing-based proposal.'}});
   if(p&&parts[3]==='jobs'&&method==='POST'){
    const body=req.postDataJSON();starts.push(body);const s=p.config.scenes.find(s=>s.id===body.scene_id),j={id:crypto.randomUUID(),kind:body.kind,state:'pending',scene_id:s?.id,config:s?{...body.settings,type:s.type,start:s.start,seconds:s.end-s.start}:body,result:null,created_at:new Date().toISOString()};p.jobs.unshift(j);return route.fulfill({status:202,json:j});
   }
   if(parts[0]==='api')return route.fulfill({status:404,json:{message:'Fixture endpoint unavailable'}});
   try{return await route.fulfill({path:path.join(__dirname,'../public',url.pathname.slice(1))});}catch(_){return route.fulfill({status:404,body:''});}
  });
  await page.goto('https://studio.test/music-video.html');await page.getByText('Ready',{exact:true}).waitFor();
  assert.equal(await page.locator('#mvEmptySignIn').isVisible(),false,'Authenticated empty state must not ask the user to sign in');
  assert.equal(await page.locator('[data-tab]:disabled').count(),10,'Project stages wait for an open project');
  await page.setViewportSize({width:1100,height:900});
  assert.equal(await page.locator('.mv-tabs').evaluate(el=>el.scrollWidth<=el.clientWidth),true,'Stage navigation wraps without horizontal scrolling');
  assert.equal(await page.locator('[data-tab]').evaluateAll(tabs=>tabs.every((tab,i)=>{const r=tab.getBoundingClientRect(),previous=tabs[i-1]?.getBoundingClientRect();return tab.scrollWidth<=tab.clientWidth+1&&(!previous||Math.abs(previous.y-r.y)>2||r.left>=previous.right+6);})),true,'Tab labels fit with visible gaps');
  await page.setViewportSize({width:1600,height:1100});
  await page.locator('#mvEmptyCreate').click();await page.locator('#mvEditor').waitFor({state:'visible'});
  assert.equal(await page.locator('.mv-toolbar').evaluate(toolbar=>{const select=toolbar.querySelector('select').getBoundingClientRect();return [...toolbar.querySelectorAll('.mv-project-actions button')].every(button=>{const rect=button.getBoundingClientRect();return Math.abs(rect.top-select.top)<1&&Math.abs(rect.height-select.height)<1;});}),true,'Project selector and action buttons align with equal heights');
  assert.equal(await page.locator('.studio-tool-link[href="/music-video.html"][aria-current=page]').count(),1);
  await page.locator('#mvName').fill('Ký ức mùa thu');await page.locator('#mvDirection').fill('A nostalgic lake, autumn leaves, an old wooden window.');await page.locator('#mvSave').click();
  await page.getByText('Project saved',{exact:true}).waitFor();const p=[...projects.values()][0];assert.equal(p.config.name,'Ký ức mùa thu');
  // Fixture upload analysis: first reload ensures the actual browser resumes persisted project data.
  const soundtrack=crypto.randomUUID();p.assets.push({id:soundtrack,kind:'audio',name:'Original song.wav',url:'/fixture-audio.wav',metadata:{duration:6,sample_rate:44100,channels:2,waveform:[0,.2,.5,.8,.3,0],bpm:120,beats:[0,.5,1,1.5,2,2.5,3,3.5,4,4.5,5,5.5],silence:[]}});p.config.soundtrack=soundtrack;
  await page.reload();await page.locator('#mvEditor').waitFor({state:'visible'});assert.equal(await page.locator('#mvName').inputValue(),'Ký ức mùa thu');
  await page.locator('[data-tab=audio]').click();assert.ok((await page.locator('#mvAudioMeta').textContent()).includes('44100 Hz'));
  await page.locator('#mvLyrics').fill(JSON.stringify([{start:0,end:3,text:'Áo dài trắng'}]));await page.locator('#mvApplyLyrics').click();await page.getByText('Lyric timings saved.',{exact:true}).waitFor();
  await page.locator('[data-tab=characters]').click();await page.locator('#mvAddCharacter').click();await page.locator('#mvCharacters input').first().fill('Người hát');await page.locator('#mvCharacters input').first().blur();await page.locator('#mvSave').click();
  await page.locator('[data-tab=storyboard]').click();await page.locator('#mvPlan').click();await page.locator('#mvStoryboard .mv-story-card').waitFor();await page.locator('#mvSave').click();
  await page.locator('#mvScenes button').first().click();await page.locator('#mvGenerateScene').click();await page.getByText('Confirm permission to use the songs, photographs and identifiable likenesses.',{exact:true}).waitFor();assert.equal(starts.length,0);
  await page.locator('#mvConsent').check();await page.locator('#mvGenerateScene').click();await page.getByText('Job queued. You can keep editing and return later.',{exact:true}).waitFor();assert.equal(starts.length,1);assert.equal(starts[0].kind,'scene');
  const j=p.jobs[0];j.state='done';j.result={duration:3.0625,asset:{id:crypto.randomUUID(),url:'/fixture-video.mp4'}};p.assets.push({id:j.result.asset.id,kind:'video',name:'Scene clip',url:'/fixture-video.mp4',metadata:{duration:3.0625}});
  await page.reload();await page.locator('#mvEditor').waitFor({state:'visible'});await page.locator('[data-tab=scenes]').click();await page.locator('#mvSceneVersions').getByText('Approve / add to timeline',{exact:true}).click();
  assert.equal(await page.locator('.mv-track[data-track=video] .mv-timeline-clip').count(),1);await page.locator('[data-tab=timeline]').click();
  const start=page.locator('#mvClipEditor input').first();await start.fill('0.5');await start.blur();await page.locator('#mvSave').click();await page.getByText('Project saved',{exact:true}).waitFor();assert.equal(p.config.timeline[0].start,.5);
  await page.locator('#mvUndo').click();await page.locator('#mvSave').click();assert.equal(p.config.timeline[0].start,0);
  const uuidV4=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
  assert.ok(uuidV4.test(p.config.characters[0].id),'Character ID is a valid UUID v4');
  assert.ok(uuidV4.test(p.config.timeline[0].id),'Timeline ID is a valid UUID v4');
  assert.ok(uuidV4.test(starts[0].request_key),'Generation idempotency key is a valid UUID v4');
  assert.equal(new Set([p.config.characters[0].id,p.config.timeline[0].id,starts[0].request_key]).size,3,'Generated IDs are distinct');
  if(useUuidFallback){assert.equal(await page.evaluate(()=>typeof crypto.randomUUID),'undefined');assert.ok(await page.evaluate(()=>window.mvSecureRandomCalls>0),'Fallback uses secure random bytes');}
  // Edits made while an earlier request is in flight must trigger a second save.
  await page.locator('[data-tab=project]').click();holdSave=true;await page.locator('#mvDescription').fill('First description');await page.locator('#mvSave').click();
  await page.waitForFunction(()=>document.querySelector('#mvSaved').textContent==='Saving…');await page.locator('#mvDescription').fill('Final description');
  while(!held)await new Promise(r=>setTimeout(r,10));await held.route.fulfill({json:held.snapshot});await page.getByText('Project saved',{exact:true}).waitFor();assert.equal(p.config.description,'Final description');
  conflict=true;await page.locator('#mvDescription').fill('Keep my unsaved work');await page.locator('#mvSave').click();await page.getByText('Save conflict · recovery available',{exact:true}).waitFor();
  assert.equal(await page.locator('#mvDescription').inputValue(),'Keep my unsaved work');assert.ok(await page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('music-video-recovery:10:'))));
  await page.evaluate(()=>{window.onbeforeunload=null;});page.on('dialog',dialog=>dialog.accept());await page.reload();await page.locator('#mvRecovery').waitFor({state:'visible'});await page.locator('#mvRecover').click();assert.equal(await page.locator('#mvDescription').inputValue(),'Keep my unsaved work');await page.locator('#mvSave').click();await page.getByText('Project saved',{exact:true}).waitFor();
  await fs.mkdir(path.join(__dirname,'../data/music-video-smoke'),{recursive:true});await page.screenshot({path:path.join(__dirname,'../data/music-video-smoke/ui-desktop.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});await page.locator('[data-tab=export]').click();assert.equal(await page.locator('#mvExport').isVisible(),true);
  assert.equal(await page.locator('.mv-toolbar').evaluate(toolbar=>{const bounds=toolbar.getBoundingClientRect(),select=toolbar.querySelector('select').getBoundingClientRect(),group=toolbar.querySelector('.mv-project-actions').getBoundingClientRect();return group.top>=select.bottom&&[...toolbar.querySelectorAll('button,select')].every(el=>{const r=el.getBoundingClientRect();return r.left>=bounds.left-1&&r.right<=bounds.right+1;});}),true,'Mobile project actions wrap below the full-width selector without overflow');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true,'No horizontal page overflow on mobile');await page.screenshot({path:path.join(__dirname,'../data/music-video-smoke/ui-mobile.png'),fullPage:true});
  assert.equal(await page.locator('.mv-tabs').evaluate(el=>el.scrollWidth<=el.clientWidth),true,'Mobile tabs remain inside the panel');
  assert.equal(await page.locator('[data-tab]').evaluateAll(tabs=>tabs.every(tab=>tab.scrollWidth<=tab.clientWidth+1)),true,'Mobile tab labels fit without clipping');
  const projectOutage=route=>route.fulfill({status:503,json:{message:'Projects temporarily unavailable'}});
  await page.route('https://studio.test/api/music-videos',projectOutage);await page.goto('https://studio.test/music-video.html');await page.locator('#mvEmptyRetry').waitFor({state:'visible'});
  assert.equal(await page.locator('#mvEmptySignIn').isVisible(),false,'A project-service error does not claim the user is signed out');
  assert.equal(await page.locator('#mvNew').isEnabled(),true);await page.unroute('https://studio.test/api/music-videos',projectOutage);await page.locator('#mvEmptyRetry').click();await page.getByText('Ready',{exact:true}).waitFor();
  assert.equal(await page.locator('#mvEmptyRetry').isVisible(),false);
  const signedOut=route=>route.fulfill({status:401,json:{message:'Sign in required'}});await page.route('https://studio.test/api/auth/me',signedOut);await page.reload();await page.locator('#mvEmptySignIn').waitFor({state:'visible'});
  assert.equal(await page.locator('#mvNew').isDisabled(),true);assert.equal(await page.locator('#mvEmptyCreate').isVisible(),false);
  await page.unroute('https://studio.test/api/auth/me',signedOut);await page.route('https://studio.test/api/auth/me',route=>route.fulfill({status:503,json:{message:'Account service temporarily unavailable'}}));await page.reload();await page.locator('#mvEmptyRetry').waitFor({state:'visible'});
  assert.equal(await page.locator('#mvEmptySignIn').isVisible(),false,'An account-service outage is not a sign-out');assert.equal(await page.locator('#mvNew').isDisabled(),true);
  assert.deepEqual(errors,[]);console.log('Music Video Studio UI passed'+(useUuidFallback?' without crypto.randomUUID':'')+': navigation, resume, Unicode lyrics, characters, storyboard, consent, generation, approval, timeline, autosave races, conflict recovery and mobile layout.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
