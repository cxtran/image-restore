(()=>{
  'use strict';const el=id=>document.getElementById(id),player=el('karaokePlayer');
  let project=null,sourceKey='',materials=null,job=null,cues=[],dirty=false,loading=false,submitting=false,workspaceBusy=false,timer,request=null,previewId=null,switching=null,switchToken=0,reference=null,referenceBusy=false;
  const sceneStyles=window.PhotokiaSceneStyles;for(const style of sceneStyles)el('karaokeSceneStyle').add(new Option(style.label,style.id));
  const updateSceneStyle=()=>{el('karaokeSceneStyleHelp').textContent=sceneStyles.find(style=>style.id===el('karaokeSceneStyle').value)?.tip||'';};el('karaokeSceneStyle').addEventListener('change',updateSceneStyle);updateSceneStyle();
  const splitCues=window.PhotokiaKaraokeLines.splitTimedCues;let estimatedLines=false;
  const newKey=()=>{const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;const hex=[...bytes].map(n=>n.toString(16).padStart(2,'0')).join('');return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;};
  for(const field of el('songPanel-karaoke').querySelectorAll('input,textarea,select'))field.setAttribute('form','karaokeExportForm');
  el('karaokeExportForm').onsubmit=event=>event.preventDefault();
  const active=()=>['pending','running'].includes(job?.state),message=(text,error=false)=>{el('karaokeStatus').textContent=text;el('karaokeStatus').dataset.error=String(error);};
  function emitState(){document.dispatchEvent(new CustomEvent('song-karaoke-state',{detail:{project_id:project?.id,active:active(),dirty}}));}
  async function api(url,options={}){const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),90000);try{const response=await fetch(url,{credentials:'include',cache:'no-store',...options,signal:controller.signal}),body=await response.json();if(!response.ok)throw Object.assign(new Error(body.message||'Karaoke export unavailable.'),{status:response.status});return body;}finally{clearTimeout(timeout);}}
  function sync(){
    const locked=!project||loading||submitting||workspaceBusy||referenceBusy||active();
    for(const input of el('songPanel-karaoke').querySelectorAll('input,textarea,select,button'))input.disabled=locked;
    el('karaokeRefresh').disabled=!project||loading||submitting||workspaceBusy;
    el('karaokeOpenSeparate').disabled=!project||submitting||workspaceBusy||active();el('karaokeOpenLyrics').disabled=!project||submitting||workspaceBusy||active();
    el('karaokeLoadLyrics').disabled=locked||!el('karaokeTranscript').value;
    el('karaokeCreate').disabled=locked||el('karaokeMotion').value==='animated'&&!el('karaokeVideoModel').value||!materials?.source_ready||!materials?.backing_ready||!cues.length;
    el('karaokeCreate').textContent=active()?'Exporting karaoke video…':'Create karaoke video';
    for(const option of el('karaokeSceneModel').options)option.disabled=!!reference&&el('karaokeReferenceEnabled').checked&&option.value!=='klein';
    el('karaokeReferenceRemove').disabled=locked||!reference;
    el('karaokeReferenceEnabled').disabled=locked||!reference;
    el('karaokeFullscreen').disabled=!job?.result;
    el('karaokeOriginalVoice').disabled=!job?.result||!job.source_matches_current;
    const progress=el('karaokeProgress'),detail=el('karaokeProgressDetails'),live=job?.progress_detail;progress.hidden=!job||job.state==='failed';if(job?.progress>0||job?.state==='done')progress.value=job.state==='done'?100:job.progress;else progress.value=0;detail.hidden=!job||job.state==='failed';detail.textContent=job?.state==='done'?'Complete · 100%':active()?`Approximate overall progress: ${job.progress||0}% · ${live?.label||'Waiting for the AI server'}${live?.stage_percent!=null?' · this stage '+Math.round(live.stage_percent)+'%':''}${live?.queue_position?' · queue position '+live.queue_position:''}`:'';progress.setAttribute('aria-valuetext',detail.textContent);
    el('karaokeReadiness').textContent=!project?'Save a project and upload a song first.':!materials?.source_ready?'Upload the original song first.':!materials.backing_ready?'Separate vocals first to prepare an instrumental backing.':`Song and instrumental ready · ${Math.round(materials.seconds)} seconds. Review the lyric timings, then export.`;
  }
  function stylePreview(){el('karaokeStylePreview').hidden=el('karaokeStyle').value!=='lounge';el('karaokeSceneOptions').hidden=el('karaokeStyle').value!=='dynamic';el('karaokeVideoOptions').hidden=el('karaokeMotion').value!=='animated';}
  el('karaokeStyle').addEventListener('change',stylePreview);
  el('karaokeMotion').addEventListener('change',()=>{stylePreview();sync();});
  function markDirty(){dirty=true;emitState();sync();}
  function renderCues(){
    const container=el('karaokeCues');container.replaceChildren();
    cues.forEach((cue,index)=>{
      const row=document.createElement('div');row.className='karaoke-cue';
      for(const [key,label]of [['start','Start · seconds'],['end','End · seconds']]){const wrapper=document.createElement('label');wrapper.textContent=label;const input=document.createElement('input');input.type='number';input.setAttribute('form','karaokeExportForm');input.min='0';input.step='.01';input.value=String(Math.round(cue[key]*1000)/1000);input.setAttribute('aria-label',`Line ${index+1} ${key} seconds`);input.oninput=()=>{cue[key]=Number(input.value);markDirty();};wrapper.append(input);row.append(wrapper);}
      const wrapper=document.createElement('label');wrapper.className='karaoke-cue-words';wrapper.textContent='Lyric line '+(index+1);const text=document.createElement('textarea');text.rows=2;text.setAttribute('form','karaokeExportForm');text.maxLength=500;text.value=cue.text;text.setAttribute('aria-label','Lyric line '+(index+1));text.oninput=()=>{cue.text=text.value;markDirty();};wrapper.append(text);row.append(wrapper);
      const remove=document.createElement('button');remove.type='button';remove.className='ghost';remove.textContent='×';remove.setAttribute('aria-label','Remove lyric line '+(index+1));remove.onclick=()=>{cues.splice(index,1);markDirty();renderCues();};row.append(remove);container.append(row);
    });sync();
  }
  function setTranscript(){
    const transcript=materials?.transcripts?.find(t=>t.id===el('karaokeTranscript').value);if(!transcript)return;
    cues=splitCues(transcript.cues);estimatedLines=transcript.line_timing_estimated||transcript.timing==='chunk';el('karaokeOffset').value='0';markDirty();renderCues();message(estimatedLines?'Loaded short karaoke lines with estimated timing. Review and refine the times before exporting.':'Loaded short lyric lines with phrase timestamps. Review them before exporting.');
  }
  function restoreSettings(settings){
    el('karaokeReferenceEnabled').checked=settings.reference_character===true;
    el('karaokeCoverEnabled').checked=settings.cover_enabled!==false;for(const [id,key]of [['karaokeCoverComposer','cover_composer'],['karaokeCoverPerformer','cover_performer'],['karaokeCoverSubtitle','cover_subtitle']])el(id).value=settings[key]||'';
    const offset=Number(settings.offset)||0;el('karaokeStyle').value=settings.video_style||'dynamic';el('karaokeMotion').value=settings.scene_motion||'still';el('karaokeProtectFaces').checked=settings.protect_faces!==false;el('karaokeVideoModel').value=settings.scene_video_model||'wan22-5b';el('karaokeWaveform').checked=settings.waveform===true;el('karaokeShowNext').checked=settings.show_next===true;el('karaokeWordTiming').value=settings.word_timing==='line'?'line':'aligned';el('karaokeLanguage').value=settings.language||'vi';el('karaokeSceneCount').value=String(settings.scene_count||6);el('karaokeSceneModel').value=settings.scene_model||'klein';el('karaokeCharacterBackground').value=settings.character_background||'auto';el('karaokeSceneStyle').value=settings.scene_style||'cinematic';el('karaokeSceneDirection').value=settings.scene_direction||'';updateSceneStyle();stylePreview();el('karaokeTitle').value=settings.title||project.name;el('karaokeHeight').value=String(settings.height);el('karaokeFps').value=String(settings.fps);el('karaokeOffset').value=String(offset);
    const shortLines=splitCues(settings.cues);estimatedLines=!!settings.line_timing_estimated||shortLines.length!==settings.cues.length;cues=shortLines.map(cue=>({...cue,start:cue.start-offset,end:cue.end-offset}));renderCues();
  }
  function renderJob(){
    player.classList.toggle('karaoke-fill-frame',job?.settings?.waveform!==true);
    const stale=job&&!job.source_matches_current;el('karaokeResults').hidden=!job?.result||stale;
    if(stale)message('This export belongs to the previous song. Create a new version for the current upload.');
    else if(job?.state==='failed')message(job.error||'Karaoke export failed.',true);
    else if(active())message(job.state==='pending'?'Waiting to render your karaoke video…':`${job.progress_detail?.label||'Generating your karaoke video'} · approximately ${job.progress||0}%`);
    else if(job?.state==='done'&&job.alignment?.method==='supplied-line-timing')message('Karaoke video ready with approximate line-only captions. Word alignment was unreliable, so word highlighting is off. Review the extracted lyrics and line times for better synchronization.');
    else if(job?.state==='done'&&job.alignment?.review_lines?.length)message(`Karaoke video ready. ${job.alignment.review_lines.length} lyric lines contain uncertain words. Those words have no spotlight. Download the word timing report to review them.`);
    else if(job?.state==='done')message(job.alignment?.review_words?`Karaoke video ready. ${job.alignment.review_words} uncertain words have no spotlight; review the lyrics or download the word timing report.`:'Karaoke video ready. Preview the lyrics and switch the original voice on or off.');
    for(const [kind,id]of [['off','karaokeDownloadOff'],['on','karaokeDownloadOn'],['switchable','karaokeDownloadSwitchable'],['lyrics','karaokeDownloadLyrics'],['timing','karaokeDownloadTiming'],['storyboard','karaokeDownloadStoryboard'],['brief','karaokeDownloadBrief'],['playback','karaokeDownloadPlayback'],['cover','karaokeDownloadCover']]){const url=job?.result?.[kind]?.url,link=el(id);link.hidden=!url;if(url)link.href=url+'?download=1';else link.removeAttribute('href');}
    const download=el('karaokeDownloadVideo'),downloadUrl=job?.result?.[el('karaokeOriginalVoice').checked?'on':'off']?.url;download.hidden=!downloadUrl;if(downloadUrl)download.href=downloadUrl+'?download=1';else download.removeAttribute('href');
    if(job?.result&&!stale&&previewId!==job.id){player.pause();previewId=job.id;switching=null;switchToken++;el('karaokeOriginalVoice').checked=false;player.src=job.result.off.url;el('karaokeDownloadVideo').href=job.result.off.url+'?download=1';}
    else if(!job?.result||stale){player.pause();player.removeAttribute('src');previewId=null;switching=null;switchToken++;}
    emitState();sync();
  }
  async function poll(){
    if(!project)return;const id=project.id,key=sourceKey;
    try{const data=await api(`/api/audio/remixes/${id}/karaoke`);if(project?.id!==id||sourceKey!==key)return;job=data.karaoke;if(job?.request_key===request?.key)request=null;renderJob();}catch(error){if(project?.id===id)message(error.message,true);}
    finally{clearTimeout(timer);if(project?.id===id&&active())timer=setTimeout(poll,3000);}
  }
  async function load(){
    if(!project||loading)return;const id=project.id,key=sourceKey;loading=true;sync();
    try{
      const [prepared,status,videoModels]=await Promise.all([api(`/api/audio/remixes/${id}/karaoke/prepare`),api(`/api/audio/remixes/${id}/karaoke`),api('/api/videos/models').catch(()=>null)]);if(project?.id!==id||sourceKey!==key)return;
      if(Array.isArray(videoModels)){const selected=el('karaokeVideoModel').value||status.karaoke?.settings?.scene_video_model||'wan22-5b',available=videoModels.filter(m=>['wan22-5b','wan21-photo'].includes(m.id));el('karaokeVideoModel').replaceChildren(...available.map(m=>new Option(m.name+(m.id==='wan22-5b'?' · balanced':' · larger, slower'),m.id)));if(available.some(m=>m.id===selected))el('karaokeVideoModel').value=selected;el('karaokeVideoModelHelp').textContent=available.length?'Models use your planned scene image and character guidance. Larger models may improve detail but do not guarantee greater accuracy.':'No compatible video models are currently installed. Choose still-image scenes.';}
      materials=prepared;reference=prepared.character_reference||null;renderReference();job=status.karaoke;const selected=el('karaokeTranscript').value;el('karaokeTranscript').replaceChildren(new Option('Choose a current transcript…',''));
      const names={'whisper-medium':'Whisper Medium','vietlyrics-large-v2':'VietLyrics Large v2','qwen3-asr-1.7b':'Qwen3-ASR 1.7B'};
      for(const t of materials.transcripts||[])el('karaokeTranscript').add(new Option(`${names[t.model]||t.model} · ${t.timing==='chunk'?'audio windows':'phrase times'} · ${t.language||'unknown'}${t.valid_timing===false?' · review timings':''}${t.reviewed?' · reviewed project words':''}`,t.id));
      el('karaokeTranscript').value=(materials.transcripts||[]).some(t=>t.id===selected)?selected:materials.transcripts?.[0]?.id||'';
      if(!dirty&&!cues.length){if(job?.source_matches_current&&job.settings?.cues?.length)restoreSettings(job.settings);else{const t=(materials.transcripts||[]).find(t=>t.id===el('karaokeTranscript').value);if(t){cues=splitCues(t.cues);estimatedLines=t.line_timing_estimated||t.timing==='chunk';renderCues();}}}
      renderJob();if(!job)message(cues.length?'Timed lyrics loaded. Review them before creating the video.':'Extract timed lyrics, or add and time your own lyric lines.');
    }catch(error){if(project?.id===id)message(error.message,true);}
    finally{loading=false;sync();clearTimeout(timer);if(project?.id===id&&active())timer=setTimeout(poll,3000);else if(project&&sourceKey!==key)void load();}
  }
  function renderReference(){el('karaokeReferencePreview').hidden=!reference;if(reference)el('karaokeReferenceImage').src=reference.url;else el('karaokeReferenceImage').removeAttribute('src');}
  el('karaokeCharacterBackground').addEventListener('change',()=>{if(el('karaokeCharacterBackground').value==='none')el('karaokeReferenceEnabled').checked=false;sync();});
  el('karaokeReferenceEnabled').addEventListener('change',()=>{if(reference&&el('karaokeReferenceEnabled').checked){el('karaokeSceneModel').value='klein';if(el('karaokeCharacterBackground').value==='none')el('karaokeCharacterBackground').value='auto';}markDirty();});
  el('karaokeReferenceFile').onchange=async()=>{
    const file=el('karaokeReferenceFile').files[0];if(!project||!file)return;const id=project.id,key=sourceKey;
    if(file.size>8*1024*1024){el('karaokeReferenceStatus').textContent='Choose an image up to 8 MB.';el('karaokeReferenceFile').value='';return;}
    referenceBusy=true;sync();el('karaokeReferenceStatus').textContent='Uploading character reference…';
    try{const form=new FormData();form.append('image',file);const result=await api(`/api/audio/remixes/${id}/karaoke/reference`,{method:'POST',body:form});if(project?.id!==id||sourceKey!==key)return;reference=result.character_reference;el('karaokeReferenceEnabled').checked=true;el('karaokeSceneModel').value='klein';if(el('karaokeCharacterBackground').value==='none')el('karaokeCharacterBackground').value='auto';renderReference();markDirty();el('karaokeReferenceStatus').textContent='Reference saved. It will guide newly generated scenes and the cover.';}catch(error){if(project?.id===id)el('karaokeReferenceStatus').textContent=error.message;}finally{referenceBusy=false;el('karaokeReferenceFile').value='';sync();}
  };
  el('karaokeReferenceRemove').onclick=async()=>{if(!project||!reference)return;const id=project.id;referenceBusy=true;sync();try{await api(`/api/audio/remixes/${id}/karaoke/reference`,{method:'DELETE'});if(project?.id!==id)return;reference=null;el('karaokeReferenceEnabled').checked=false;renderReference();markDirty();el('karaokeReferenceStatus').textContent='Reference removed from new exports.';}catch(error){el('karaokeReferenceStatus').textContent=error.message;}finally{referenceBusy=false;sync();}};
  el('karaokeRefresh').onclick=load;
  document.querySelector('[data-music-tab=karaoke]').addEventListener('click',()=>{if(project&&!loading&&!active())void load();});
  el('karaokeOpenSeparate').onclick=()=>document.querySelector('[data-music-tab="separate"]').click();el('karaokeOpenLyrics').onclick=()=>document.querySelector('[data-music-tab="lyrics"]').click();
  el('karaokeLoadLyrics').onclick=()=>{if(dirty){el('karaokeReloadConfirm').showModal();return;}setTranscript();};
  el('karaokeReloadCancel').onclick=()=>el('karaokeReloadConfirm').close();el('karaokeReloadAccept').onclick=()=>{el('karaokeReloadConfirm').close();setTranscript();};
  el('karaokeAddLine').onclick=()=>{const start=cues.at(-1)?.end||0,end=Math.min(start+5,materials?.seconds||5);if(end<=start){message('The last line reaches the end of the song. Adjust its time before adding a line.',true);return;}cues.push({start,end,text:''});markDirty();renderCues();};
  for(const id of ['karaokeTitle','karaokeHeight','karaokeFps','karaokeOffset','karaokeStyle','karaokeWaveform','karaokeShowNext','karaokeWordTiming','karaokeLanguage','karaokeSceneCount','karaokeSceneModel','karaokeCharacterBackground','karaokeSceneStyle','karaokeSceneDirection','karaokeVideoModel','karaokeProtectFaces','karaokeMotion','karaokeCoverEnabled','karaokeCoverComposer','karaokeCoverPerformer','karaokeCoverSubtitle'])el(id).addEventListener('input',markDirty);
  el('karaokeCreate').onclick=async()=>{
    if(el('karaokeCreate').disabled)return;const shortLines=splitCues(cues);if(shortLines.length!==cues.length){estimatedLines=true;cues=shortLines;renderCues();}const id=project.id,key=sourceKey,body={protect_faces:el('karaokeProtectFaces').checked,scene_video_model:el('karaokeVideoModel').value||'wan22-5b',scene_motion:el('karaokeMotion').value,reference_character:el('karaokeStyle').value==='dynamic'&&!!reference&&el('karaokeReferenceEnabled').checked,cover_enabled:el('karaokeCoverEnabled').checked,cover_composer:el('karaokeCoverComposer').value.trim(),cover_performer:el('karaokeCoverPerformer').value.trim(),cover_subtitle:el('karaokeCoverSubtitle').value.trim(),scene_style:el('karaokeSceneStyle').value,scene_direction:el('karaokeSceneDirection').value.trim(),character_background:el('karaokeCharacterBackground').value,show_next:el('karaokeShowNext').checked,word_timing:el('karaokeWordTiming').value,language:el('karaokeLanguage').value,scene_count:Number(el('karaokeSceneCount').value),scene_model:el('karaokeSceneModel').value,video_style:el('karaokeStyle').value,waveform:el('karaokeWaveform').checked,title:el('karaokeTitle').value.trim(),height:Number(el('karaokeHeight').value),fps:Number(el('karaokeFps').value),offset:Number(el('karaokeOffset').value),line_timing_estimated:estimatedLines,cues};
    const signature=JSON.stringify({id,body}),requestKey=request?.signature===signature?request.key:newKey();request={signature,key:requestKey};submitting=true;sync();message('Saving your karaoke export request…');
    try{const result=await api(`/api/audio/remixes/${id}/karaoke`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,request_key:requestKey})});if(project?.id!==id||sourceKey!==key)return;job=result.karaoke;request=null;dirty=false;renderJob();}
    catch(error){message(error.message,true);if(error.status&&error.status<500)request=null;}
    finally{submitting=false;emitState();sync();clearTimeout(timer);if(project?.id===id)timer=setTimeout(poll,3000);}
  };
  el('karaokeFullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await el('karaokePlayerFrame').requestFullscreen();}catch(_){message('Full screen is unavailable in this browser. You can download the TV MP4 instead.',true);}};
  player.addEventListener('dblclick',()=>el('karaokeFullscreen').click());
  el('karaokeOriginalVoice').onchange=()=>{
    if(!job?.result)return;const token=++switchToken;switching||={time:player.currentTime||0,playing:!player.paused};const desired={...switching};player.pause();
    player.src=job.result[el('karaokeOriginalVoice').checked?'on':'off'].url;el('karaokeDownloadVideo').href=player.src+'?download=1';
    player.addEventListener('loadedmetadata',()=>{if(token!==switchToken)return;player.currentTime=Math.min(desired.time,Math.max(0,player.duration-.05));switching=null;if(desired.playing)player.play().catch(()=>message('Voice changed. Press Play to continue.'));},{once:true});player.load();
  };
  document.addEventListener('song-workspace-state',event=>{workspaceBusy=event.detail.busy;sync();});
  document.addEventListener('song-project-change',event=>{
    const next=event.detail,key=next?next.id+':'+(next.tracks?.source?.file||next.tracks?.source?.url||''):'';project=next;
    if(key===sourceKey){sync();return;}sourceKey=key;clearTimeout(timer);player.pause();player.removeAttribute('src');materials=null;reference=null;renderReference();job=null;cues=[];estimatedLines=false;dirty=false;request=null;previewId=null;switching=null;switchToken++;el('karaokeStyle').value='dynamic';el('karaokeMotion').value='still';el('karaokeProtectFaces').checked=true;el('karaokeVideoModel').value='wan22-5b';el('karaokeWordTiming').value='aligned';el('karaokeLanguage').value=[...el('karaokeLanguage').options].some(option=>option.value===next?.arrangement?.language)?next.arrangement.language:'vi';el('karaokeSceneCount').value='6';el('karaokeSceneModel').value='klein';el('karaokeCharacterBackground').value='auto';el('karaokeSceneStyle').value='cinematic';el('karaokeSceneDirection').value='';el('karaokeCoverEnabled').checked=true;for(const id of ['karaokeCoverComposer','karaokeCoverPerformer','karaokeCoverSubtitle'])el(id).value='';updateSceneStyle();el('karaokeWaveform').checked=false;el('karaokeShowNext').checked=false;stylePreview();el('karaokeTitle').value=next?.name||'';el('karaokeOffset').value='0';el('karaokeTranscript').replaceChildren(new Option('No current transcript',''));renderCues();renderJob();if(next)void load();
  });
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&active())void poll();});
  document.dispatchEvent(new Event('song-project-request'));sync();
})();
