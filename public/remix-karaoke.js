(()=>{
  'use strict';const el=id=>document.getElementById(id),player=el('karaokePlayer');
  let project=null,sourceKey='',materials=null,job=null,cues=[],dirty=false,loading=false,submitting=false,workspaceBusy=false,timer,request=null,previewId=null,switching=null,switchToken=0,reference=null,referenceBusy=false;
  let pendingStage=null,uploadKind=null,cancelBusy=false,cancelIntent=false,cancelTargetKey=null;
  let productionStages={},sceneEdits=[],backgroundVideo=null,viewJob=null,finalJob=null,renderedBoardId=null;
  const sceneStyles=window.PhotokiaSceneStyles;el('karaokeSceneStyle').add(new Option('Auto · match song and direction','auto'));for(const style of sceneStyles)el('karaokeSceneStyle').add(new Option(style.label,style.id));
  const updateSceneStyle=()=>{el('karaokeSceneStyleHelp').textContent=el('karaokeSceneStyle').value==='auto'?'Choose a visual treatment from the song and your direction. Scenes are planned from the complete lyrics.':sceneStyles.find(style=>style.id===el('karaokeSceneStyle').value)?.tip||'';};el('karaokeSceneStyle').addEventListener('change',updateSceneStyle);updateSceneStyle();
  const splitCues=window.PhotokiaKaraokeLines.splitTimedCues;let estimatedLines=false;
  const newKey=()=>{const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;const hex=[...bytes].map(n=>n.toString(16).padStart(2,'0')).join('');return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;};
  for(const field of el('songPanel-karaoke').querySelectorAll('input,textarea,select'))field.setAttribute('form','karaokeExportForm');
  el('karaokeExportForm').onsubmit=event=>event.preventDefault();
  const active=()=>['pending','running','cancelling'].includes(job?.state),message=(text,error=false)=>{el('karaokeStatus').textContent=text;el('karaokeStatus').dataset.error=String(error);};
  function emitState(){document.dispatchEvent(new CustomEvent('song-karaoke-state',{detail:{project_id:project?.id,active:active(),dirty}}));}
  async function api(url,options={}){const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),options.body instanceof FormData&&options.body.has('video')?600000:90000);try{const response=await fetch(url,{credentials:'include',cache:'no-store',...options,signal:controller.signal}),body=await response.json().catch(()=>({message:response.status===413?'This upload exceeds the server limit. Try a smaller video.':'Karaoke request unavailable.'}));if(!response.ok)throw Object.assign(new Error(body.message||'Karaoke export unavailable.'),{status:response.status});return body;}finally{clearTimeout(timeout);}}
  // Keep the next action visible while using the shared separation and lyric tools.
  const guide=document.createElement('section');guide.className='karaoke-guide';guide.hidden=true;
  guide.setAttribute('aria-labelledby','karaokeGuideTitle');
  guide.innerHTML=`<div class="karaoke-guide-heading"><div><span class="audio-eyebrow">KARAOKE · START HERE</span><h2 id="karaokeGuideTitle">Karaoke workflow</h2><p>Follow these steps. You can come back and change anything before creating the video.</p></div><span class="karaoke-guide-format">16:9 · TV ready</span></div><ol class="karaoke-guide-steps"></ol><div class="karaoke-guide-next"><div><strong id="karaokeNextTitle"></strong><p id="karaokeNextHelp" role="status" aria-live="polite"></p></div><button id="karaokeNext" type="button"></button></div>`;
  (document.querySelector('.studio-top-navigation')||document.querySelector('.hero')).after(guide);
  const stepNames=['Upload song','Prepare backing','Review lyrics','Choose visuals','Create & download'];
  const stepTargets=['source','separate','review','visuals','export'];
  for(const [index,name] of stepNames.entries()){
    const item=document.createElement('li'),button=document.createElement('button');button.type='button';
    button.innerHTML=`<span class="karaoke-step-number">${index+1}</span><span>${name}</span>`;
    button.setAttribute('aria-label',`Step ${index+1}: ${name}`);button.onclick=()=>goStep(stepTargets[index]);item.append(button);guide.querySelector('ol').append(item);
  }
  const stepMenu=document.createElement('nav');stepMenu.className='karaoke-top-steps';stepMenu.setAttribute('aria-label','Karaoke creation steps');
  const orderedSteps=guide.querySelector('ol');orderedSteps.before(stepMenu);stepMenu.append(orderedSteps);
  let guideStarted=location.hash==='#karaoke';
  function reveal(target){target?.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});target?.focus({preventScroll:true});}
  let wizardStage=null,allTools=false,navigating=false,wizardSelected=false;
  function goStep(step){
    guideStarted=true;allTools=false;wizardSelected=true;wizardStage=stepTargets.indexOf(step);
    navigating=true;
    const tab=step==='separate'?'separate':'karaoke';
    document.querySelector(`[data-music-tab="${tab}"]`).click();navigating=false;
    sync();reveal(guide);
  }
  const review=document.createElement('label');review.className='remix-cleanup karaoke-reviewed';
  review.innerHTML='<input id="karaokeReviewed" type="checkbox"> I have checked the lyrics, accents and line timings.';
  el('karaokeCues').after(review);review.querySelector('input').addEventListener('change',()=>sync());
  for(const tab of ['separate','lyrics']){
    const back=document.createElement('button');back.type='button';back.className='ghost karaoke-return';back.textContent=tab==='lyrics'?'Review extracted lyrics →':'Continue to karaoke →';
    back.onclick=()=>{wizardStage=2;goStep('review');};el('songPanel-'+tab).append(back);
  }
  const sections=[['karaokeTitle','4 · Choose your video look','Keep the defaults, or choose your scene style, animation and optional character image. All exports are widescreen for TV.'],['karaokeTranscript','3 · Review the words','Load extracted lyrics, correct any mistakes and check the first few lines against the original singing.'],['karaokeCreate','5 · Create, preview & download','Create the video, then preview it and download the TV MP4. Use Original voice on to practice with the singer.']];
  for(const [id,title,help]of sections){const heading=document.createElement('div');heading.className='karaoke-step-heading';const h=document.createElement('h3'),p=document.createElement('p');h.textContent=title;p.textContent=help;heading.append(h,p);const field=el(id);(field.previousElementSibling?.matches('label[for]')?field.previousElementSibling:field).before(heading);}
  // Present words before visual settings, preserving every existing control and its listeners.
  const lyricStart=el('karaokeTranscript').previousElementSibling.previousElementSibling;
  const lyricEnd=el('karaokeCreate').previousElementSibling;
  const lyricNodes=[];for(let node=lyricStart;node&&node!==lyricEnd;node=node.nextElementSibling)lyricNodes.push(node);
  const designHeading=el('karaokeTitle').previousElementSibling.previousElementSibling;
  for(const node of lyricNodes)designHeading.before(node);
  const panel=el('songPanel-karaoke');
  const stagePanels=[];
  for(const [index,heading]of [...panel.querySelectorAll('.karaoke-step-heading')].entries()){
    const section=document.createElement('section');section.className='karaoke-stage-panel';section.dataset.stage=String(index+2);
    section.setAttribute('aria-label',stepNames[index+2]);heading.before(section);
    let node=heading;while(node&&!node.classList.contains('karaoke-stage-panel')){const next=node.nextElementSibling;section.append(node);if(next?.classList.contains('karaoke-step-heading'))break;node=next;}
    stagePanels.push(section);
  }
  for(const node of [...panel.children])if(!node.classList.contains('karaoke-stage-panel'))node.classList.add('karaoke-legacy-intro');
  // The existing source and processing controls are reused; only one task is shown at a time.
  const reviewAudio=document.createElement('div');reviewAudio.className='karaoke-review-audio';
  reviewAudio.innerHTML='<label for="karaokeReviewAudio">Listen to the original while checking your words</label><audio id="karaokeReviewAudio" controls preload="none"></audio>';
  stagePanels[0].querySelector('.karaoke-step-heading').after(reviewAudio);
  const extractButton=document.createElement('button');extractButton.id='karaokeExtractGuided';extractButton.type='button';extractButton.className='ghost';extractButton.textContent='Extract or update lyrics';
  extractButton.onclick=()=>{document.querySelector('[data-music-tab="lyrics"]').click();syncGuide();};reviewAudio.after(extractButton);
  const disclosureGroups=[];
  function disclose(title,nodes){
    const valid=nodes.filter(Boolean);if(!valid.length)return;
    const details=document.createElement('details');details.className='karaoke-disclosure';
    const summary=document.createElement('summary');summary.textContent=title;details.append(summary);valid[0].before(details);for(const node of valid)details.append(node);disclosureGroups.push(details);
  }
  disclose('Video resolution & frame rate',[el('karaokeHeight').closest('.remix-transcription-options')]);
  const credits=['karaokeCoverComposer','karaokeCoverPerformer','karaokeCoverSubtitle'].map(id=>el(id).closest('label'));
  disclose('Opening cover credits · optional',credits);
  const referenceStart=panel.querySelector('label[for="karaokeReferenceFile"]'),referenceEnd=el('karaokeReferenceStatus');
  const referenceNodes=[];for(let node=referenceStart;node;node=node.nextElementSibling){referenceNodes.push(node);if(node===referenceEnd)break;}
  disclose('Reference character · optional',referenceNodes);
  disclose('Scene model & number of scenes',[el('karaokeSceneModel').closest('.remix-transcription-options')]);
  const sceneHelp=[...el('karaokeSceneOptions').querySelectorAll(':scope > p.remix-help:not([id])')];
  disclose('How AI scenes are planned and animated',sceneHelp);
  for(const id of ['karaokeLanguage','karaokeWordTiming']){
    const field=el(id),label=panel.querySelector(`label[for="${id}"]`);stagePanels[0].querySelector('.karaoke-step-heading').after(label,field);
  }
  const timingHelp=el('karaokeLoadLyrics').nextElementSibling;
  if(timingHelp?.matches('.remix-help'))disclose('How lyric timing and accuracy work',[timingHelp]);
  const offsetLabel=el('karaokeOffset').closest('label');disclose('Adjust lyric timing · optional',[offsetLabel,offsetLabel.nextElementSibling]);
  const downloads=el('karaokeDownloads');
  disclose('Lyrics, cover & production files',['lyrics','timing','cover','brief','playback','storyboard'].map(kind=>downloads.querySelector('#'+({lyrics:'karaokeDownloadLyrics',timing:'karaokeDownloadTiming',cover:'karaokeDownloadCover',brief:'karaokeDownloadBrief',playback:'karaokeDownloadPlayback',storyboard:'karaokeDownloadStoryboard'})[kind])));
  const mode=document.createElement('div');mode.className='karaoke-visual-mode';
  mode.innerHTML=`<label for="karaokeVisualMode">How should the video look?</label><select id="karaokeVisualMode" form="karaokeExportForm"><option value="animated">Animated AI scenes · moving characters and scenery</option><option value="simple">Simple background · fastest</option><option value="uploaded">Use my own video</option></select><p class="remix-help">AI backgrounds are silent. Your original song and instrumental provide the audio.</p><div id="karaokeBackgroundUpload" hidden><label for="karaokeBackgroundFile">Background video · MP4, MOV or WebM</label><input id="karaokeBackgroundFile" type="file" accept="video/mp4,video/quicktime,video/webm" form="karaokeExportForm"><p id="karaokeBackgroundStatus" role="status" class="remix-help">Up to 200 MB · 10 minutes. Footage fills the 16:9 frame with cropping if needed. Short footage repeats; its audio is excluded.</p></div><label for="karaokePlayback">Scene playback</label><select id="karaokePlayback" form="karaokeExportForm"><option value="cycle">Play every scene once, then repeat the full cycle</option><option value="story">Match scenes to lyric sections · short clips repeat within their section</option></select>`;
  stagePanels[1].querySelector('.karaoke-step-heading').after(mode);
  const production=document.createElement('section');production.className='karaoke-production';
  production.innerHTML=`<h3>Storyboard & sample</h3><p class="remix-help">First review the scenes. Then animate one shot to check movement and facial quality before generating the rest.</p><button id="karaokeMakeStoryboard" type="button">Generate storyboard</button><div id="karaokeStoryboard" class="karaoke-storyboard"></div><label class="remix-cleanup"><input id="karaokeBoardApproved" type="checkbox" form="karaokeExportForm"> I approve these scene images and descriptions.</label><label for="karaokeSampleScene">Sample scene</label><select id="karaokeSampleScene" form="karaokeExportForm"><option value="0">Scene 1</option></select><button id="karaokeMakeSample" type="button">Generate sample animation</button><video id="karaokeSamplePlayer" controls playsinline preload="metadata" hidden></video><label class="remix-cleanup"><input id="karaokeSampleApproved" type="checkbox" form="karaokeExportForm"> The sample has good movement and acceptable facial quality.</label><p id="karaokeProductionStatus" class="remix-help" role="status" aria-live="polite"></p>`;
  stagePanels[1].append(production);
  const previewControls=document.createElement('section');previewControls.className='karaoke-production';
  previewControls.innerHTML=`<h3>Check a short preview first</h3><p class="remix-help">Render up to 15 seconds with your backing and highlighted lyrics before exporting the whole song. For AI scenes, approved shots are reused.</p><label for="karaokePreviewStart">Preview starts at · seconds</label><input id="karaokePreviewStart" type="number" min="0" step="0.1" value="0" form="karaokeExportForm"><button id="karaokeMakePreview" type="button">Create combined preview</button><label class="remix-cleanup"><input id="karaokePreviewApproved" type="checkbox" form="karaokeExportForm"> I checked the preview, lyric timing and picture quality.</label><p id="karaokePreviewStatus" class="remix-help" role="status"></p>`;
  el('karaokeCreate').before(previewControls);
  const previewApproval=el('karaokePreviewApproved').closest('label');el('karaokePlayerFrame').after(previewApproval);
  stagePanels[2].append(el('karaokeCreate'));
  function invalidateProduction(){productionStages={};el('karaokeBoardApproved').checked=false;el('karaokeSampleApproved').checked=false;el('karaokePreviewApproved').checked=false;}
  function visualMode(){const style=el('karaokeStyle').value;return style==='uploaded'?'uploaded':style==='dynamic'?'animated':'simple';}
  function syncProduction(locked){
    const dynamic=el('karaokeStyle').value==='dynamic',animated=dynamic&&el('karaokeMotion').value==='animated';
    el('karaokeVisualMode').value=visualMode();el('karaokeBackgroundUpload').hidden=el('karaokeStyle').value!=='uploaded';production.hidden=!dynamic;
    el('karaokePlayback').hidden=!dynamic;mode.querySelector('label[for="karaokePlayback"]').hidden=!dynamic;
    el('karaokeMakeStoryboard').disabled=locked||!cues.length||!materials?.source_ready;
    el('karaokeBoardApproved').disabled=locked||!productionStages.storyboard;
    el('karaokeMakeSample').hidden=!animated;el('karaokeSampleScene').hidden=!animated;production.querySelector('label[for="karaokeSampleScene"]').hidden=!animated;
    el('karaokeSampleApproved').closest('label').hidden=!animated;
    el('karaokeMakeSample').disabled=locked||!productionStages.storyboard||!el('karaokeBoardApproved').checked;
    el('karaokeSampleApproved').disabled=locked||!productionStages.sample;
    const ready=!!materials?.backing_ready&&cues.length&&(!dynamic||productionStages.storyboard&&el('karaokeBoardApproved').checked&&(!animated||productionStages.sample&&el('karaokeSampleApproved').checked))&&(el('karaokeStyle').value!=='uploaded'||backgroundVideo);
    el('karaokeMakePreview').disabled=locked||!ready;
    el('karaokePreviewApproved').disabled=locked||!productionStages.preview;
    el('karaokeCreate').disabled=el('karaokeCreate').disabled||!ready||!productionStages.preview||!el('karaokePreviewApproved').checked;
    if(guideStarted&&!allTools&&wizardStage===3){el('karaokeNext').disabled=locked||!ready;el('karaokeNextHelp').textContent=dynamic?'Approve the storyboard and sample animation, then continue to the combined preview.':'Choose your background, then continue to a short preview.';}
    el('karaokePreviewStart').max=String(Math.max(0,(materials?.seconds||1)-1));
    previewApproval.hidden=viewJob?.settings?.production_stage!=='preview';
    el('karaokePreviewStatus').textContent=productionStages.preview?'Preview ready below. Check the opening words and picture, then approve it to export.':!ready?'Prepare your backing and lyrics. For AI scenes, approve the storyboard and animation sample first.':'Ready to create a short preview. Only the final export renders the whole song.';
  }
  for(const id of ['karaokeBoardApproved','karaokeSampleApproved','karaokePreviewApproved'])el(id).addEventListener('change',sync);
  el('karaokeVisualMode').onchange=()=>{const value=el('karaokeVisualMode').value;el('karaokeStyle').value=value==='simple'?'plain':value==='uploaded'?'uploaded':'dynamic';el('karaokeMotion').value=value==='animated'?'animated':'still';if(value==='uploaded')el('karaokeCoverEnabled').checked=false;stylePreview();markDirty();};
  el('karaokePlayback').onchange=()=>markDirty();
  el('karaokeSampleScene').onchange=()=>{delete productionStages.sample;delete productionStages.preview;el('karaokeSampleApproved').checked=false;el('karaokePreviewApproved').checked=false;el('karaokeSamplePlayer').removeAttribute('src');el('karaokeSamplePlayer').hidden=true;sync();};
  el('karaokeBackgroundFile').onchange=async()=>{const file=el('karaokeBackgroundFile').files[0];if(!project||!file)return;if(file.size>200*1024*1024){el('karaokeBackgroundStatus').textContent='Choose a video up to 200 MB.';return;}const id=project.id,key=sourceKey;referenceBusy=true;uploadKind='background';sync();el('karaokeBackgroundStatus').textContent='Uploading and checking your video…';try{const form=new FormData();form.append('video',file);const response=await api(`/api/audio/remixes/${id}/karaoke/background`,{method:'POST',body:form});if(project?.id!==id||sourceKey!==key)return;backgroundVideo=response.background_video;el('karaokeBackgroundStatus').textContent=`Background saved · ${Math.round(backgroundVideo.seconds)} seconds. Original song audio will be used.`;markDirty();}catch(error){el('karaokeBackgroundStatus').textContent=error.message;}finally{referenceBusy=false;el('karaokeBackgroundFile').value='';sync();}};
  function renderProduction(){
    const board=productionStages.storyboard||job?.production?.scenes?.length&&compatibleProduction(job.settings)&&job;
    if(board?.production?.scenes?.length&&renderedBoardId!==board.id){
      renderedBoardId=board.id;el('karaokeMakeStoryboard').textContent='Generate storyboard';const list=el('karaokeStoryboard');list.replaceChildren();const selected=el('karaokeSampleScene').dataset.saved??el('karaokeSampleScene').value;delete el('karaokeSampleScene').dataset.saved;el('karaokeSampleScene').replaceChildren();
      for(const scene of board.production.scenes){
        const card=document.createElement('article');card.className='karaoke-story-card';const heading=document.createElement('h4');heading.textContent=`Scene ${scene.index+1} · ${Math.round(scene.start)}–${Math.round(scene.end)}s`;
        const image=document.createElement('img');image.alt='Storyboard scene '+(scene.index+1);image.loading='lazy';image.src=board.result?.[scene.thumbnail]?.url||'';
        const field=document.createElement('textarea');field.rows=4;field.maxLength=1500;field.dataset.promptContext='storyboard';field.setAttribute('form','karaokeExportForm');field.setAttribute('aria-label','Scene '+(scene.index+1)+' direction');field.value=scene.description;
        const update=()=>{const previous=sceneEdits.find(edit=>edit.index===scene.index);sceneEdits=sceneEdits.filter(edit=>edit.index!==scene.index);sceneEdits.push({index:scene.index,description:field.value,revision:previous?.revision??scene.revision??0});delete productionStages.storyboard;delete productionStages.sample;delete productionStages.preview;el('karaokeMakeStoryboard').textContent='Apply storyboard edits';el('karaokeBoardApproved').checked=false;el('karaokeSampleApproved').checked=false;el('karaokePreviewApproved').checked=false;sync();};
        field.oninput=update;
        const regenerate=document.createElement('button');regenerate.type='button';regenerate.className='ghost';regenerate.textContent='Regenerate this scene';regenerate.onclick=()=>{update();const edit=sceneEdits.find(item=>item.index===scene.index);edit.revision++;void startProduction('storyboard');};
        card.append(heading,image,field,regenerate);list.append(card);el('karaokeSampleScene').add(new Option('Scene '+(scene.index+1),String(scene.index)));
      }
      if([...el('karaokeSampleScene').options].some(option=>option.value===selected))el('karaokeSampleScene').value=selected;
    }
    const sample=productionStages.sample;el('karaokeSamplePlayer').hidden=!sample?.result?.sample;if(sample?.result?.sample&&el('karaokeSamplePlayer').getAttribute('src')!==sample.result.sample.url)el('karaokeSamplePlayer').src=sample.result.sample.url;
    el('karaokeProductionStatus').textContent=active()?liveLabel(job.progress_detail):productionStages.sample?'Sample ready. Check that the character actually moves and the face looks acceptable.':productionStages.storyboard?'Review the scene images. Edit a description and regenerate that scene if needed, then approve the storyboard.':'Generate the storyboard before animating scenes.';
  }
  const cancelButtons=[];
  function addCancel(container,id){const button=document.createElement('button');button.type='button';button.className='ghost karaoke-cancel';if(id)button.id=id;button.textContent='Cancel generation';button.hidden=true;button.onclick=cancelGeneration;container.append(button);cancelButtons.push(button);return button;}
  addCancel(guide.querySelector('.karaoke-guide-heading'),'karaokeCancel');
  async function cancelGeneration(){
    if(cancelBusy||job?.state==='cancelling')return;cancelIntent=true;cancelTargetKey=active()?job.request_key:request?.key;
    if(!active()){if(submitting){message('Cancellation requested. Waiting for the generation request to be accepted…');sync();}return;}
    const id=project?.id,key=sourceKey,target=job.id;if(!id)return;cancelBusy=true;sync();
    try{const response=await api(`/api/audio/remixes/${id}/karaoke/${target}/cancel`,{method:'POST'});if(project?.id!==id||sourceKey!==key)return;job=response.karaoke;renderJob();}
    catch(error){message('Unable to confirm cancellation: '+error.message,true);}
    finally{cancelBusy=false;sync();clearTimeout(timer);if(project?.id===id&&active())timer=setTimeout(poll,1000);}
  }
  const inlineProgress={};
  for(const [stage,id]of [['storyboard','karaokeMakeStoryboard'],['sample','karaokeMakeSample'],['preview','karaokeMakePreview']]){
    const box=document.createElement('div');box.className='karaoke-inline-progress';box.hidden=true;box.dataset.activityIgnore='';
    const label=document.createElement('p'),bar=document.createElement('progress');label.setAttribute('role','status');label.setAttribute('aria-live','polite');bar.max=100;bar.setAttribute('aria-label',stage+' generation progress');bar.dataset.activityIgnore='';box.append(label,bar);addCancel(box);el(id).after(box);inlineProgress[stage]={box,label,bar};
  }
  function liveLabel(live){const seconds=live?.elapsed_seconds;return (live?.label||'Waiting for the AI server')+(Number.isFinite(seconds)?' · running '+Math.floor(seconds/60)+'m '+Math.floor(seconds%60)+'s':'');}
  function syncActivity(){
    const stopping=cancelBusy||cancelIntent&&(submitting||active()&&job?.request_key===cancelTargetKey)||job?.state==='cancelling';
    for(const button of cancelButtons){button.hidden=!active()&&!submitting;button.disabled=stopping;button.textContent=stopping?'Cancelling…':'Cancel generation';}
    const stage=submitting?pendingStage:job?.settings?.production_stage||'export',live=job?.progress_detail;
    const running=active(),waiting=submitting||loading||referenceBusy;
    const labels={storyboard:'Generating storyboard images',sample:'Generating sample animation',preview:'Generating combined preview',export:'Generating full karaoke video'};
    const label=stopping?'Stopping generation':referenceBusy?uploadKind==='background'?'Uploading background video':'Uploading character reference':submitting?'Submitting '+(stage||'generation')+' request':loading?'Preparing song materials':labels[stage];
    const detail=stopping?'Stopping this job on the AI server and ending local encoding. Completed scenes and previous exports are kept.':running?liveLabel(live)+(live?.scene?' · scene '+live.scene+' of '+(live.scene_count||el('karaokeSceneCount').value):'')+(live?.queue_position?' · queue position '+live.queue_position:''):referenceBusy?'Uploading and checking your file. Please wait.':submitting?'Saving the request. Generation will continue after it is accepted.':'Checking the saved song and available models.';
    window.PhotokiaActivity?.set('karaoke',{active:running||waiting,key:running?job.id:label,label,detail,percent:running&&!submitting&&!stopping&&Number(job.progress)>0?Number(job.progress):null,stagePercent:running&&!stopping?live?.stage_percent:null,estimated:live?.estimated!==false,progressId:'karaokeProgress',cancel:running||submitting?cancelGeneration:null,cancelling:stopping});
    for(const [name,item]of Object.entries(inlineProgress)){
      const busy=(running||submitting)&&stage===name,failed=job?.state==='failed'&&stage===name;item.box.hidden=!busy&&!failed;item.box.dataset.error=String(failed);item.bar.hidden=failed;item.box.setAttribute('aria-busy',String(busy));if(failed)item.label.textContent=job.error||'Generation failed. Review the settings and try again.';
      if(busy){item.label.textContent=detail+(running?' · approximately '+(job.progress||0)+'%':'');if(running&&!stopping&&job.progress>0)item.bar.value=job.progress;else item.bar.removeAttribute('value');}
    }
    for(const [index,card]of [...el('karaokeStoryboard').children].entries()){
      let box=card.querySelector('.karaoke-scene-progress');if(!box){box=document.createElement('div');box.className='karaoke-scene-progress';box.dataset.activityIgnore='';box.innerHTML='<p></p><progress max="100" data-activity-ignore aria-label="Scene generation progress"></progress>';card.append(box);}
      const scene=Number(live?.scene)||0,selected=stage==='sample'?Number(job?.settings?.sample_scene??el('karaokeSampleScene').value)+1:scene;
      const busy=(running||submitting)&&['storyboard','sample','preview','export'].includes(stage)&&selected===index+1;
      box.hidden=!busy;card.setAttribute('aria-busy',String(busy));if(busy){box.querySelector('p').textContent=live?.label||'Preparing scene…';const bar=box.querySelector('progress');if(Number.isFinite(live?.stage_percent))bar.value=live.stage_percent;else bar.removeAttribute('value');}
    }
  }
  el('karaokeMakeStoryboard').onclick=()=>startProduction('storyboard');el('karaokeMakeSample').onclick=()=>startProduction('sample');el('karaokeMakePreview').onclick=()=>startProduction('preview');
  const exportSummary=document.createElement('div');exportSummary.className='karaoke-export-summary';exportSummary.setAttribute('aria-label','Export readiness');
  stagePanels[2].querySelector('.karaoke-step-heading').after(exportSummary);
  const missingStep=document.createElement('button');missingStep.type='button';missingStep.className='ghost';exportSummary.after(missingStep);
  const modeButton=document.createElement('button');modeButton.type='button';modeButton.id='karaokeMode';modeButton.className='ghost';
  guide.querySelector('.karaoke-guide-heading').append(modeButton);
  modeButton.onclick=()=>{allTools=!allTools;for(const details of disclosureGroups)details.open=allTools;sync();};
  const footer=guide.querySelector('.karaoke-guide-next');footer.classList.add('karaoke-wizard-footer');document.querySelector('.remix-layout').after(footer);
  const previous=document.createElement('button');previous.id='karaokePrevious';previous.type='button';previous.className='ghost';previous.textContent='← Back';
  footer.insertBefore(previous,footer.firstChild);previous.onclick=()=>goStep(stepTargets[Math.max(0,wizardStage-1)]);
  document.addEventListener('click',event=>{
    const link=event.target.closest('.studio-navigation a,.studio-top-navigation a');if(link&&link.getAttribute('href')!=='/remix.html#karaoke'){guideStarted=false;sync();}
  });
  const flow=window.createKaraokeFlow({visualMode:mode,guide,footer,stages:stagePanels,preview:previewControls,missing:missingStep,summary:exportSummary,api,state:()=>({project,sourceKey,materials,active:active(),guideStarted,allTools,wizardStage}),sync,dirty:markDirty,create:()=>startProduction('export',true),changeMode:()=>{guideStarted=true;allTools=false;wizardSelected=false;wizardStage=null;sync();}});
  addCancel(el('karaokeQuick'),'karaokeAutoCancel');
  function applyWizard(selected){
    document.body.classList.toggle('karaoke-workspace',guideStarted);
    const projectHeading=document.querySelector('.remix-toolbar h2');
    if(projectHeading)projectHeading.textContent=guideStarted?'Your karaoke projects':'Work with a song';
    el('remixName').placeholder=guideStarted?'My karaoke video':'My acoustic arrangement';
    const enabled=guideStarted&&!allTools;
    document.body.classList.toggle('karaoke-wizard',enabled);
    const pageHeading=document.querySelector('.hero h1'),subtitle=el('heroSubtitle');
    if(pageHeading)pageHeading.textContent=guideStarted?'Karaoke studio':'Covers & arrangements';
    document.title=(guideStarted?'Karaoke studio':'Covers & arrangements')+' · Photokia Creative';
    if(subtitle)subtitle.textContent=guideStarted?'Create a karaoke video, one step at a time.':'Create a cover or arrangement from your song. Prepare vocals and lyrics when needed.';
    if(wizardStage===null||!wizardSelected)wizardStage=selected;
    if(active())wizardStage=['storyboard','sample'].includes(job?.settings?.production_stage)?3:4;
    document.body.dataset.karaokeStep=String(wizardStage);
    for(const section of stagePanels)section.hidden=enabled&&Number(section.dataset.stage)!==wizardStage;
    footer.hidden=!guideStarted;previous.hidden=!enabled||wizardStage===0;
    modeButton.textContent=allTools?'Use guided steps':'Show all tools';modeButton.setAttribute('aria-pressed',String(allTools));
    const audio=el('karaokeReviewAudio'),url=project?.tracks?.source?.url;
    if(url&&audio.getAttribute('src')!==url)audio.src=url;
    if(!url)audio.removeAttribute('src');
    reviewAudio.hidden=!url;
    if(enabled&&wizardStage!==2)audio.pause();
    exportSummary.replaceChildren();
    for(const [name,ready]of [['Original song',!!materials?.source_ready],['Instrumental backing',!!materials?.backing_ready],['Timed lyrics',!!cues.length],...(el('karaokeStyle').value==='dynamic'?[['Storyboard approved',!!productionStages.storyboard&&el('karaokeBoardApproved').checked],...(el('karaokeMotion').value==='animated'?[['Animation approved',!!productionStages.sample&&el('karaokeSampleApproved').checked]]:[])]:[])]){const item=document.createElement('span');item.textContent=(ready?'✓ ':'○ ')+name;item.dataset.ready=String(ready);exportSummary.append(item);}
    const missing=!materials?.source_ready?'source':!materials?.backing_ready?'separate':!cues.length?'review':el('karaokeStyle').value==='dynamic'&&(!productionStages.storyboard||!el('karaokeBoardApproved').checked||el('karaokeMotion').value==='animated'&&(!productionStages.sample||!el('karaokeSampleApproved').checked))?'visuals':null;
    missingStep.hidden=!missing;missingStep.textContent=missing?'Finish '+stepNames[stepTargets.indexOf(missing)].toLowerCase()+' first →':'';
    missingStep.onclick=()=>{if(missing)goStep(missing);};
    if(enabled){
      const title=el('karaokeNextTitle'),help=el('karaokeNextHelp');
      if(!active()&&!(job?.state==='done'&&wizardStage===4)){
        title.textContent=(wizardStage+1)+' · '+stepNames[wizardStage];
        help.textContent=[
          'Name your project, confirm permission and upload the original song.',
          'Separate the vocals to create an instrumental backing, then continue.',
          'Check spelling and accents against the recording. Confirm your review to continue.',
          'Choose a simple background for speed, or AI scenes for a visual story.',
          'Create the video, preview the result and download the TV MP4.'
        ][wizardStage];
      }
      const showingLyrics=wizardStage===2&&document.querySelector('[data-music-tab="lyrics"]').getAttribute('aria-selected')==='true';
      const selectedTab=wizardStage===1?'separate':showingLyrics?'lyrics':'karaoke';
      for(const tab of document.querySelectorAll('[data-music-tab]')){const on=tab.dataset.musicTab===selectedTab;tab.setAttribute('aria-selected',String(on));tab.tabIndex=on?0:-1;el(tab.getAttribute('aria-controls')).hidden=!on;}
      history.replaceState(null,'','#karaoke');
      [...guide.querySelectorAll('ol button')].forEach((button,index)=>{if(index===wizardStage)button.setAttribute('aria-current','step');else button.removeAttribute('aria-current');});
      const next=el('karaokeNext');
      if(wizardStage===0){next.textContent='Continue to backing →';next.disabled=!materials?.source_ready||loading||workspaceBusy;next.onclick=()=>goStep('separate');}
      if(wizardStage===1){next.textContent='Continue to lyrics →';next.disabled=!materials?.backing_ready||loading||workspaceBusy;next.onclick=()=>goStep('review');}
      if(wizardStage===2){next.textContent='Continue to visuals →';next.disabled=!cues.length||!el('karaokeReviewed').checked||loading||workspaceBusy;next.onclick=()=>goStep('visuals');}
      if(wizardStage===3){next.textContent='Continue to export →';next.disabled=loading||workspaceBusy;next.onclick=()=>goStep('export');}
      if(wizardStage===4){next.hidden=true;}else next.hidden=false;
    }else el('karaokeNext').hidden=false;
  }
  function syncGuide(){
    guide.hidden=!guideStarted;
    const source=!!materials?.source_ready,backing=!!materials?.backing_ready,words=cues.length>0,reviewed=words&&el('karaokeReviewed').checked;
    const done=job?.state==='done'&&job?.source_matches_current&&!!job.result&&(job.settings?.production_stage||'export')==='export';
    const step=!source?0:!backing?1:!words||!reviewed?2:3;
    const selected=done||active()?4:step;
    [...guide.querySelectorAll('ol li')].forEach((item,index)=>{
      const complete=index===0?source:index===1?backing:index===2?reviewed:index===4?done:false;
      item.dataset.complete=String(complete);const button=item.querySelector('button');
      if(index===selected)button.setAttribute('aria-current','step');else button.removeAttribute('aria-current');
      item.querySelector('.karaoke-step-number').textContent=complete?'✓':String(index+1);
    });
    const next=el('karaokeNext');next.disabled=loading||submitting||workspaceBusy||active();
    const title=el('karaokeNextTitle'),help=el('karaokeNextHelp');
    if(active()){title.textContent=['storyboard','sample'].includes(job?.settings?.production_stage)?'Preparing your storyboard or sample':'Your video is being created';help.textContent='Progress appears below. You can leave this page and return to the saved project.';next.textContent='View progress';next.disabled=false;next.onclick=()=>goStep('export');}
    else if(done){title.textContent='Your karaoke video is ready';help.textContent='Preview the video, then download the MP4 for your TV. Original vocals can be switched on for practice.';next.textContent='Preview & download';next.onclick=()=>goStep('export');}
    else if(!source){title.textContent='1 · Start with your original song';help.textContent='Name your project, confirm permission, then choose a song under Source audio. Wait for the upload to finish.';next.textContent='Upload a song';next.onclick=()=>goStep('source');}
    else if(!backing){title.textContent='2 · Create the instrumental backing';help.textContent='Open Separate vocals and press Separate vocals. Wait for the instrumental to finish, then choose Continue to karaoke.';next.textContent='Prepare backing';next.onclick=()=>goStep('separate');}
    else if(!words){title.textContent='3 · Extract lyrics with timestamps';help.textContent='Choose the original song language, then extract lyrics. Return here to review the words before making the video.';next.textContent='Extract lyrics';next.onclick=()=>{document.querySelector('[data-music-tab="lyrics"]').click();reveal(el('remixTranscriptionLanguage'));};}
    else if(!reviewed){title.textContent='3 · Check your lyrics';help.textContent='Timed lyrics are ready. Correct spelling and accents, check the opening lines, then tick the review box below.';next.textContent='Review lyrics';next.onclick=()=>goStep('review');}
    else{title.textContent='4 · Choose visuals, then create';help.textContent='The default settings work for TV. Choose a background style, then press Create karaoke video. Animated AI scenes take longer.';next.textContent='Choose visuals';next.onclick=()=>goStep('visuals');}
    if(!flow.automatic())applyWizard(selected);
  }
  document.querySelector('[data-music-tab="karaoke"]').addEventListener('click',()=>{if(!navigating&&(!guideStarted||allTools))wizardStage=null;guideStarted=true;sync();});
  window.addEventListener('hashchange',()=>{if(location.hash==='#karaoke'){guideStarted=true;setTimeout(sync,0);}});
  function sync(){
    syncGuide();
    const locked=!project||loading||submitting||workspaceBusy||referenceBusy||active();
    for(const input of el('songPanel-karaoke').querySelectorAll('input,textarea,select,button'))input.disabled=locked;
    el('karaokeRefresh').disabled=!project||loading||submitting||workspaceBusy;
    el('karaokeOpenSeparate').disabled=!project||submitting||workspaceBusy||active();el('karaokeOpenLyrics').disabled=!project||submitting||workspaceBusy||active();
    el('karaokeLoadLyrics').disabled=locked||!el('karaokeTranscript').value;
    el('karaokeUseFast').disabled=locked;
    el('karaokeCreate').disabled=locked||el('karaokeMotion').value==='animated'&&!el('karaokeVideoModel').value||!materials?.source_ready||!materials?.backing_ready||!cues.length;
    el('karaokeCreate').textContent=active()?(job?.settings?.production_stage==='export'?'Exporting karaoke video…':'Waiting for current generation…'):'Create karaoke video';
    for(const option of el('karaokeSceneModel').options)option.disabled=option.dataset.available==='false'||!!reference&&el('karaokeReferenceEnabled').checked&&!['auto','klein'].includes(option.value);
    el('karaokeReferenceRemove').disabled=locked||!reference;
    el('karaokeReferenceEnabled').disabled=locked||!reference;
    el('karaokeFullscreen').disabled=!viewJob?.result;
    el('karaokeOriginalVoice').disabled=!viewJob?.result||!viewJob.source_matches_current;
    const progress=el('karaokeProgress'),detail=el('karaokeProgressDetails'),live=job?.progress_detail;progress.hidden=!job||['failed','cancelled'].includes(job.state);if(job?.progress>0||job?.state==='done')progress.value=job.state==='done'?100:job.progress;else progress.value=0;detail.hidden=!job||['failed','cancelled'].includes(job.state);detail.textContent=job?.state==='done'?'Complete · 100%':active()?`Approximate overall progress: ${job.progress||0}% · ${liveLabel(live)}${live?.stage_percent!=null?' · this stage '+Math.round(live.stage_percent)+'%':''}${live?.queue_position?' · queue position '+live.queue_position:''}`:'';progress.setAttribute('aria-valuetext',detail.textContent);
    syncProduction(locked);syncActivity();flow.sync(locked);
    el('karaokeReadiness').textContent=!project?'Save a project and upload a song first.':!materials?.source_ready?'Upload the original song first.':!materials.backing_ready?'Separate vocals first to prepare an instrumental backing.':`Song and instrumental ready · ${Math.round(materials.seconds)} seconds. Review the lyric timings, then export.`;
  }
  function stylePreview(){el('karaokeStylePreview').hidden=el('karaokeStyle').value!=='lounge';el('karaokeSceneOptions').hidden=el('karaokeStyle').value!=='dynamic';el('karaokeVideoOptions').hidden=el('karaokeMotion').value!=='animated';}
  el('karaokeStyle').addEventListener('change',stylePreview);
  el('karaokeMotion').addEventListener('change',()=>{stylePreview();sync();});
  function markDirty(){invalidateProduction();sceneEdits=[];renderedBoardId=null;el('karaokeStoryboard').replaceChildren();el('karaokeSamplePlayer').removeAttribute('src');dirty=true;emitState();sync();}
  function renderCues(){
    el('karaokeReviewed').checked=false;
    const container=el('karaokeCues');container.replaceChildren();
    cues.forEach((cue,index)=>{
      const row=document.createElement('div');row.className='karaoke-cue';
      for(const [key,label]of [['start','Start · seconds'],['end','End · seconds']]){const wrapper=document.createElement('label');wrapper.textContent=label;const input=document.createElement('input');input.type='number';input.setAttribute('form','karaokeExportForm');input.min='0';input.step='.01';input.value=String(Math.round(cue[key]*1000)/1000);input.setAttribute('aria-label',`Line ${index+1} ${key} seconds`);input.oninput=()=>{cue[key]=Number(input.value);el('karaokeReviewed').checked=false;markDirty();};wrapper.append(input);row.append(wrapper);}
      const wrapper=document.createElement('label');wrapper.className='karaoke-cue-words';wrapper.textContent='Lyric line '+(index+1);const text=document.createElement('textarea');text.rows=2;text.setAttribute('form','karaokeExportForm');text.maxLength=500;text.value=cue.text;text.setAttribute('aria-label','Lyric line '+(index+1));text.oninput=()=>{cue.text=text.value;el('karaokeReviewed').checked=false;markDirty();};wrapper.append(text);row.append(wrapper);
      const remove=document.createElement('button');remove.type='button';remove.className='ghost';remove.textContent='×';remove.setAttribute('aria-label','Remove lyric line '+(index+1));remove.onclick=()=>{cues.splice(index,1);markDirty();renderCues();};row.append(remove);container.append(row);
    });sync();
  }
  function setTranscript(){
    const transcript=materials?.transcripts?.find(t=>t.id===el('karaokeTranscript').value);if(!transcript)return;
    cues=splitCues(transcript.cues);estimatedLines=transcript.line_timing_estimated||transcript.timing==='chunk';el('karaokeOffset').value='0';markDirty();renderCues();message(estimatedLines?'Loaded short karaoke lines with estimated timing. Review and refine the times before exporting.':'Loaded short lyric lines with phrase timestamps. Review them before exporting.');
  }
  function restoreSettings(settings){
    flow.restore(settings);sceneEdits=settings.scene_edits||[];el('karaokeSampleScene').dataset.saved=String(settings.sample_scene||0);el('karaokePlayback').value=settings.scene_playback||'cycle';el('karaokePreviewStart').value=String(settings.preview_start||0);
    for(const [id,key]of [['karaokeBoardApproved','storyboard_approved'],['karaokeSampleApproved','sample_approved'],['karaokePreviewApproved','preview_approved']])el(id).checked=settings[key]===true;
    el('karaokeReferenceEnabled').checked=settings.reference_character===true;
    el('karaokeCoverEnabled').checked=settings.cover_enabled!==false;for(const [id,key]of [['karaokeCoverComposer','cover_composer'],['karaokeCoverPerformer','cover_performer'],['karaokeCoverSubtitle','cover_subtitle']])el(id).value=settings[key]||'';
    const offset=Number(settings.offset)||0;el('karaokeStyle').value=settings.video_style||'dynamic';el('karaokeMotion').value=settings.scene_motion||'still';el('karaokeProtectFaces').checked=settings.protect_faces!==false;el('karaokeVideoModel').value=settings.automatic_selection?.video_model?'auto':settings.scene_video_model||'wan22-fast';el('karaokeWaveform').checked=settings.waveform===true;el('karaokeShowNext').checked=settings.show_next===true;el('karaokeWordTiming').value=settings.word_timing==='line'?'line':'aligned';el('karaokeLanguage').value=settings.language||'vi';el('karaokeSceneCount').value=String(settings.scene_count||6);el('karaokeSceneModel').value=settings.automatic_selection?.scene_model?'auto':settings.scene_model||'klein';el('karaokeCharacterBackground').value=settings.character_background||'auto';el('karaokeSceneStyle').value=settings.automatic_selection?.theme?'auto':settings.scene_style||'cinematic';el('karaokeSceneDirection').value=settings.scene_direction||'';updateSceneStyle();stylePreview();el('karaokeVideoModel').onchange?.();el('karaokeTitle').value=settings.title||project.name;el('karaokeHeight').value=String(settings.height);el('karaokeFps').value=String(settings.fps);el('karaokeOffset').value=String(offset);
    const shortLines=splitCues(settings.cues);estimatedLines=!!settings.line_timing_estimated||shortLines.length!==settings.cues.length;cues=shortLines.map(cue=>({...cue,start:cue.start-offset,end:cue.end-offset}));renderCues();
  }
  function renderJob(){
    const stage=job?.settings?.production_stage||'export',stale=job&&!job.source_matches_current;
    if(job?.state==='done'&&!stale){if(compatibleProduction(job.settings))productionStages[stage]=job;if(stage==='export')finalJob=job;}
    viewJob=!stale&&job?.state==='done'&&stage==='preview'?job:finalJob?.source_matches_current?finalJob:null;
    const isPreview=viewJob?.settings?.production_stage==='preview';
    player.classList.toggle('karaoke-fill-frame',viewJob?.settings?.waveform!==true);
    el('karaokeResults').hidden=!viewJob?.result?.off;
    el('karaokeResults').querySelector('h3').textContent=isPreview?'Your short preview · check lyrics and picture':'Your karaoke video';
    if(job?.state==='cancelled')message('Generation cancelled. Completed scenes and your previous finished video are still available.');
    else if(job?.state==='cancelling')message('Cancelling generation… Waiting for the AI server and local encoder to stop.');
    else if(stale)message('This job belongs to the previous song. Start again for the current upload.');
    else if(job?.state==='failed')message(job.error||'Karaoke generation failed. Your completed assets remain available.',true);
    else if(active())message(`${liveLabel(job.progress_detail)} · approximately ${job.progress||0}%`);
    else if(job?.state==='done'&&stage==='storyboard')message('Storyboard ready. Review or regenerate individual scenes, then approve the images.');
    else if(job?.state==='done'&&stage==='sample')message('Sample animation ready. Check movement and facial quality before approving.');
    else if(job?.state==='done'&&stage==='preview')message('Short preview ready. Check the lyrics and video below, then approve it for full export.');
    else if(job?.state==='done'&&job.alignment?.method==='supplied-line-timing')message('Karaoke video ready with approximate line-only captions. Word alignment was unreliable, so word highlighting is off. Review the extracted lyrics and line times for better synchronization.');
    else if(job?.state==='done')message(job.alignment?.review_words?`Karaoke video ready. ${job.alignment.review_words} uncertain words have no spotlight; review the lyrics or download the word timing report.`:'Karaoke video ready. Preview the lyrics and switch the original voice on or off.');
    for(const [kind,id]of [['off','karaokeDownloadOff'],['on','karaokeDownloadOn'],['switchable','karaokeDownloadSwitchable'],['lyrics','karaokeDownloadLyrics'],['timing','karaokeDownloadTiming'],['storyboard','karaokeDownloadStoryboard'],['brief','karaokeDownloadBrief'],['playback','karaokeDownloadPlayback'],['cover','karaokeDownloadCover']]){const url=!isPreview&&viewJob?.result?.[kind]?.url,link=el(id);link.hidden=!url;if(url)link.href=url+'?download=1';else link.removeAttribute('href');}
    const download=el('karaokeDownloadVideo'),downloadUrl=!isPreview&&viewJob?.result?.[el('karaokeOriginalVoice').checked?'on':'off']?.url;download.hidden=!downloadUrl;if(downloadUrl)download.href=downloadUrl+'?download=1';else download.removeAttribute('href');
    if(viewJob?.result?.off&&previewId!==viewJob.id){player.pause();previewId=viewJob.id;switching=null;switchToken++;el('karaokeOriginalVoice').checked=false;player.src=viewJob.result.off.url;if(!isPreview)el('karaokeDownloadVideo').href=viewJob.result.off.url+'?download=1';}
    else if(!viewJob?.result?.off){player.pause();player.removeAttribute('src');previewId=null;switching=null;switchToken++;}
    renderProduction();emitState();sync();
  }
  async function poll(){
    if(!project)return;const id=project.id,key=sourceKey;
    try{const data=await api(`/api/audio/remixes/${id}/karaoke`);if(project?.id!==id||sourceKey!==key)return;job=data.karaoke;if(data.stages)productionStages={...productionStages,...data.stages};if(data.completed_export)finalJob=data.completed_export;if(cancelIntent&&job?.request_key===cancelTargetKey&&active()&&job?.state!=='cancelling'&&!cancelBusy)void cancelGeneration();if(job?.request_key===request?.key)request=null;renderJob();}catch(error){if(project?.id===id)message(error.message,true);}
    finally{clearTimeout(timer);if(project?.id===id&&active())timer=setTimeout(poll,3000);}
  }
  async function load(){
    if(!project||loading)return;const id=project.id,key=sourceKey;loading=true;sync();
    try{
      const [prepared,status,videoModels,imageModels]=await Promise.all([api(`/api/audio/remixes/${id}/karaoke/prepare`),api(`/api/audio/remixes/${id}/karaoke`),api('/api/videos/models').catch(()=>null),api('/api/generations/models').catch(()=>null)]);if(project?.id!==id||sourceKey!==key)return;
      if(Array.isArray(videoModels)){const selected=el('karaokeVideoModel').value||status.karaoke?.settings?.scene_video_model||'wan22-fast',available=videoModels.filter(m=>!m.requires_control_video&&(m.mode==='image'||m.mode==='both'));el('karaokeVideoModel').replaceChildren(new Option('Auto · recommended installed model','auto'),...available.map(m=>new Option(m.name,m.id)));if(selected!=='auto'&&!available.some(m=>m.id===selected)){const missing=new Option('Unavailable saved model · '+selected,selected);missing.disabled=true;el('karaokeVideoModel').add(missing);}if(selected==='auto'||available.some(m=>m.id===selected))el('karaokeVideoModel').value=selected;else el('karaokeVideoModel').value=selected;const modelHelp=()=>{const recommended=available.some(m=>m.id==='wan22-comfy-i2v')?'wan22-comfy-i2v':'wan22-fast';const choice=available.find(m=>m.id===el('karaokeVideoModel').value);el('karaokeUseFast').hidden=el('karaokeVideoModel').value==='auto'||!available.some(m=>m.id===recommended)||choice?.id===recommended;el('karaokeVideoModelHelp').textContent=el('karaokeVideoModel').value==='auto'?'Auto prefers the tested ComfyUI 5s Fast I2V preset. The 480p and 720p models remain available for more detail.':choice?(choice.description||'Animates your approved scene image.')+(choice.fps?' Native '+choice.fps+' fps.':'')+' Larger models can be slow on a 16 GB GPU; approve a sample first.':'No compatible video models are currently installed. Choose still-image scenes.';};el('karaokeVideoModel').onchange=modelHelp;modelHelp();}
      if(Array.isArray(imageModels))for(const option of el('karaokeSceneModel').options)if(option.value!=='auto')option.dataset.available=String(imageModels.some(model=>model.id===option.value));
      materials=prepared;backgroundVideo=prepared.background_video||null;productionStages=status.stages||productionStages;finalJob=status.completed_export||finalJob;reference=prepared.character_reference||null;renderReference();job=status.karaoke;const selected=el('karaokeTranscript').value;el('karaokeTranscript').replaceChildren(new Option('Choose a current transcript…',''));
      const names={'whisper-medium':'Whisper Medium','vietlyrics-large-v2':'VietLyrics Large v2','qwen3-asr-1.7b':'Qwen3-ASR 1.7B'};
      for(const t of materials.transcripts||[])el('karaokeTranscript').add(new Option(`${names[t.model]||t.model} · ${t.timing==='chunk'?'audio windows':'phrase times'} · ${t.language||'unknown'}${t.valid_timing===false?' · review timings':''}${t.reviewed?' · reviewed project words':''}`,t.id));
      el('karaokeTranscript').value=(materials.transcripts||[]).some(t=>t.id===selected)?selected:materials.transcripts?.[0]?.id||'';
      if(!dirty&&!cues.length){if(job?.source_matches_current&&Array.isArray(job.settings?.cues))restoreSettings(job.settings);else{const t=(materials.transcripts||[]).find(t=>t.id===el('karaokeTranscript').value);if(t){el('karaokePreviewStart').value=String(Math.max(0,(t.cues?.[0]?.start||0)-1));cues=splitCues(t.cues);estimatedLines=t.line_timing_estimated||t.timing==='chunk';renderCues();}}}
      for(const stage of Object.keys(productionStages))if(!compatibleProduction(productionStages[stage].settings))delete productionStages[stage];
      renderJob();if(!job)message(flow.automatic()?'Ready to create. Missing backing and timed lyrics will be prepared automatically.':cues.length?'Timed lyrics loaded. Review them before creating the video.':'Extract timed lyrics, or add and time your own lyric lines.');
    }catch(error){if(project?.id===id)message(error.message,true);}
    finally{loading=false;sync();clearTimeout(timer);if(project?.id===id&&active())timer=setTimeout(poll,3000);else if(project&&sourceKey!==key)void load();}
  }
  function renderReference(){el('karaokeReferencePreview').hidden=!reference;if(reference)el('karaokeReferenceImage').src=reference.url;else el('karaokeReferenceImage').removeAttribute('src');}
  el('karaokeCharacterBackground').addEventListener('change',()=>{if(el('karaokeCharacterBackground').value==='none')el('karaokeReferenceEnabled').checked=false;sync();});
  el('karaokeReferenceEnabled').addEventListener('change',()=>{if(reference&&el('karaokeReferenceEnabled').checked){el('karaokeSceneModel').value='klein';if(el('karaokeCharacterBackground').value==='none')el('karaokeCharacterBackground').value='auto';}markDirty();});
  el('karaokeReferenceFile').onchange=async()=>{
    const file=el('karaokeReferenceFile').files[0];if(!project||!file)return;const id=project.id,key=sourceKey;
    if(file.size>8*1024*1024){el('karaokeReferenceStatus').textContent='Choose an image up to 8 MB.';el('karaokeReferenceFile').value='';return;}
    referenceBusy=true;uploadKind='character';sync();el('karaokeReferenceStatus').textContent='Uploading character reference…';
    try{const form=new FormData();form.append('image',file);const result=await api(`/api/audio/remixes/${id}/karaoke/reference`,{method:'POST',body:form});if(project?.id!==id||sourceKey!==key)return;reference=result.character_reference;el('karaokeReferenceEnabled').checked=true;el('karaokeSceneModel').value='klein';if(el('karaokeCharacterBackground').value==='none')el('karaokeCharacterBackground').value='auto';renderReference();markDirty();el('karaokeReferenceStatus').textContent='Reference saved. It will guide newly generated scenes and the cover.';}catch(error){if(project?.id===id)el('karaokeReferenceStatus').textContent=error.message;}finally{referenceBusy=false;el('karaokeReferenceFile').value='';sync();}
  };
  el('karaokeReferenceRemove').onclick=async()=>{if(!project||!reference)return;const id=project.id;referenceBusy=true;sync();try{await api(`/api/audio/remixes/${id}/karaoke/reference`,{method:'DELETE'});if(project?.id!==id)return;reference=null;el('karaokeReferenceEnabled').checked=false;renderReference();markDirty();el('karaokeReferenceStatus').textContent='Reference removed from new exports.';}catch(error){el('karaokeReferenceStatus').textContent=error.message;}finally{referenceBusy=false;sync();}};
  el('karaokeUseFast').onclick=()=>{el('karaokeVideoModel').value=[...el('karaokeVideoModel').options].some(option=>option.value==='wan22-comfy-i2v')?'wan22-comfy-i2v':'wan22-fast';el('karaokeVideoModel').onchange?.();markDirty();message('Recommended karaoke animation selected. Review the storyboard, then generate a new sample. Saved scene images are reused.');};
  el('karaokeRefresh').onclick=load;
  document.querySelector('[data-music-tab=karaoke]').addEventListener('click',()=>{if(project&&!loading&&!active())void load();});
  el('karaokeOpenSeparate').onclick=()=>document.querySelector('[data-music-tab="separate"]').click();el('karaokeOpenLyrics').onclick=()=>document.querySelector('[data-music-tab="lyrics"]').click();
  el('karaokeLoadLyrics').onclick=()=>{if(dirty){el('karaokeReloadConfirm').showModal();return;}setTranscript();};
  el('karaokeReloadCancel').onclick=()=>el('karaokeReloadConfirm').close();el('karaokeReloadAccept').onclick=()=>{el('karaokeReloadConfirm').close();setTranscript();};
  el('karaokeAddLine').onclick=()=>{const start=cues.at(-1)?.end||0,end=Math.min(start+5,materials?.seconds||5);if(end<=start){message('The last line reaches the end of the song. Adjust its time before adding a line.',true);return;}cues.push({start,end,text:''});markDirty();renderCues();};
  for(const id of ['karaokeTitle','karaokeHeight','karaokeFps','karaokeOffset','karaokeStyle','karaokeWaveform','karaokeShowNext','karaokeWordTiming','karaokeLanguage','karaokeSceneCount','karaokeSceneModel','karaokeCharacterBackground','karaokeSceneStyle','karaokeSceneDirection','karaokeVideoModel','karaokeProtectFaces','karaokeMotion','karaokeCoverEnabled','karaokeCoverComposer','karaokeCoverPerformer','karaokeCoverSubtitle'])el(id).addEventListener('input',markDirty);
  function productionBody(stage){return {production_version:1,production_stage:stage,scene_playback:el('karaokePlayback').value,scene_edits:sceneEdits,sample_scene:Number(el('karaokeSampleScene').value||0),preview_start:Number(el('karaokePreviewStart').value||0),storyboard_job:productionStages.storyboard?.id||null,sample_job:productionStages.sample?.id||null,preview_job:productionStages.preview?.id||null,storyboard_approved:el('karaokeBoardApproved').checked,sample_approved:el('karaokeSampleApproved').checked,preview_approved:el('karaokePreviewApproved').checked,protect_faces:el('karaokeProtectFaces').checked,scene_video_model:el('karaokeVideoModel').value||'wan22-fast',scene_motion:el('karaokeMotion').value,reference_character:el('karaokeStyle').value==='dynamic'&&!!reference&&el('karaokeReferenceEnabled').checked,cover_enabled:el('karaokeCoverEnabled').checked,cover_composer:el('karaokeCoverComposer').value.trim(),cover_performer:el('karaokeCoverPerformer').value.trim(),cover_subtitle:el('karaokeCoverSubtitle').value.trim(),scene_style:el('karaokeSceneStyle').value,scene_direction:el('karaokeSceneDirection').value.trim(),character_background:el('karaokeCharacterBackground').value,show_next:el('karaokeShowNext').checked,word_timing:el('karaokeWordTiming').value,language:el('karaokeLanguage').value,scene_count:Number(el('karaokeSceneCount').value),scene_model:el('karaokeSceneModel').value,video_style:el('karaokeStyle').value,waveform:el('karaokeWaveform').checked,title:el('karaokeTitle').value.trim(),height:Number(el('karaokeHeight').value),fps:Number(el('karaokeFps').value),offset:Number(el('karaokeOffset').value),line_timing_estimated:estimatedLines,cues};}
  function compatibleProduction(settings){
    if(!settings)return false;if(settings.reference_version&&settings.reference_character&&settings.reference_version!==reference?.id+'.reference.jpg')return false;if(settings.video_version&&settings.video_style==='uploaded'&&settings.video_version!==backgroundVideo?.id+'.background.video')return false;const current=productionBody(settings.production_stage||'export');
    const omitted=new Set(['production_version','production_stage','sample_scene','preview_start','storyboard_job','sample_job','preview_job','storyboard_approved','sample_approved','preview_approved','line_timing_estimated']);
    const canonical=value=>JSON.stringify(value);
    for(const key of Object.keys(current)){
      if(omitted.has(key))continue;
      let actual=current[key],saved=settings[key];
      if(['scene_style','scene_model','scene_video_model'].includes(key)&&actual==='auto')continue;
      if(key==='cues')actual=splitCues(actual).map(cue=>({start:Math.round((cue.start+current.offset)*10000)/10000,end:Math.round((cue.end+current.offset)*10000)/10000,text:cue.text.normalize('NFC')}));
      if(key==='cues')saved=saved?.map(cue=>({start:Math.round(cue.start*10000)/10000,end:Math.round(cue.end*10000)/10000,text:cue.text.normalize('NFC')}));
      if(key==='scene_edits'){actual=[...actual].sort((a,b)=>a.index-b.index);saved=saved||[];}
      if(canonical(actual)!==canonical(saved))return false;
    }
    return true;
  }
  async function startProduction(stage,automatic=false){
    if(!project||active()||submitting||loading||workspaceBusy)return;if(stage==='export'&&!automatic&&el('karaokeCreate').disabled)return;if(automatic&&el('karaokeAutoCreate').disabled)return;const shortLines=splitCues(cues);if(shortLines.length!==cues.length){estimatedLines=true;cues=shortLines;renderCues();}const id=project.id,key=sourceKey,body={...productionBody(stage),...(automatic?{creation_mode:'automatic',scene_edits:[],storyboard_job:null,sample_job:null,preview_job:null,storyboard_approved:false,sample_approved:false,preview_approved:false}:{})};
    const signature=JSON.stringify({id,body}),requestKey=request?.signature===signature?request.key:newKey();request={signature,key:requestKey};pendingStage=stage;cancelIntent=false;cancelTargetKey=null;submitting=true;sync();message('Saving your karaoke export request…');
    try{const result=await api(`/api/audio/remixes/${id}/karaoke`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,request_key:requestKey})});if(project?.id!==id||sourceKey!==key)return;job=result.karaoke;request=null;dirty=false;renderJob();if(cancelIntent&&job.request_key===cancelTargetKey)await cancelGeneration();}
    catch(error){message(error.message,true);if(error.status&&error.status<500)request=null;}
    finally{submitting=false;pendingStage=null;emitState();sync();clearTimeout(timer);if(project?.id===id)timer=setTimeout(poll,3000);}
  }
  el('karaokeCreate').onclick=()=>startProduction('export');
  el('karaokeFullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await el('karaokePlayerFrame').requestFullscreen();}catch(_){message('Full screen is unavailable in this browser. You can download the TV MP4 instead.',true);}};
  player.addEventListener('dblclick',()=>el('karaokeFullscreen').click());
  el('karaokeOriginalVoice').onchange=()=>{
    if(!viewJob?.result)return;const token=++switchToken;switching||={time:player.currentTime||0,playing:!player.paused};const desired={...switching};player.pause();
    player.src=viewJob.result[el('karaokeOriginalVoice').checked?'on':'off'].url;el('karaokeDownloadVideo').href=player.src+'?download=1';
    player.addEventListener('loadedmetadata',()=>{if(token!==switchToken)return;player.currentTime=Math.min(desired.time,Math.max(0,player.duration-.05));switching=null;if(desired.playing)player.play().catch(()=>message('Voice changed. Press Play to continue.'));},{once:true});player.load();
  };
  document.addEventListener('song-workspace-state',event=>{workspaceBusy=event.detail.busy;sync();});
  document.addEventListener('song-project-new',()=>{
    if(!guideStarted)return;
    flow.reset();wizardStage=0;wizardSelected=true;allTools=false;goStep('source');
  });
  document.addEventListener('song-project-change',event=>{
    const previousProject=project,next=event.detail,key=next?next.id+':'+(next.tracks?.source?.file||next.tracks?.source?.url||''):'';project=next;
    if(key===sourceKey){sync();return;}sourceKey=key;flow.reset(!!next&&(!previousProject||previousProject.id===next.id));cancelIntent=false;cancelTargetKey=null;cancelBusy=false;productionStages={};sceneEdits=[];backgroundVideo=null;viewJob=null;finalJob=null;renderedBoardId=null;el('karaokeStoryboard').replaceChildren();el('karaokeSamplePlayer').removeAttribute('src');invalidateProduction();el('karaokePreviewStart').value='0';el('karaokePlayback').value='cycle';el('karaokeFps').value='24';wizardStage=null;wizardSelected=false;el('karaokeReviewed').checked=false;clearTimeout(timer);player.pause();player.removeAttribute('src');materials=null;reference=null;renderReference();job=null;cues=[];estimatedLines=false;dirty=false;request=null;previewId=null;switching=null;switchToken++;el('karaokeStyle').value='dynamic';el('karaokeMotion').value='animated';el('karaokeProtectFaces').checked=true;el('karaokeVideoModel').value='auto';el('karaokeWordTiming').value='aligned';el('karaokeLanguage').value=[...el('karaokeLanguage').options].some(option=>option.value===next?.arrangement?.language)?next.arrangement.language:'vi';el('karaokeSceneCount').value='6';el('karaokeSceneModel').value='auto';el('karaokeCharacterBackground').value='auto';el('karaokeSceneStyle').value='auto';el('karaokeSceneDirection').value='';el('karaokeCoverEnabled').checked=true;for(const id of ['karaokeCoverComposer','karaokeCoverPerformer','karaokeCoverSubtitle'])el(id).value='';updateSceneStyle();el('karaokeWaveform').checked=false;el('karaokeShowNext').checked=false;stylePreview();el('karaokeTitle').value=next?.name||'';el('karaokeOffset').value='0';el('karaokeTranscript').replaceChildren(new Option('No current transcript',''));renderCues();renderJob();if(next)void load();
  });
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&active())void poll();});
  document.dispatchEvent(new Event('song-project-request'));sync();
})();
