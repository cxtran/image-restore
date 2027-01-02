// Offline browser workflow; every API response is a local fixture.
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),path=require('path'),crypto=require('crypto'),fs=require('fs/promises');
(async()=>{
 const liveAssets=process.argv.includes('--live-assets'),origin=liveAssets?(process.env.YOUTUBE_AUDIO_UI_ORIGIN||'https://studio.photokia.com'):'https://studio.test';
 const browser=await chromium.launch({channel:process.platform==='win32'?'chrome':undefined,headless:true});
 try {
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],jobs=[],submitted=[],project=crypto.randomUUID();
  let signedIn=true,imports=0,staleHistory=null,conflictPlaylistSave=false;const savedPlaylists=new Map();
  const playlistDetail=p=>{const refs=p.tracks.filter(r=>{const j=jobs.find(j=>j.id===r.job_id);return j?.state==='done'&&j.result?.items?.[r.index];});return {...structuredClone(p),tracks:refs,track_count:refs.length,jobs:structuredClone(jobs.filter(j=>j.state==='done'&&refs.some(r=>r.job_id===j.id)))};};
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);
  await page.route(origin+'/**',async route=>{
   const req=route.request(),u=new URL(req.url()),method=req.method(),parts=u.pathname.split('/').filter(Boolean);
   if(u.pathname==='/api/auth/me')return route.fulfill({status:signedIn?200:401,json:signedIn?{id:1}:{message:'Sign in required.'}});
   if(u.pathname==='/api/music-videos')return route.fulfill({json:[{id:project,name:'Fixture project',archived:false}]});
   if(u.pathname==='/api/youtube-audio/status')return route.fulfill({json:{worker_available:true,max_items:null,max_seconds:null,retention_days:null}});
   if(u.pathname==='/api/youtube-audio/playlists/tracks')return route.fulfill({json:{jobs:jobs.filter(j=>j.kind==='download'&&j.state==='done')}});
   if(u.pathname==='/api/youtube-audio/playlists'&&method==='GET')return route.fulfill({json:[...savedPlaylists.values()].map(p=>({id:p.id,name:p.name,revision:p.revision,track_count:playlistDetail(p).track_count}))});
   if(u.pathname==='/api/youtube-audio/playlists'&&method==='POST'){const data=req.postDataJSON(),p={id:crypto.randomUUID(),name:data.name,tracks:data.tracks,revision:1};savedPlaylists.set(p.id,p);return route.fulfill({status:201,json:playlistDetail(p)});}
   if(parts[2]==='playlists'&&parts[3]){const p=savedPlaylists.get(parts[3]);if(!p)return route.fulfill({status:404,json:{message:'Playlist not found.'}});
    if(method==='GET')return route.fulfill({json:playlistDetail(p)});
    const data=req.postDataJSON();if(conflictPlaylistSave&&method==='PUT'){conflictPlaylistSave=false;p.revision++;p.name='Edited in another tab';return route.fulfill({status:409,json:{message:'This playlist changed in another tab. Reload it before saving your edits.'}});}
    if(data.revision!==p.revision)return route.fulfill({status:409,json:{message:'Playlist revision conflict.'}});
    if(method==='PUT'){p.name=data.name;p.tracks=data.tracks;p.revision++;return route.fulfill({json:playlistDetail(p)});}
    if(method==='DELETE'){savedPlaylists.delete(p.id);return route.fulfill({json:{deleted:true}});}
   }
   if(u.pathname==='/api/youtube-audio'&&method==='GET'){const visible=jobs.filter(j=>j.state!=='deleted');if(staleHistory){visible.unshift(staleHistory);staleHistory=null;}return route.fulfill({json:{jobs:visible,usage:{bytes:0,quota:null,retention_days:null},next:null}});}
   if(u.pathname==='/api/youtube-audio'&&method==='POST'){
    const b=req.postDataJSON();submitted.push(b);const j={id:crypto.randomUUID(),kind:b.kind,config:b,state:'queued'};jobs.unshift(j);return route.fulfill({status:202,json:j});
   }
   const j=jobs.find(j=>j.id===parts[2]);
   if(j&&parts[3]==='cancel'){j.state='cancelled';return route.fulfill({json:j});}
   if(j&&parts[3]==='retry'){assert.equal(req.postDataJSON().consent,true);j.state='queued';return route.fulfill({status:202,json:j});}
   if(j&&parts[3]==='import'){const b=req.postDataJSON();assert.equal(b.project_id,project);assert.equal(b.consent,true);imports++;return route.fulfill({status:201,json:{url:'/music-video.html#'+project}});}
   if(j&&method==='DELETE'){staleHistory=structuredClone(j);j.state='deleted';j.result=null;return route.fulfill({json:{deleted:true}});}
   if(j&&parts[3]==='files'){
    const samples=8000*30,wav=Buffer.alloc(44+samples*2);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(samples*2,40);
    const range=req.headers().range?.match(/^bytes=(\d+)-(\d*)$/),start=range?Number(range[1]):0,end=range&&range[2]?Math.min(wav.length-1,Number(range[2])):wav.length-1;
    return route.fulfill({status:range?206:200,body:wav.subarray(start,end+1),contentType:'audio/wav',headers:{'Accept-Ranges':'bytes','Content-Length':String(end-start+1),...(range?{'Content-Range':`bytes ${start}-${end}/${wav.length}`}:{})}});
   }
   if(parts[0]==='api')return route.fulfill({status:404,json:{message:'Fixture unavailable'}});
   if(liveAssets)return route.continue();
   try{return await route.fulfill({path:path.join(__dirname,'../public',u.pathname.slice(1))});}catch(_){return route.fulfill({status:404,body:''});}
  });
  await page.goto(origin+'/youtube-audio.html');await page.getByText('Worker ready',{exact:true}).waitFor();
  assert.equal(await page.locator('#yaQuota').textContent(),'0.0 MiB stored');assert.equal(await page.getByText('Auto-cleaned after 7 days',{exact:true}).count(),0);
  const emptyHistory=page.locator('#yaHistory > [data-empty]');
  assert.equal(await emptyHistory.count(),1,'Initial empty history has one message');
  for(let i=0;i<3;i++){
   const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/youtube-audio'&&r.request().method()==='GET');
   await page.locator('#yaRefresh').click();await response;
   assert.equal(await emptyHistory.count(),1,'Repeated manual refresh must not duplicate the empty state');
  }
  await page.waitForResponse(r=>new URL(r.url()).pathname==='/api/youtube-audio'&&r.request().method()==='GET');
  assert.equal(await emptyHistory.count(),1,'Automatic polling must not duplicate the empty state');
  assert.equal(await page.locator('#yaConsent').isChecked(),true,'Permission checkbox starts checked');
  await page.locator('#yaConsent').uncheck();await page.locator('#yaUrl').fill('https://www.youtube.com/watch?v=abcdefghijk');await page.locator('#yaInspect').click();assert.equal(submitted.length,0);
  await page.locator('#yaConsent').check();await page.locator('#yaFormat').selectOption('wav');assert.equal(await page.locator('#yaBitrate').isDisabled(),true);await page.locator('#yaFormat').selectOption('mp3');await page.locator('#yaBitrate').selectOption('320');
  await page.getByRole('button',{name:'Download audio',exact:true}).click();await page.getByRole('button',{name:'Cancel',exact:true}).waitFor();assert.equal(submitted[0].bitrate,320);assert.equal(submitted[0].consent,true);
  assert.equal(await emptyHistory.count(),0,'The empty-state message disappears when a job arrives');
  jobs[0].state='running';jobs[0].progress={stage:'converting',percent:42,index:0,total:1};await page.locator('#yaRefresh').click();await page.locator('#yaHistory').getByText('Converting audio · track 1 of 1 · 42%',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Cancel',exact:true}).click();await page.getByRole('button',{name:'Retry',exact:true}).waitFor();await page.getByRole('button',{name:'Retry',exact:true}).click();await page.getByRole('button',{name:'Cancel',exact:true}).waitFor();
  jobs[0].state='done';jobs[0].result={items:[{file:'0.mp3',title:'<img src=x onerror=alert(1)>',artist:'Fixture artist',duration:60,formats:[]}]};await page.locator('#yaRefresh').click();await page.getByRole('button',{name:'Play audio',exact:true}).first().waitFor();assert.equal(await page.locator('.ya-item img').count(),0,'Metadata stays text, never HTML');
  jobs[0].result.items[0].title='Evening by the water';jobs[0].result.items[0].artist='Photokia Sessions';await page.locator('#yaRefresh').click();await page.locator('#yaHistory').getByText('Evening by the water',{exact:true}).waitFor();
  await page.locator('.ya-item select[aria-label^="Studio project for"]').first().selectOption(project);await page.getByRole('button',{name:'Import to Studio',exact:true}).click();await page.getByRole('link',{name:'Open Studio project',exact:true}).waitFor();assert.equal(imports,1);
  await page.locator('#yaRefresh').click();assert.equal(await page.locator('.ya-item select[aria-label^="Studio project for"]').first().inputValue(),project,'Polling preserves project selection');assert.equal(await page.getByRole('link',{name:'Open Studio project',exact:true}).count(),1);
  assert.ok((await page.getByRole('link',{name:'Download file',exact:true}).getAttribute('href')).endsWith('?download=1'));
  assert.equal(await page.getByRole('heading',{name:'Audio preview',exact:true}).count(),0,'The separate preview panel is removed');
  assert.equal(await page.locator('#yaPlaylistHeading').count(),1);
  const firstSelector=`[data-track="${jobs[0].id}:0"]`,firstRow=page.locator(firstSelector),firstAudio=firstRow.locator('audio');
  const waitPlaying=selector=>page.waitForFunction(selector=>{const a=document.querySelector(selector+' audio');return a&&!a.paused&&Number.isFinite(a.duration);},selector);
  await firstRow.getByRole('button',{name:'Play audio',exact:true}).click();await waitPlaying(firstSelector);
  assert.ok((await firstAudio.getAttribute('src')).includes('/files/0'));
  await firstRow.getByRole('button',{name:'Pause audio',exact:true}).click();
  await page.waitForFunction(selector=>{const a=document.querySelector(selector+' audio');return a.paused&&a.readyState>=3&&a.seekable.length>0;},firstSelector);
  await firstRow.getByRole('slider',{name:'Playback position',exact:true}).fill('8');await page.waitForFunction(selector=>Math.abs(document.querySelector(selector+' audio').currentTime-8)<.5,firstSelector);
  await firstRow.getByRole('button',{name:'Forward 10 seconds',exact:true}).click();assert.ok(Math.abs(await firstAudio.evaluate(el=>el.currentTime)-18)<.5);
  await firstRow.getByRole('button',{name:'Back 10 seconds',exact:true}).click();assert.ok(Math.abs(await firstAudio.evaluate(el=>el.currentTime)-8)<.5);
  await firstRow.getByRole('combobox',{name:'Playback speed',exact:true}).selectOption('1.5');assert.equal(await firstAudio.evaluate(el=>el.playbackRate),1.5);
  await firstRow.getByRole('slider',{name:'Volume',exact:true}).fill('35');assert.equal(await firstAudio.evaluate(el=>el.volume),.35);
  await firstRow.getByRole('button',{name:'Mute audio',exact:true}).click();assert.equal(await firstAudio.evaluate(el=>el.muted),true);await firstRow.getByRole('button',{name:'Unmute audio',exact:true}).click();
  await firstAudio.evaluate(el=>el.dataset.fixtureSession='original');await page.locator('#yaRefresh').click();assert.equal(await firstAudio.getAttribute('data-fixture-session'),'original','Polling preserves the track-owned audio element');
  jobs[0].result.items.push({...jobs[0].result.items[0],file:'1.mp3',title:'Second playlist track'});await page.locator('#yaRefresh').click();await page.waitForFunction(()=>document.querySelectorAll('.ya-item audio').length===2);
  const secondSelector=`[data-track="${jobs[0].id}:1"]`,secondRow=page.locator(secondSelector),secondAudio=secondRow.locator('audio');
  await firstRow.getByRole('button',{name:'Play audio',exact:true}).click();await waitPlaying(firstSelector);
  await secondRow.getByRole('button',{name:'Play audio',exact:true}).click();await waitPlaying(secondSelector);assert.equal(await firstAudio.evaluate(el=>el.paused),true,'Playing a track pauses the other panel');
  await page.locator('#yaPlaylist').getByRole('button',{name:'Play Evening by the water',exact:true}).click();await waitPlaying(firstSelector);assert.equal(await secondAudio.evaluate(el=>el.paused),true);
  await page.getByRole('button',{name:'Pause playlist',exact:true}).click();assert.equal(await firstAudio.evaluate(el=>el.paused),true);await page.getByRole('button',{name:'Play playlist',exact:true}).click();await waitPlaying(firstSelector);
  await firstAudio.evaluate(el=>el.currentTime=el.duration-.1);await waitPlaying(secondSelector);assert.equal(await firstAudio.evaluate(el=>el.paused),true,'Playlist advances to the next inline player');
  await page.getByRole('combobox',{name:'Repeat playlist',exact:true}).selectOption('one');await secondAudio.evaluate(el=>el.currentTime=el.duration-.1);await page.waitForFunction(selector=>{const a=document.querySelector(selector+' audio');return !a.paused&&a.currentTime<2;},secondSelector);assert.equal(await firstAudio.evaluate(el=>el.paused),true,'Repeat one stays in the same panel');
  await page.getByRole('combobox',{name:'Repeat playlist',exact:true}).selectOption('all');await secondAudio.evaluate(el=>el.currentTime=el.duration-.1);await waitPlaying(firstSelector);assert.ok(await firstAudio.evaluate(el=>el.currentTime<2),'Repeat all returns to the first panel');
  await firstRow.getByRole('button',{name:'Pause audio',exact:true}).click();await page.getByRole('combobox',{name:'Repeat playlist',exact:true}).selectOption('off');
  await page.getByRole('button',{name:'New playlist',exact:true}).click();await page.locator('#yaPlaylistName').fill('Evening mix');await page.getByRole('button',{name:'Create playlist',exact:true}).click();await page.locator('#yaPlaylistEditor').waitFor({state:'hidden'});
  const mix=[...savedPlaylists.values()][0];await page.waitForFunction(id=>document.getElementById('yaPlaylistSelect').value===id,mix.id);assert.equal(mix.tracks.length,0);await page.getByText('Your playlist is empty',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Edit',exact:true}).click();await page.getByRole('checkbox',{name:'Include Evening by the water',exact:true}).check();await page.getByRole('checkbox',{name:'Include Second playlist track',exact:true}).check();
  await page.locator('#yaEditorTracks li').first().getByRole('button',{name:'Move down',exact:true}).click();await page.getByRole('button',{name:'Save changes',exact:true}).click();await page.locator('#yaPlaylistEditor').waitFor({state:'hidden'});assert.deepEqual(mix.tracks.map(r=>r.index),[1,0]);assert.equal(await page.locator('#yaPlaylist [data-queue]').first().getAttribute('data-queue'),`${jobs[0].id}:1`);
  await page.getByRole('button',{name:'Play playlist',exact:true}).click();await waitPlaying(secondSelector);assert.equal(await firstAudio.evaluate(el=>el.paused),true,'Saved playlist starts in the edited order');await secondAudio.evaluate(el=>el.currentTime=el.duration-.1);await waitPlaying(firstSelector);await page.getByRole('button',{name:'Pause playlist',exact:true}).click();
  await page.getByRole('button',{name:'Edit',exact:true}).click();await page.locator('#yaPlaylistName').fill('Evening favorites');await page.locator('#yaEditorTracks li').first().getByRole('button',{name:'Remove track',exact:true}).click();await page.getByRole('button',{name:'Save changes',exact:true}).click();await page.locator('#yaPlaylistEditor').waitFor({state:'hidden'});assert.equal(mix.name,'Evening favorites');assert.deepEqual(mix.tracks.map(r=>r.index),[0]);
  await secondRow.getByRole('button',{name:'Add to playlist',exact:true}).click();await page.locator('#yaEditorCount').getByText('2',{exact:true}).waitFor();await page.getByRole('button',{name:'Save changes',exact:true}).click();await page.locator('#yaPlaylistEditor').waitFor({state:'hidden'});assert.deepEqual(mix.tracks.map(r=>r.index),[0,1]);
  await page.reload();await page.getByText('Worker ready',{exact:true}).waitFor();assert.equal(await page.locator('#yaPlaylistSelect').inputValue(),mix.id,'Selected saved playlist survives reload');assert.equal(await page.locator('#yaPlaylistCount').textContent(),'2');
  await page.getByRole('button',{name:'Edit',exact:true}).click();await page.locator('#yaPlaylistName').fill('My unsaved edit');conflictPlaylistSave=true;await page.getByRole('button',{name:'Save changes',exact:true}).click();await page.locator('#yaEditorMessage').getByText('This playlist changed in another tab. Reload it before saving your edits.',{exact:true}).waitFor();assert.equal(await page.locator('#yaPlaylistName').inputValue(),'My unsaved edit');await page.locator('#yaEditorCancel').click();
  await page.getByRole('button',{name:'Edit',exact:true}).click();await page.locator('#yaPlaylistEditor').waitFor({state:'visible'});assert.equal(await page.locator('#yaPlaylistName').inputValue(),'Edited in another tab');await page.locator('#yaPlaylistName').fill('Evening favorites');await page.getByRole('button',{name:'Save changes',exact:true}).click();await page.locator('#yaPlaylistEditor').waitFor({state:'hidden'});
  await page.getByRole('button',{name:'New playlist',exact:true}).click();await page.locator('#yaPlaylistName').fill('Focus tracks');await page.getByRole('checkbox',{name:'Include Second playlist track',exact:true}).check();await page.getByRole('button',{name:'Create playlist',exact:true}).click();await page.locator('#yaPlaylistEditor').waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Delete playlist',exact:true}).click();await page.locator('#yaRemovePlaylistDialog').getByRole('button',{name:'Delete playlist',exact:true}).click();await page.locator('#yaRemovePlaylistDialog').waitFor({state:'hidden'});await page.waitForFunction(()=>document.getElementById('yaPlaylistSelect').value==='');assert.equal(savedPlaylists.size,1);assert.equal(jobs[0].state,'done','Deleting a playlist preserves source audio');
  await page.locator('#yaPlaylistSelect').selectOption(mix.id);await page.waitForFunction(()=>!document.getElementById('yaEditPlaylist').disabled);
  await page.locator('#yaSearch').fill('no matching song');await page.getByText('No matching tasks',{exact:true}).waitFor();await page.getByRole('button',{name:'Clear filters',exact:true}).click();await page.getByRole('button',{name:'Play audio',exact:true}).first().waitFor();
  await page.locator('[data-filter=failed]').click();await page.getByText('No matching tasks',{exact:true}).waitFor();await page.locator('[data-filter=ready]').click();await page.getByRole('button',{name:'Play audio',exact:true}).first().waitFor();await page.locator('[data-filter=all]').click();
  await page.locator('.ya-item select[aria-label^="Studio project for"]').first().selectOption(project);await page.locator('#yaSearch').fill('no matches again');await page.locator('#yaSearch').fill('');assert.equal(await page.locator('.ya-item select[aria-label^="Studio project for"]').first().inputValue(),project,'Project selection survives search and filter changes');
  for(const width of [1440,768,390,320]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,`No overflow at ${width}px`);}
  if(process.argv.includes('--screenshots')){
   const directory=path.join(__dirname,'../data/youtube-audio-polish');await fs.mkdir(directory,{recursive:true});
   await page.setViewportSize({width:1440,height:1000});await page.evaluate(()=>{window.scrollTo(0,0);document.documentElement.setAttribute('data-studio-theme','charcoal');});await page.screenshot({path:path.join(directory,'desktop.png'),fullPage:true});
   await page.getByRole('button',{name:'Edit',exact:true}).click();await page.locator('#yaPlaylistEditor').waitFor({state:'visible'});await page.screenshot({path:path.join(directory,'editor-desktop.png')});await page.locator('#yaEditorCancel').click();
   await page.evaluate(()=>document.documentElement.setAttribute('data-studio-theme','light'));await page.screenshot({path:path.join(directory,'light.png'),fullPage:true});
   await page.evaluate(()=>{window.scrollTo(0,0);document.documentElement.setAttribute('data-studio-theme','charcoal');});await page.setViewportSize({width:390,height:1000});await page.screenshot({path:path.join(directory,'mobile.png'),fullPage:true});
   await page.getByRole('button',{name:'Edit',exact:true}).click();await page.locator('#yaPlaylistEditor').waitFor({state:'visible'});await page.screenshot({path:path.join(directory,'editor-mobile.png')});await page.locator('#yaEditorCancel').click();
  }
  const deletedJob=jobs[0].id;
  await page.getByRole('button',{name:'Delete task',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Keep task',exact:true}).click();assert.equal(jobs[0].state,'done','Cancelled deletion leaves the task intact');
  await page.getByRole('button',{name:'Delete task',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Delete task',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('[data-job]'));assert.equal(await page.locator('.ya-item audio').count(),0,'Deleting the task removes its inline players');assert.equal(await page.locator('#yaPlaylistCount').textContent(),'0');assert.equal(await emptyHistory.count(),1);
  await page.locator('#yaRefresh').click();assert.equal(await page.locator(`[data-job="${deletedJob}"]`).count(),0,'Deleted task stays hidden after polling a stale response');
  await page.reload();await page.getByText('Worker ready',{exact:true}).waitFor();assert.equal(await page.locator(`[data-job="${deletedJob}"]`).count(),0,'Deleted task stays gone after reload');
  await page.locator('#yaUrl').fill('https://www.youtube.com/watch?v=abcdefghijk');await page.locator('#yaConsent').check();await page.locator('#yaInspect').click();await page.getByRole('heading',{name:'Source inspection',exact:true}).waitFor();jobs[0].state='done';jobs[0].result={items:[{url:'https://www.youtube.com/watch?v=abcdefghijk',title:'Inspected source',duration:90,formats:[{extension:'webm',codec:'opus',bitrate:128}]}]};await page.locator('#yaRefresh').click();await page.getByText('Available audio formats',{exact:true}).click();await page.getByText('webm / opus / 128 kbps',{exact:true}).waitFor();assert.equal(submitted.at(-1).kind,'inspect');
  signedIn=false;await page.reload();await page.locator('#yaSignIn').waitFor({state:'visible'});assert.equal(await page.locator('#yaUrl').isDisabled(),true);
  assert.deepEqual(errors,[]);console.log('YouTube Audio browser workflow passed: saved playlist create/edit/reorder/rename/delete/reload/conflicts, per-track playback and repeat, consent, downloads, Studio imports, deletion persistence, responsive layout and authentication.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
