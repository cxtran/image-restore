(()=>{
  'use strict';const el=id=>document.getElementById(id);let projects=[],current=null,busy=false,dirty=false,ready=false;
  const projectWorkspace=location.hash==='#karaoke'?'karaoke':'covers';
  let transcription=null,transcribing=false,transcriptionTimer,transcriptionLoading=false,uncertainExtraction=null,previousLyrics=null;
  let transcriptionContext=0,transcriptionRequest=0;
  let transcriptionModelKey=null;
  const transcriptionNames={'whisper-medium':'Whisper Medium','vietlyrics-large-v2':'VietLyrics Large v2','qwen3-asr-1.7b':'Qwen3-ASR 1.7B'};
  let separation=null,separating=false,separationTimer,separationLoading=false,uncertainSeparation=null;
  let activeArrangementProject=null;
  let arrangement=null,arranging=false,arrangementTimer,arrangementLoading=false,uncertainArrangement=null;
  let previousTemplateBrief=null,lastTemplatePrompt=null;
  let arrangementElapsedTimer,arrangementConfirmation=null;
  const instruments=window.PhotokiaAudioInstruments,musical=window.PhotokiaMusicSettings;
  const chosenInstruments=()=>[...document.querySelectorAll('#remixInstrumentChoices input:checked')].map(input=>input.value);
  for(const group of instruments.groups){
    const fieldset=document.createElement('fieldset');fieldset.className='remix-instrument-group';const legend=document.createElement('legend');legend.textContent=group.name;fieldset.append(legend);
    for(const [value,name]of group.items){const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.name='remixInstrument';input.value=value;label.append(input,document.createTextNode(name));fieldset.append(label);}
    el('remixInstrumentChoices').append(fieldset);
  }
  let voiceSamples=[],voicesLoading=false,uploadingSlot=null,karaokeBusy=false,karaokeDirty=false;
  let vocalReferenceContext=null,savingVocalReference=false;
  const trackMessages=new Map();
  let downloadedSongs=[],downloadsLoading=false;
  const coverVoices=window.PhotokiaCoverVoices;
  let previousLyricsLanguage=null;
  let arrangementModels=null,arrangementModelsLoading=false,arrangementModelsError=false;
  async function loadArrangementModels(){
    if(arrangementModelsLoading)return;arrangementModelsLoading=true;arrangementModelsError=false;sync();
    try{const data=await api('/api/audio/remixes/arrangement-models');if(!Array.isArray(data.models))throw new Error('Invalid cover engine inventory');arrangementModels=data.models;for(const option of el('remixArrangementModel').options)option.disabled=!arrangementModels.some(model=>model.id===option.value);}
    catch(_){arrangementModelsError=true;}finally{arrangementModelsLoading=false;sync();}
  }
  for(const [code,name]of Object.entries(coverVoices.languages))el('remixCoverLanguage').add(new Option(name,code));
  const arrangementTemplates=window.PhotokiaMusicTemplates.styles;
  const templateDirection=template=>template.prompt;
  const slots={source:['Original song','The full song. Upload now or come back later.'],vocals:['Original vocals · optional','An isolated vocal performance, if you already have it.'],melody:['Melody stem · optional','The existing instrumental melody you want to retain.'],backing:['Backing track · optional','An existing accompaniment or arrangement reference.']};
  const emitProject=()=>document.dispatchEvent(new CustomEvent('song-project-change',{detail:current}));
  document.addEventListener('song-project-request',emitProject);
  document.addEventListener('song-karaoke-state',event=>{if(event.detail.project_id!==current?.id)return;const changed=karaokeBusy!==event.detail.active||karaokeDirty!==event.detail.dirty;karaokeBusy=event.detail.active;karaokeDirty=event.detail.dirty;if(changed)sync();});
  const status=(message,error=false)=>{el('remixStatus').textContent=message;el('remixStatus').dataset.error=String(error);};
  async function api(url,options={}){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),90000);try{const res=await fetch(url,{credentials:'include',cache:'no-store',...options,signal:controller.signal});const data=await res.json();if(!res.ok)throw Object.assign(new Error(data.message||'Workspace unavailable.'),{status:res.status,active_arrangement:data.active_arrangement,active_project:data.active_project});return data;}catch(error){if(controller.signal.aborted)throw new Error('The request timed out. Refresh the project list to check whether it finished.');throw error;}finally{clearTimeout(timer);}}
  function instrumentSettingsForSave(){
    const instrument_mode=el('remixInstrumentMode').value,instruments=chosenInstruments();
    if(el('remixArrangementMode').value==='voice-only'&&instrument_mode==='custom'&&(!instruments.length||instruments.length>8))return {instrument_mode:current?.instrument_mode||'style',instruments:current?.instruments||[]};
    return {instrument_mode,instruments};
  }
  const payload=()=>({workspace:projectWorkspace,name:el('remixName').value.trim(),brief:musical.compose(el('remixStylePrompt').value,el('remixBrief').value,el('remixInstrumentMode').value,chosenInstruments()),style_prompt:el('remixStylePrompt').value.trim(),content:el('remixBrief').value.trim(),style_id:el('remixArrangementTemplate').value,...instrumentSettingsForSave(),lyrics:el('remixLyrics').value,preserve_lyrics:true,arrangement:arrangementSettings()});
  const json=(url,method,body)=>api(url,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  function sync(){
    const sourceBusy=busy||!ready||transcribing||separating||arranging||karaokeBusy;
    for(const id of ['remixDownloadedSong','remixDownloadedSearch','remixRefreshDownloaded'])el(id).disabled=sourceBusy||downloadsLoading;
    el('remixUseDownloaded').disabled=sourceBusy||downloadsLoading||!el('remixDownloadedSong').value;
    for(const button of el('remixDownloadedList').querySelectorAll('button'))button.disabled=sourceBusy||downloadsLoading;
    window.PhotokiaActivity?.set('song-save',{active:busy,label:uploadingSlot?'Uploading '+uploadingSlot+' audio':'Saving song project',percent:null});
    for(const [id,label,isActive,job,progressId]of [['song-separate','Separating vocals',separating,separation,'remixSeparationProgress'],['song-lyrics','Extracting lyrics',transcribing,transcription,'remixTranscriptionProgress'],['song-arrange','Creating cover or arrangement',arranging,arrangement,'remixArrangementProgress']])window.PhotokiaActivity?.set(id,{active:isActive,label:id==='song-arrange'?(job?.progress_label||label):label,detail:job?.status||'Waiting for the AI server',percent:id==='song-arrange'?(Number.isFinite(job?.progress)&&['generation','transfer'].includes(job?.progress_scope)?job.progress:null):job?.progress>0?job.progress:null,percentScope:id==='song-arrange'?(job?.progress_scope==='generation'?'this section':job?.progress_scope==='transfer'?'this file':null):null,estimated:id!=='song-arrange',progressId});
    for(const node of document.querySelectorAll('#remixForm input,#remixForm textarea,#remixForm button,#remixProjects,#remixNew,#remixConsent,.remix-track input,.remix-track button'))node.disabled=busy||!ready||((transcribing||separating||arranging||karaokeBusy)&&(node.matches('.remix-track input,.remix-track button')||node.id==='remixRemove'));el('remixRemove').hidden=!current;el('remixSave').textContent=busy?'Saving…':'Save project';
    const processing=arranging?'cover or arrangement':separating?'vocal separation':transcribing?'lyrics extraction':karaokeBusy?'karaoke export':null;
    for(const card of document.querySelectorAll('.remix-track[data-slot]')){
      const slot=card.dataset.slot,button=card.querySelector('button'),feedback=card.querySelector('.remix-upload-status'),message=trackMessages.get(slot);
      button.textContent=uploadingSlot===slot?'Uploading…':processing?'Wait for processing':current?.tracks?.[slot]?'Replace track':'Upload track';
      button.title=processing?'Wait for the current '+processing+' to finish before replacing audio.':'';
      if(feedback){feedback.textContent=processing?'A '+processing+' job is running. Track replacement is available when it finishes.':message?.message||'';feedback.dataset.error=String(!processing&&!!message?.error);}
    }
    const voiceOnlyMode=el('remixArrangementMode').value==='voice-only';
    const stemsReady=(voiceOnlyMode?current?.tracks?.backing:current?.tracks?.vocals&&current?.tracks?.backing)||separation?.state==='done'&&separation.source_matches_current;
    el('remixArrange').disabled=busy||!ready||arranging||!current?.tracks?.source||(el('remixArrangementMode').value!=='cover'&&!stemsReady);el('remixArrange').textContent=arranging?'Creating your version…':voiceOnlyMode?'Change voice only':el('remixArrangementMode').value==='cover'?'Change voice + arrangement':'Change arrangement only';
    for(const id of ['remixArrangementModel','remixCoverLanguage','remixVoiceChoice','remixArrangementMode','remixArrangementChange','remixArrangementCleanup','remixArrangementVocalDb','remixArrangementBackingDb'])el(id).disabled=busy||!ready||arranging;
    const customInstruments=el('remixInstrumentMode').value==='custom',instrumentCount=chosenInstruments().length;
    const invalidInstruments=!voiceOnlyMode&&customInstruments&&(instrumentCount===0||instrumentCount>8);
    el('remixInstrumentMode').setCustomValidity(invalidInstruments?'Choose 1–8 instruments or Follow style.':'');
    el('remixInstrumentMode').disabled=busy||!ready||arranging;el('remixStylePrompt').disabled=busy||!ready||arranging;el('remixInstrumentChoices').hidden=!customInstruments;
    el('remixInstrumentSummary').textContent=customInstruments?`${instrumentCount} selected`:'Follow style';
    for(const input of el('remixInstrumentChoices').querySelectorAll('input'))input.disabled=busy||!ready||arranging||!customInstruments||(instrumentCount>=8&&!input.checked);
    if(invalidInstruments)el('remixArrange').disabled=true;
    const sourceSeconds=Number(current?.tracks?.source?.seconds);
    el('remixSourceSettings').textContent=Number.isFinite(sourceSeconds)&&sourceSeconds>0?`Source length: ${Math.floor(Math.round(sourceSeconds)/60)}:${String(Math.round(sourceSeconds)%60).padStart(2,'0')} · Tempo: follow source · Key: follow source`:'Upload a song to use its duration, tempo and key.';
    const selectedEngine=el('remixArrangementModel').value,engine=arrangementModels?.find(model=>model.id===selectedEngine);
    el('remixArrangementModelRefresh').disabled=busy||!ready||arranging||arrangementModelsLoading;
    el('remixArrangementModelHelp').textContent=arrangementModelsLoading?'Checking installed cover engines…':arrangementModelsError?'Could not refresh cover engines. Try Refresh engines before selecting an XL model.':engine?engine.description:arrangementModels?'This saved engine is unavailable. Choose an installed engine or refresh after installation.':'Checking installed cover engines…';
    if(arrangementModelsLoading||arrangementModels&&!engine||!arrangementModels&&selectedEngine!=='ace-step-1.5')el('remixArrange').disabled=true;
    const mode=el('remixArrangementMode').value, voiceOnly=mode==='voice-only', cover=mode!=='accompaniment';
    el('remixModeTitle').textContent=voiceOnly?'Voice only':cover?'Voice + arrangement':'Arrangement only';
    el('remixModeChanges').textContent=voiceOnly?'Change: a new AI vocal in your chosen voice.':cover?'Change: a new vocal performance and new instrumental arrangement.':'Change: new instruments, texture and accompaniment.';
    el('remixModeKeeps').textContent=voiceOnly?'Keep: the current instrumental recording.':cover?'Follow: the source melody, lyrics and structure. Both audio parts are recreated.':'Keep: the original vocal recording and its timing.';
    el('remixModeNeeds').textContent=voiceOnly?'Needs a chosen voice, reviewed lyrics and a matching instrumental. Separate vocals first if you do not have an instrumental. Vocal phrasing can vary; this is not an exact voice clone.':cover?'Choose a voice or Automatic, review the lyrics, and set the arrangement style. No separated stems needed.':'Needs matching vocal and instrumental stems. Voice selection is not used.';
    el('remixArrangementTemplate').closest('section').hidden=voiceOnly;
    el('remixInstruments').hidden=voiceOnly;
    el('remixArrangementDirection').hidden=voiceOnly;
    el('remixArrangementStrength').hidden=voiceOnly;
    el('remixSourceSettings').nextElementSibling.textContent=voiceOnly?'The source recording guides the new vocal. The current instrumental stays in the final mix. No arrangement style is applied.':'Length follows the uploaded song. Tempo and key follow the source performance, including changes within the song. Style changes affect accompaniment rhythm and texture without transposing, rewriting or shortening your source lyrics.';
    if(voiceOnly&&el('remixVoiceChoice').value==='auto'){el('remixArrange').disabled=true;el('remixVoiceHelp').textContent='Choose an AI voice style or a saved reference for voice-only mode. Automatic does not explicitly change the voice.';}
    el('remixGuidanceMelody').textContent=cover?'Guided by the source recording.':'Uses the original vocal performance and timing.';
    el('remixGuidanceWords').textContent=cover?'Guided by your supplied project lyrics.':'Keeps the words in the original vocal recording.';
    el('remixGuidanceNote').hidden=!cover;
    el('remixArrangeSeparate').hidden=mode==='cover'||!!stemsReady;
    el('remixCoverVoice').hidden=!cover;
    const timing=arrangement?.settings?.lyrics_timing,notice=el('remixLyricTimingNotice');
    notice.hidden=!cover||!timing;
    notice.textContent=timing==='transcript-windows'?'This version uses transcript audio-window timing. Word and phrase timing within each window is approximate.':timing==='transcript-segments'?'This version follows the transcript phrase timings. Keep phrase line breaks when correcting lyrics.':timing==='estimated-lines'?'These lyrics have no matching transcript timing. Phrase placement is estimated; use extracted lyrics from the current song for better timing.':'';

    el('remixVoiceUpload').disabled=busy||!ready||arranging||voicesLoading;el('remixVoiceRefresh').disabled=busy||!ready||arranging||voicesLoading;
    const selectedReference=coverVoices.referenceId(el('remixVoiceChoice').value);
    if(cover&&(voicesLoading||selectedReference&&!voiceSamples.some(sample=>sample.id===selectedReference)))el('remixArrange').disabled=true;
    el('remixCoverHelp').hidden=!cover||voiceOnly;el('remixAccompanimentHelp').hidden=cover;
    el('remixArrangementCleanup').closest('label').hidden=cover;el('remixArrangementCleanupHelp').hidden=cover;
    el('remixArrangementVocalDb').closest('details').hidden=mode==='cover';
    const template=arrangementTemplates.find(item=>item.id===el('remixArrangementTemplate').value);
    el('remixArrangementTemplate').disabled=busy||!ready||arranging;
    el('remixTemplatePreview').textContent=template?(template.hint.replace('Suggests 70 BPM in Automatic mode; manual tempo overrides are preserved.','Source tempo is retained for covers and arrangements.')+(template.id==='bolero'?' For a clearer style change, choose Bold; chord and phrasing drift are more likely.':'')):'';el('remixTemplatePreview').hidden=!template;
    el('remixUndoTemplate').hidden=previousTemplateBrief===null;el('remixUndoTemplate').disabled=busy||!ready||arranging;
    el('remixSaveVocalReference').disabled=busy||!ready||voicesLoading||arranging||separating||separation?.state!=='done'||!separation?.source_matches_current||Number(current?.tracks?.source?.seconds)<3;
    el('remixSaveVocalReference').title=Number(current?.tracks?.source?.seconds)<3?'Voice references need at least 3 seconds of audio.':'Save a 3–60 second excerpt to your voice library.';
    el('remixSeparationModel').disabled=busy||!ready||separating;
    el('remixSeparationModelsRefresh').disabled=busy||!ready||separating;
    el('remixSeparate').disabled=busy||!ready||separating||!current?.tracks?.source||!!el('remixSeparationModel').selectedOptions[0]?.disabled;
    el('remixSeparate').textContent=separating?'Separating audio...':'Separate vocals';
    for(const id of ['remixUseVocals','remixUseInstrumental'])el(id).disabled=busy||transcribing||separating||arranging||karaokeBusy||separation?.state!=='done'||!separation?.source_matches_current;
    el('remixExtract').disabled=busy||!ready||transcribing||!current?.tracks?.source&&!current?.tracks?.vocals;
    el('remixExtract').textContent=transcribing?'Extracting lyrics…':'✨ Extract lyrics';
    const model=el('remixTranscriptionModel').value;
    el('remixTranscriptionModel').disabled=transcribing||busy||!ready;
    el('remixTranscriptionSource').disabled=transcribing||busy;el('remixTranscriptionLanguage').disabled=transcribing||busy||model==='vietlyrics-large-v2';
    el('remixTranscriptionModelHelp').textContent=model==='vietlyrics-large-v2'?'Specialized for Vietnamese song lyrics. Try Original song first; compare the vocal stem if needed.':model==='qwen3-asr-1.7b'?'Multilingual speech and singing recognition. Timestamps show approximate 30-second audio windows, not word timing.':'The current multilingual Whisper model. Background music and unclear singing can reduce accuracy.';
    el('remixUseLyrics').disabled=transcribing||transcription?.state!=='done'||!transcription?.source_matches_current;document.dispatchEvent(new CustomEvent('song-workspace-state',{detail:{busy:busy||transcribing||separating||arranging}}));}
  function renderList(){el('remixProjects').replaceChildren(new Option('New project',''));for(const p of projects)el('remixProjects').add(new Option(p.name,p.id));el('remixProjects').value=current?.id||'';}
  function trackStatus(slot,message,error=false){
    trackMessages.set(slot,{message,error});
    const node=document.querySelector(`[data-slot="${slot}"] .remix-upload-status`);
    if(node){node.textContent=message;node.dataset.error=String(error);}
    status(message,error);
  }
  function renderTracks(){
    const box=el('remixTracks'),stems=el('remixStemTracks');for(const container of [box,stems]){container.querySelectorAll('audio').forEach(audio=>audio.pause());container.replaceChildren();}
    for(const [slot,[title,hint]]of Object.entries(slots)){
      const track=current?.tracks?.[slot],card=document.createElement('div');card.className='remix-track';card.dataset.slot=slot;
      const heading=document.createElement('h3');heading.textContent=title;const help=document.createElement('p');help.textContent=track?`${track.name} · ${Math.round(track.seconds)} seconds`:hint;card.append(heading,help);
      if(track){const player=document.createElement('audio');player.controls=true;player.preload='none';player.src=track.url;player.setAttribute('aria-label',title);card.append(player);}
      const input=document.createElement('input');input.type='file';input.accept='.wav,.mp3,.m4a,.ogg,.flac';input.setAttribute('aria-label','Choose '+title);const button=document.createElement('button');button.type='button';button.className='ghost';button.textContent=track?'Replace track':'Upload track';button.onclick=()=>upload(slot,input);
      const feedback=document.createElement('p');feedback.className='remix-upload-status';feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');
      const message=trackMessages.get(slot);feedback.textContent=message?.message||'';feedback.dataset.error=String(message?.error||false);
      input.onchange=()=>{const selected=input.files[0];trackStatus(slot,selected?`Selected: ${selected.name}. Click ${track?'Replace track':'Upload track'} to upload it.`:'Choose an audio file to upload.');};
      card.append(input,button,feedback);(slot==='source'?box:stems).append(card);
    }
    const count=['vocals','melody','backing'].filter(slot=>current?.tracks?.[slot]).length;el('remixStemCount').textContent=count?`${count} saved`:'optional';
    el('remixReadiness').textContent=!current?.tracks?.source?(current?'Project saved. Upload a song to use these tools.':'Name and save your project to get started.'):`Source ready${count?` · ${count} saved stem${count===1?'':'s'}`:''}. Choose a tool to continue.`;
  }
  function resetTranscription(){transcriptionContext++;transcriptionRequest++;transcriptionLoading=false;clearTimeout(transcriptionTimer);transcription=null;transcribing=false;uncertainExtraction=null;previousLyrics=null;previousLyricsLanguage=null;}
  function select(project){activeArrangementProject=null;el('remixArrangementOpenActive').hidden=true;el('remixVocalReferenceStatus').textContent='';resetTranscription();el('remixTranscriptionSource').value='auto';const language=project?.arrangement?.language;el('remixTranscriptionLanguage').value=el('remixTranscriptionModel').value==='vietlyrics-large-v2'?'vi':Array.from(el('remixTranscriptionLanguage').options).some(option=>option.value===language)?language:'auto';el('remixArrangementModel').value=project?.arrangement?.model||'ace-step-1.5';karaokeBusy=false;karaokeDirty=false;previousLyricsLanguage=null;el('remixCoverLanguage').value=project?.arrangement?.language||'unknown';trackMessages.clear();renderVoiceChoices(project?.arrangement?.voice_choice||'auto');el('remixArrangementMode').value=project?.arrangement?.mode||(project?'accompaniment':'cover');previousTemplateBrief=null;lastTemplatePrompt=null;const legacyTemplate=arrangementTemplates.find(item=>[templateDirection(item),window.PhotokiaMusicTemplates.arrangementPrompt(item),window.PhotokiaMusicTemplates.songPrompt(item)+" Follow the uploaded song's melody and structure."].includes(project?.brief));el('remixArrangementTemplate').value=project?.style_id??legacyTemplate?.id??'';el('remixStylePrompt').value=project?.style_prompt??(legacyTemplate?templateDirection(legacyTemplate):'');el('remixInstrumentMode').value=project?.instrument_mode==='custom'?'custom':'style';for(const input of el('remixInstrumentChoices').querySelectorAll('input'))input.checked=Array.isArray(project?.instruments)&&project.instruments.includes(input.value);clearInterval(arrangementElapsedTimer);arrangementConfirmation=null;clearTimeout(arrangementTimer);arrangement=null;arranging=false;el('remixArrangementChange').value=project?.arrangement?.change||'balanced';const resetCleanup=project?.arrangement?.cleanup==='remove-vocals'&&project?.arrangement?.cleanup_version!==2;el('remixClarityNotice').hidden=!resetCleanup;el('remixArrangementCleanup').checked=!resetCleanup&&project?.arrangement?.cleanup==='remove-vocals';el('remixArrangementVocalDb').value=project?.arrangement?.vocal_db??0;el('remixArrangementBackingDb').value=project?.arrangement?.mix_version!==2&&project?.arrangement?.backing_db===-6?0:project?.arrangement?.backing_db??0;clearTimeout(separationTimer);separation=null;separating=false;clearTimeout(transcriptionTimer);transcription=null;transcribing=false;previousLyrics=null;current=project;el('remixName').value=project?.name||'';el('remixBrief').value=project?.content??(legacyTemplate?'':project?.brief||'');el('remixLegacyBriefNotice').hidden=project?.content!==undefined||!!legacyTemplate||!project?.brief;el('remixLyrics').value=project?.lyrics||'';el('remixConsent').checked=false;dirty=false;renderList();renderTracks();sync();renderTranscription();renderSeparation();renderArrangement();if(current){void loadTranscription();void loadSeparation();void loadArrangement();}emitProject();}
  function update(project){const changed=current?.id===project.id&&['source','vocals'].some(slot=>current?.tracks?.[slot]?.file!==project.tracks?.[slot]?.file);projects=[project,...projects.filter(p=>p.id!==project.id)];current=project;if(changed){resetTranscription();renderTranscription();}renderList();emitProject();}
  async function save(){if(!el('remixForm').reportValidity())throw new Error('Enter a project name first.');const project=await json('/api/audio/remixes'+(current?'/'+current.id:''),current?'PUT':'POST',payload());update(project);dirty=false;return project;}
  async function upload(slot,input){
    if(busy||transcribing||separating||arranging||karaokeBusy)return;const file=input.files[0];if(!file){trackStatus(slot,'Choose an audio file first.',true);input.focus();return;}if(!el('remixConsent').checked){trackStatus(slot,'Confirm ownership or permission above before uploading.',true);el('remixConsent').focus();return;}if(file.size>100*1024*1024){trackStatus(slot,'Each audio file must be 100 MB or smaller.',true);return;}
    if(document.body.classList.contains('karaoke-automatic')&&!current&&!el('remixName').value.trim()){el('remixName').value=file.name.replace(/\.[^.]+$/,'').slice(0,120).trim()||'My karaoke';dirty=true;}
    if(!el('remixForm').reportValidity()){trackStatus(slot,'Enter a project name in the song tools before uploading.',true);el('remixName').focus();return;}busy=true;uploadingSlot=slot;sync();trackStatus(slot,'Uploading '+file.name+'…');
    try{if(!current||dirty)await save();const form=new FormData();form.append('audio',file);form.append('consent','true');const project=await api(`/api/audio/remixes/${current.id}/tracks/${slot}`,{method:'POST',body:form});update(project);renderTracks();void loadTranscription();void loadSeparation();void loadArrangement();trackStatus(slot,'Track saved: '+file.name+'. Your original file outside this workspace is unchanged.');}catch(error){trackStatus(slot,error.message,true);}finally{busy=false;uploadingSlot=null;sync();}
  }
  function renderDownloadedSongs(){
    const selected=el('remixDownloadedSong').value,query=el('remixDownloadedSearch').value.trim().toLocaleLowerCase();
    const songs=downloadedSongs.filter(s=>[s.item.title,s.item.artist,s.item.album].filter(Boolean).join(' ').toLocaleLowerCase().includes(query));
    el('remixDownloadedSong').replaceChildren(new Option(songs.length?'Choose a downloaded song':downloadedSongs.length?'No matching songs':'No downloaded songs yet',''));
    for(const song of songs){const duration=Number(song.item.duration),time=Number.isFinite(duration)?` · ${Math.floor(duration/60)}:${String(Math.floor(duration%60)).padStart(2,'0')}`:'';el('remixDownloadedSong').add(new Option(`♫ ${song.item.title||'Untitled song'}${song.item.artist?' · '+song.item.artist:''}${time}`,song.key));}
    if(songs.some(s=>s.key===selected))el('remixDownloadedSong').value=selected;
    const list=el('remixDownloadedList');list.replaceChildren();
    if(!songs.length){const empty=document.createElement('p');empty.className='remix-help';empty.textContent=downloadedSongs.length?'No matching songs.':'No downloaded songs yet.';list.append(empty);}
    for(const song of songs){
      const button=document.createElement('button');button.type='button';button.className='remix-downloaded-track';button.dataset.key=song.key;button.setAttribute('aria-label','Choose '+(song.item.title||'Untitled song'));button.setAttribute('aria-pressed',String(song.key===el('remixDownloadedSong').value));
      const cover=document.createElement('span');cover.className='remix-downloaded-cover';cover.textContent='♫';cover.setAttribute('aria-hidden','true');
      if(typeof song.item.thumbnail==='string'&&/^https:\/\/(?:i|img)\d?\.ytimg\.com\//.test(song.item.thumbnail)){const image=document.createElement('img');image.src=song.item.thumbnail;image.alt='';image.loading='lazy';image.referrerPolicy='no-referrer';image.onerror=()=>image.remove();cover.append(image);}
      const details=document.createElement('span'),title=document.createElement('strong'),meta=document.createElement('small');details.className='remix-downloaded-details';title.textContent=song.item.title||'Untitled song';meta.textContent=[song.item.artist,Number.isFinite(Number(song.item.duration))?`${Math.floor(Number(song.item.duration)/60)}:${String(Math.floor(Number(song.item.duration)%60)).padStart(2,'0')}`:''].filter(Boolean).join(' · ');details.append(title,meta);button.append(cover,details);
      button.onclick=()=>{el('remixDownloadedSong').value=song.key;for(const row of list.querySelectorAll('button'))row.setAttribute('aria-pressed',String(row.dataset.key===song.key));sync();};list.append(button);
    }
    sync();
  }
  async function loadDownloadedSongs(){
    if(downloadsLoading)return;downloadsLoading=true;sync();el('remixDownloadedStatus').textContent='Loading downloaded songs…';
    try{const data=await api('/api/youtube-audio/playlists/tracks');downloadedSongs=(data.jobs||[]).filter(j=>j.kind==='download'&&j.state==='done').flatMap(j=>(j.result?.items||[]).map((item,index)=>({job_id:j.id,index,item,key:`${j.id}:${index}`})));renderDownloadedSongs();el('remixDownloadedStatus').textContent=downloadedSongs.length?'Choose a song and use it as your project’s source audio.':'Completed downloads will appear here. Open Downloaded songs to add one.';}catch(error){el('remixDownloadedStatus').textContent=error.message;}
    finally{downloadsLoading=false;sync();}
  }
  el('remixDownloadedSearch').addEventListener('input',renderDownloadedSongs);
  el('remixDownloadedSong').addEventListener('change',sync);
  el('remixRefreshDownloaded').onclick=loadDownloadedSongs;
  el('remixUseDownloaded').onclick=async()=>{
    if(busy||transcribing||separating||arranging||karaokeBusy)return;
    const song=downloadedSongs.find(s=>s.key===el('remixDownloadedSong').value);if(!song)return;
    if(!el('remixConsent').checked){el('remixDownloadedStatus').textContent='Confirm ownership or permission above before using this song.';el('remixConsent').focus();return;}
    if(!current&&!el('remixName').value.trim()){el('remixName').value=(song.item.title||'My cover').slice(0,120);dirty=true;}
    if(!el('remixForm').reportValidity())return;
    busy=true;uploadingSlot='source';sync();el('remixDownloadedStatus').textContent='Adding song to your project…';
    try{if(!current||dirty)await save();const project=await json(`/api/audio/remixes/${current.id}/source/downloaded`,'POST',{job_id:song.job_id,index:song.index,consent:true});update(project);renderTracks();void loadTranscription();void loadSeparation();void loadArrangement();trackStatus('source','Source ready: '+(song.item.title||'Downloaded song')+'.');el('remixDownloadedStatus').textContent='Song added. The original download stays in your library.';}catch(error){el('remixDownloadedStatus').textContent=error.message;}finally{busy=false;uploadingSlot=null;sync();}
  };
  el('remixForm').addEventListener('input',event=>{if(!event.target.closest('#remixInstrumentChoices')&&!['remixStylePrompt','remixInstrumentMode','remixName','remixBrief','remixLyrics','remixArrangementModel','remixCoverLanguage','remixVoiceChoice','remixArrangementMode','remixArrangementChange','remixArrangementCleanup','remixArrangementVocalDb','remixArrangementBackingDb'].includes(event.target.id))return;if(event.target.id==='remixStylePrompt')el('remixArrangementTemplate').value='custom';dirty=true;if(event.target.id==='remixArrangementMode')renderArrangement();else sync();status('Unsaved brief changes.');});
  el('remixForm').onsubmit=async event=>{event.preventDefault();if(busy)return;busy=true;sync();try{await save();status('Project saved. You can return and upload the song later.');}catch(error){status(error.message,true);}finally{busy=false;sync();}};
  let confirming=false;
  function confirmAction(title,message,action){
    if(confirming)return Promise.resolve(false);confirming=true;
    const dialog=el('remixConfirm'),focus=document.activeElement;
    el('remixConfirmTitle').textContent=title;el('remixConfirmMessage').textContent=message;el('remixConfirmAccept').textContent=action;dialog.returnValue='cancel';
    return new Promise(resolve=>{
      let settled=false;
      const finish=accepted=>{if(settled)return;settled=true;dialog.close();confirming=false;if(focus?.isConnected&&!focus.disabled)focus.focus();resolve(accepted);};
      el('remixConfirmCancel').onclick=()=>finish(false);el('remixConfirmAccept').onclick=()=>finish(true);
      dialog.oncancel=event=>{event.preventDefault();finish(false);};dialog.showModal();el('remixConfirmCancel').focus();
    });
  }
  for(const template of arrangementTemplates)el('remixArrangementTemplate').add(new Option(template.name,template.id));
  el('remixArrangementTemplate').add(new Option('Custom style…','custom'));
  el('remixArrangementTemplate').onchange=()=>{
    if(busy||!ready||arranging)return;
    const template=arrangementTemplates.find(item=>item.id===el('remixArrangementTemplate').value);
    if(template){
      const old=el('remixStylePrompt').value;
      previousTemplateBrief={text:old,id:arrangementTemplates.find(item=>templateDirection(item)===old)?.id||(old?'custom':'')};
      el('remixStylePrompt').value=templateDirection(template);
    }
    dirty=true;sync();status('Musical style updated. Your content, direction and lyrics are unchanged. Save the project to keep it.');
    if(el('remixArrangementTemplate').value==='custom')el('remixStylePrompt').focus();
  };
  el('remixUndoTemplate').onclick=()=>{
    if(!previousTemplateBrief||busy||arranging)return;
    el('remixStylePrompt').value=previousTemplateBrief.text;el('remixArrangementTemplate').value=previousTemplateBrief.id;previousTemplateBrief=null;
    dirty=true;sync();status('Previous style restored. Your content, direction and lyrics are unchanged.');
  };
  const mayLeave=async()=>!dirty&&!karaokeDirty||await confirmAction('Discard unsaved changes?','Your saved project stays unchanged. Unsaved edits to the name, lyrics, arrangement brief and karaoke lines will be discarded.','Discard changes');
  // Switching workspaces loads its own project list and clears all shared form state.
  document.addEventListener('click',event=>{
    const link=event.target.closest('.studio-navigation a');
    if(!link||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    const target=new URL(link.href,location.href);
    if(target.pathname!=='/remix.html'||!['#brief','#karaoke'].includes(target.hash))return;
    const nextWorkspace=target.hash==='#karaoke'?'karaoke':'covers';
    if(nextWorkspace===projectWorkspace)return;
    event.preventDefault();event.stopImmediatePropagation();
    void(async()=>{if(!await mayLeave())return;target.searchParams.set('workspace',nextWorkspace);location.assign(target.href);})();
  },true);
  el('remixNew').onclick=async()=>{if(!await mayLeave())return;select(null);document.dispatchEvent(new Event('song-project-new'));status(document.body.classList.contains('karaoke-workspace')?'New karaoke project. Name your video, confirm permission and upload your song below.':'New project. Save a brief now or upload your song when ready.');el('remixName').focus();};
  el('remixProjects').onchange=async()=>{const id=el('remixProjects').value;if(!await mayLeave()){renderList();return;}select(projects.find(p=>p.id===id)||null);status('');};
  el('remixExport').onclick=()=>{if(!el('remixForm').reportValidity())return;const data={...payload(),preserve_melody:true,tracks:Object.fromEntries(Object.entries(current?.tracks||{}).map(([slot,t])=>[slot,{name:t.name,seconds:t.seconds}]))};const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='arrangement-brief.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  el('remixRemove').onclick=()=>{if(transcribing||separating||arranging||karaokeBusy)return;el('remixDeleteError').textContent='';el('remixDelete').showModal();};el('remixDeleteCancel').onclick=()=>el('remixDelete').close();
  el('remixDelete').addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  el('remixDeleteConfirm').onclick=async()=>{if(!current||busy)return;busy=true;sync();el('remixDeleteConfirm').disabled=true;el('remixDeleteCancel').disabled=true;try{await api('/api/audio/remixes/'+current.id,{method:'DELETE'});projects=projects.filter(p=>p.id!==current.id);select(null);el('remixDelete').close();status('Project removed.');}catch(error){el('remixDeleteError').textContent=error.message;}finally{busy=false;sync();el('remixDeleteConfirm').disabled=false;el('remixDeleteCancel').disabled=false;}};
  document.addEventListener('play',event=>{if(['AUDIO','VIDEO'].includes(event.target.tagName))document.querySelectorAll('audio,video').forEach(a=>{if(a!==event.target)a.pause();});},true);
  function extractionKey(){const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;const h=[...bytes].map(v=>v.toString(16).padStart(2,'0')).join('');return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);}
  function renderTranscription(){
    const t=transcription,result=t?.state==='done'&&t.source_matches_current?t.result:null,stale=t&&!t.source_matches_current;
    el('remixTranscriptionStatus').textContent=t?(stale?'The source track changed. Extract again from the current upload.':t.state==='failed'?t.error:t.state==='done'?`${transcriptionNames[t.model||'whisper-medium']||'Selected model'} transcript ready. Review it before using it.`:t.status):current?.tracks?.source||current?.tracks?.vocals?'Ready to transcribe. Original lyrics remain unchanged until you choose Use extracted lyrics.':'Upload a song or vocal stem first.';
    const progress=el('remixTranscriptionProgress');progress.hidden=!transcribing;if(t?.progress>0)progress.value=t.progress;else progress.removeAttribute('value');
    el('remixTranscriptionResult').hidden=!result;el('remixUndoLyrics').hidden=previousLyrics===null;
    el('remixExtractedText').value=result?.lyrics||'';const list=el('remixTranscriptSegments');list.replaceChildren();list.previousElementSibling.textContent=result?.timing==='chunk'?'Audio windows · approximate timing':'Timestamped transcript';
    if(result){for(const segment of result.segments||[]){const row=document.createElement('li');const seconds=Math.max(0,Math.floor(segment.start));row.textContent=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')+' · '+segment.text+(result.timing==='chunk'?' · approximate window':segment.review?' · review wording':'');list.append(row);}}
    sync();
  }
  const currentTranscriptionRequest=(projectId,context,request)=>current?.id===projectId&&transcriptionContext===context&&transcriptionRequest===request;
  async function loadTranscription(){
    if(!current||transcriptionLoading)return;const projectId=current.id,context=transcriptionContext,request=++transcriptionRequest;transcriptionLoading=true;
    try{const data=await api('/api/audio/remixes/'+projectId+'/transcription');if(!currentTranscriptionRequest(projectId,context,request))return;transcription=data.transcription;transcribing=['pending','queued'].includes(transcription?.state);renderTranscription();}
    catch(error){if(currentTranscriptionRequest(projectId,context,request))el('remixTranscriptionStatus').textContent=error.message;}
    finally{if(currentTranscriptionRequest(projectId,context,request)){transcriptionLoading=false;clearTimeout(transcriptionTimer);if(transcribing)transcriptionTimer=setTimeout(loadTranscription,4000);}}
  }
  el('remixExtract').onclick=async()=>{
    if(!current||transcribing||busy)return;const projectId=current.id,context=transcriptionContext,request=++transcriptionRequest,model=el('remixTranscriptionModel').value,language=model==='vietlyrics-large-v2'?'vi':el('remixTranscriptionLanguage').value,source_slot=el('remixTranscriptionSource').value;
    clearTimeout(transcriptionTimer);transcriptionLoading=true;transcription=null;previousLyrics=null;previousLyricsLanguage=null;
    const signature=JSON.stringify({projectId,language,source_slot,model,tracks:current.tracks}),key=uncertainExtraction?.signature===signature?uncertainExtraction.key:extractionKey();uncertainExtraction={signature,key};transcribing=true;renderTranscription();el('remixTranscriptionStatus').textContent='Sending the selected audio to your AI server…';
    try{const data=await json('/api/audio/remixes/'+projectId+'/transcription','POST',{language,source_slot,model,request_key:key});if(!currentTranscriptionRequest(projectId,context,request))return;uncertainExtraction=null;transcription=data.transcription;transcribing=['pending','queued'].includes(transcription?.state);renderTranscription();}
    catch(error){if(currentTranscriptionRequest(projectId,context,request)){transcribing=false;el('remixTranscriptionStatus').textContent=error.message;sync();if(error.status&&error.status<500)uncertainExtraction=null;}}
    finally{if(currentTranscriptionRequest(projectId,context,request)){transcriptionLoading=false;clearTimeout(transcriptionTimer);transcriptionTimer=setTimeout(loadTranscription,1000);}}
  };
  el('remixTranscriptionModel').onchange=()=>{if(el('remixTranscriptionModel').value==='vietlyrics-large-v2')el('remixTranscriptionLanguage').value='vi';uncertainExtraction=null;try{if(transcriptionModelKey)localStorage.setItem(transcriptionModelKey,el('remixTranscriptionModel').value);}catch(_){}sync();};
  el('remixUseLyrics').onclick=async()=>{if(transcription?.state!=='done'||!transcription.source_matches_current)return;const old=el('remixLyrics').value;if(old.trim()&&old!==transcription.result.lyrics&&!await confirmAction('Replace project lyrics?','Use this transcript in your lyrics editor. You can undo the replacement before saving.','Use extracted lyrics'))return;previousLyrics=old;previousLyricsLanguage=el('remixCoverLanguage').value;if(Object.hasOwn(coverVoices.languages,transcription.result.language)&&transcription.result.language!=='unknown')el('remixCoverLanguage').value=transcription.result.language;el('remixLyrics').value=transcription.result.lyrics;dirty=true;renderTranscription();status('Extracted lyrics copied into the editor. Review and save your project.');};
  el('remixUndoLyrics').onclick=()=>{if(previousLyrics===null)return;el('remixLyrics').value=previousLyrics;if(previousLyricsLanguage!==null)el('remixCoverLanguage').value=previousLyricsLanguage;previousLyricsLanguage=null;previousLyrics=null;dirty=true;renderTranscription();status('Previous lyrics restored. Save the project to keep them.');};
  el('remixDownloadLyrics').onclick=()=>{if(!transcription?.result)return;const url=URL.createObjectURL(new Blob([transcription.result.lyrics],{type:'text/plain;charset=utf-8'})),link=document.createElement('a');link.href=url;link.download='extracted-lyrics.txt';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  async function loadSeparationModels(){
    const help=el('remixSeparationModelHelp');
    try{
      const data=await api('/api/audio/remixes/separation-models');
      if(!Array.isArray(data.models))throw new Error('Could not check model availability.');
      for(const option of el('remixSeparationModel').options){
        const model=data.models.find(item=>item.id===option.value);
        option.disabled=!model?.available;
        option.textContent=(model?.label||(option.value==='demucs'?'Demucs — Fast':'BS-RoFormer — High quality'))+(model?.available?'':' · unavailable');
      }
      help.textContent=data.models.find(model=>model.id==='bs-roformer')?.available?
        'BS-RoFormer is ready. High quality takes longer; some instrument bleed may remain.':
        'BS-RoFormer requires installation on the AI server. Demucs remains available when its worker is online.';
      if(el('remixSeparationModel').selectedOptions[0]?.disabled)el('remixSeparationModel').value=Array.from(el('remixSeparationModel').options).find(option=>!option.disabled)?.value||'demucs';
    }catch(error){help.textContent=error.message+' Refresh models to check again.';}
    sync();
  }
  el('remixSeparationModelsRefresh').onclick=loadSeparationModels;
  function renderSeparation(){
    const job=separation,stale=job&&!job.source_matches_current;
    el('remixSeparationStatus').textContent=job?(stale?'The original song changed. Separate the current song to use its tracks.':job.state==='failed'?job.error:job.state==='done'?'Both tracks are ready. Preview or download them below.':job.status):'Upload the original song, then choose Separate vocals.';
    el('remixSeparationUsedModel').hidden=!job;
    el('remixSeparationUsedModel').textContent=job?'Result model: '+(job.model_label||(job.model==='bs-roformer'?'BS-RoFormer — High quality':'Demucs — Fast')):'';
    const progress=el('remixSeparationProgress');progress.hidden=!separating;if(job?.progress>0)progress.value=job.progress;else progress.removeAttribute('value');
    el('remixSeparationResults').hidden=!job?.result;
    for(const [kind,prefix]of [['vocals','remixVocal'],['instrumental','remixInstrumental']]){
      const url=job?.result?.[kind]?.url,player=el(prefix+'Player');
      if(url){if(player.getAttribute('src')!==url)player.src=url;el(prefix+'Download').href=url+'?download=1';}
      else{player.pause();player.removeAttribute('src');el(prefix+'Download').removeAttribute('href');}
    }
    renderArrangement();
  }
  async function loadSeparation(){
    if(!current||separationLoading)return;const projectId=current.id;separationLoading=true;
    try{const data=await api('/api/audio/remixes/'+projectId+'/separation');if(current?.id!==projectId)return;separation=data.separation;separating=['pending','queued'].includes(separation?.state);renderSeparation();}
    catch(error){if(current?.id===projectId)el('remixSeparationStatus').textContent=error.message;}
    finally{separationLoading=false;clearTimeout(separationTimer);if(current?.id===projectId&&separating)separationTimer=setTimeout(loadSeparation,4000);else if(current&&current.id!==projectId)void loadSeparation();}
  }
  el('remixSeparate').onclick=async()=>{
    if(!current||separating||busy)return;const projectId=current.id,model=el('remixSeparationModel').value,signature=projectId+':'+current.tracks.source.file+':'+model,key=uncertainSeparation?.signature===signature?uncertainSeparation.key:extractionKey();
    uncertainSeparation={signature,key};separating=true;sync();el('remixSeparationStatus').textContent='Sending your song to the AI server…';
    try{const data=await json('/api/audio/remixes/'+projectId+'/separation','POST',{request_key:key,model});if(current?.id!==projectId)return;uncertainSeparation=null;separation=data.separation;separating=['pending','queued'].includes(separation?.state);renderSeparation();}
    catch(error){if(current?.id===projectId){separating=false;el('remixSeparationStatus').textContent=error.message;sync();}if(error.status&&error.status<500)uncertainSeparation=null;}
    finally{clearTimeout(separationTimer);if(current?.id===projectId)separationTimer=setTimeout(loadSeparation,1000);}
  };
  async function useStem(kind){
    if(busy||transcribing||separating||arranging||!separation?.source_matches_current)return;
    const slot=kind==='vocals'?'vocals':'backing',replace=!!current.tracks?.[slot];
    if(replace&&!await confirmAction('Replace '+(slot==='vocals'?'vocal':'backing')+' track?','Use this separated track in your project. Your original song and separation downloads stay unchanged.','Replace track'))return;
    busy=true;sync();
    try{const project=await json(`/api/audio/remixes/${current.id}/separation/${separation.id}/${kind}/use`,'POST',{replace});update(project);renderTracks();await loadTranscription();
      if(kind==='vocals'){el('remixTranscriptionSource').value='vocals';document.querySelector('[data-music-tab="lyrics"]').click();el('remixTranscriptionTitle').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'center'});status('Vocals ready. Choose the language, then Extract lyrics.');}
      else status('Instrumental saved as the project backing track.');
    }catch(error){status(error.message,true);}finally{busy=false;sync();}
  }
  el('remixUseVocals').onclick=()=>useStem('vocals');el('remixUseInstrumental').onclick=()=>useStem('instrumental');
  function arrangementSettings(){return {model:el('remixArrangementModel').value,language:el('remixCoverLanguage').value,voice_choice:el('remixVoiceChoice').value,mode:el('remixArrangementMode').value,mix_version:2,cleanup_version:2,change:el('remixArrangementChange').value,cleanup:el('remixArrangementCleanup').checked?'remove-vocals':'preserve',vocal_db:Number(el('remixArrangementVocalDb').value),backing_db:Number(el('remixArrangementBackingDb').value)};}
  function arrangementClock(seconds){const n=Math.max(0,Math.floor(seconds)),h=Math.floor(n/3600),m=Math.floor(n/60)%60;return (h?`${h}:${String(m).padStart(2,'0')}`:String(m))+':'+String(n%60).padStart(2,'0');}
  function updateArrangementElapsed(){
    const active=arranging&&arrangement;el('remixArrangementElapsed').hidden=!active;el('remixArrangementHeartbeat').hidden=!active;if(!active)return;
    const start=new Date(arrangement.submitted_at||arrangement.created_at).getTime(),elapsed=Number.isFinite(start)?Math.max(0,(Date.now()-start)/1000):null;
    el('remixArrangementElapsed').textContent=elapsed===null?'Elapsed time unavailable':`Elapsed ${arrangementClock(elapsed)} since submission`;
    const age=arrangementConfirmation?Math.max(0,(Date.now()-arrangementConfirmation.time)/1000):null,heartbeat=el('remixArrangementHeartbeat');
    heartbeat.textContent=age===null?'Waiting for AI server confirmation. The timer alone does not confirm progress.':age>=30?`Last AI confirmation ${arrangementClock(age)} ago. Status updates are delayed; use Refresh status to reconnect. The timer does not confirm progress.`:`AI server confirmed ${arrangementConfirmation.phase==='saving'?'saving completed audio':arrangementConfirmation.phase==='running'?'processing':'queued'} · ${arrangementClock(age)} ago`;
    heartbeat.dataset.delayed=String(age!==null&&age>=30);
  }
  function scheduleArrangementElapsed(){clearInterval(arrangementElapsedTimer);updateArrangementElapsed();if(arranging&&!document.hidden)arrangementElapsedTimer=setInterval(updateArrangementElapsed,1000);}
  function renderArrangement(){
    const job=arrangement,stale=job&&!job.source_matches_current;
    const checked=job?.checked_at?Date.parse(job.checked_at):NaN;if(Number.isFinite(checked)&&['queued','running','saving'].includes(job.phase))arrangementConfirmation={time:checked,phase:job.phase};
    if(!arranging)arrangementConfirmation=null;scheduleArrangementElapsed();
    el('remixArrangementStatus').textContent=job?(stale?'The source song changed. This version uses the previous source.':job.state==='failed'?job.error:job.state==='done'?(job.settings?.mode==='voice-only'?'Your voice-only version is ready. The current instrumental was retained. Listen before downloading.':job.settings?.mode==='cover'?'Your new voice and arrangement are ready. Listen before downloading.':'Your new arrangement is ready with the original vocal. Listen before downloading.'):job.status):!current?.tracks?.source?'Upload a song first.':el('remixArrangementMode').value==='voice-only'?'Choose a voice and keep the current instrumental. Separate vocals first if an instrumental is not ready.':el('remixArrangementMode').value==='cover'?'Ready to create a cover from your uploaded song. Review lyrics for clearer wording.':!(current.tracks.vocals&&current.tracks.backing)&&!(separation?.state==='done'&&separation.source_matches_current)?'Separate vocals first. The original vocal recording and instrumental are needed.':'Ready to create your arrangement on the AI server.';
    const progress=el('remixArrangementProgress'),note=el('remixArrangementProgressNote');
    const measured=Number.isFinite(job?.progress)&&['generation','transfer'].includes(job?.progress_scope);
    progress.hidden=note.hidden=!arranging;
    progress.setAttribute('aria-label',job?.progress_label||'Cover processing');
    if(measured){progress.value=job.progress;progress.setAttribute('aria-valuetext',`${job.progress}% of ${job.progress_scope==='generation'?'this section':'this file'}`);}else{progress.removeAttribute('value');progress.removeAttribute('aria-valuetext');}
    note.textContent=job?.progress_scope==='generation'?"Percentage of this section's generation steps. Audio export and downloads follow.":job?.progress_scope==='transfer'?`File ${job.transfer?.file_index||1} of ${job.transfer?.file_count||4}. ${measured?'Percentage of bytes received for this file.':'File size is unavailable, so no percentage is estimated.'}`:job?.progress_scope==='validation'?'Checking the saved file. This step does not report a measurable percentage.':'This stage does not report a measurable percentage. Progress is not an estimate of time remaining.';
    el('remixArrangementRefreshStatus').hidden=!arranging;
    const savedVoiceOnly=job?.settings?.mode==='voice-only';
    el('remixArrangementBackingTitle').textContent=savedVoiceOnly?'Retained instrumental backing':'New instrumental backing';
    el('remixArrangementBackingPlayer').setAttribute('aria-label',savedVoiceOnly?'Retained instrumental backing':'New instrumental backing');
    el('remixArrangementBackingDownload').textContent=savedVoiceOnly?'MP3 · retained backing':'MP3 · new backing';
    el('remixArrangementResults').hidden=!job?.result;
    el('remixArrangementResultScope').hidden=!job?.result;
    el('remixArrangementResultScope').textContent=job?.result?'Saved result: '+({'voice-only':'Voice only · current instrumental retained',cover:'Voice + arrangement · both recreated',accompaniment:'Arrangement only · original vocals retained'}[job.settings?.mode||'accompaniment']||'Previous version'):'';
    for(const [kind,prefix]of [['song','remixArrangementSong'],['backing','remixArrangementBacking']]){
      const lossless=job?.result?.[kind+'_flac']?.url,download=el(prefix+'Lossless');download.hidden=!lossless;if(lossless)download.href=lossless+'?download=1';else download.removeAttribute('href');
      const url=job?.result?.[kind]?.url,player=el(prefix+'Player');if(url){if(player.getAttribute('src')!==url)player.src=url;el(prefix+'Download').href=url+'?download=1';}else{player.pause();player.removeAttribute('src');el(prefix+'Download').removeAttribute('href');}
    }
    el('remixArrangementUsedBrief').textContent=job?.settings?.brief||'';sync();
  }
  async function loadArrangement(){
    if(!current||arrangementLoading)return;const projectId=current.id;arrangementLoading=true;
    try{const data=await api('/api/audio/remixes/'+projectId+'/arrangement');if(current?.id!==projectId)return;arrangement=data.arrangement;if(arrangement?.request_key&&arrangement.request_key===uncertainArrangement?.key)uncertainArrangement=null;arranging=['pending','queued'].includes(arrangement?.state);renderArrangement();}
    catch(error){if(current?.id===projectId)el('remixArrangementStatus').textContent=error.message;}
    finally{arrangementLoading=false;clearTimeout(arrangementTimer);if(current?.id===projectId&&arranging)arrangementTimer=setTimeout(loadArrangement,4000);else if(current&&current.id!==projectId)void loadArrangement();}
  }
  function renderVoiceChoices(selected=el('remixVoiceChoice').value||'auto'){
    const select=el('remixVoiceChoice');select.replaceChildren(new Option('Automatic · source-guided voice','auto'));
    const ai=document.createElement('optgroup');ai.label='AI voice styles';
    for(const preset of coverVoices.presets)ai.append(new Option(preset.name,'ai:'+preset.id));select.append(ai);
    const saved=document.createElement('optgroup');saved.label='Your saved voice references';
    for(const sample of voiceSamples)saved.append(new Option(sample.name,'reference:'+sample.id));select.append(saved);
    if(!Array.from(select.options).some(option=>option.value===selected)){const missing=new Option('Unavailable saved reference · choose another voice',selected);missing.disabled=true;select.add(missing);}
    select.value=selected;renderVoicePreview();
  }
  function renderVoicePreview(){
    const choice=el('remixVoiceChoice').value,sample=voiceSamples.find(item=>item.id===coverVoices.referenceId(choice)),preview=el('remixVoicePreview');
    preview.pause();preview.hidden=!sample;
    if(sample)preview.src=sample.url;else preview.removeAttribute('src');
    el('remixVoiceHelp').textContent=sample?'Reference: '+sample.name+' · '+Math.round(sample.seconds)+' seconds.':coverVoices.instructions(choice)||(choice==='auto'?'Let the model follow the source vocal character.':'This reference is unavailable. Refresh the list or select another voice.');
  }
  async function loadVoices(){
    if(voicesLoading)return;voicesLoading=true;sync();
    try{voiceSamples=await api('/api/audio/voices');renderVoiceChoices();el('remixVoiceStatus').textContent='';}
    catch(error){el('remixVoiceStatus').textContent=error.message;}
    finally{voicesLoading=false;sync();}
  }
  function updateVocalReferenceRange(){
    const sourceSeconds=Number(current?.tracks?.source?.seconds),start=Number(el('remixVocalReferenceStart').value);
    if(Number.isFinite(sourceSeconds)){
      el('remixVocalReferenceStart').max=String(Math.max(0,Math.min(597,sourceSeconds-3)));
      el('remixVocalReferenceSeconds').max=String(Math.min(60,Math.max(0,sourceSeconds-start)));
    }
    const preview=el('remixVocalReferencePreview');preview.pause();try{preview.currentTime=start;}catch(_){}
  }
  el('remixSaveVocalReference').onclick=()=>{
    if(el('remixSaveVocalReference').disabled||!current||!separation?.result?.vocals)return;
    vocalReferenceContext={project:current.id,job:separation.id};
    el('remixVocalReferenceName').value=(current.name+' · vocal reference').slice(0,80);
    el('remixVocalReferenceStart').value='0';el('remixVocalReferenceSeconds').value=String(Math.min(30,Math.floor(Number(current.tracks.source.seconds)*10)/10));
    el('remixVocalReferenceConsent').checked=false;el('remixVocalReferenceError').textContent='';
    el('remixVocalReferencePreview').src=separation.result.vocals.url;updateVocalReferenceRange();el('remixVocalReferenceDialog').showModal();el('remixVocalReferenceName').focus();
  };
  for(const id of ['remixVocalReferenceStart','remixVocalReferenceSeconds'])el(id).oninput=updateVocalReferenceRange;
  el('remixVocalReferencePreview').onplay=()=>{const preview=el('remixVocalReferencePreview'),start=Number(el('remixVocalReferenceStart').value),end=start+Number(el('remixVocalReferenceSeconds').value);if(preview.currentTime<start||preview.currentTime>=end)preview.currentTime=start;};
  el('remixVocalReferencePreview').ontimeupdate=()=>{if(el('remixVocalReferencePreview').currentTime>=Number(el('remixVocalReferenceStart').value)+Number(el('remixVocalReferenceSeconds').value))el('remixVocalReferencePreview').pause();};
  el('remixVocalReferenceCancel').onclick=()=>{if(!savingVocalReference)el('remixVocalReferenceDialog').close();};
  el('remixVocalReferenceDialog').addEventListener('cancel',event=>{if(savingVocalReference)event.preventDefault();});
  el('remixVocalReferenceDialog').addEventListener('close',()=>{el('remixVocalReferencePreview').pause();el('remixVocalReferencePreview').removeAttribute('src');vocalReferenceContext=null;});
  el('remixVocalReferenceSave').onclick=async()=>{
    if(savingVocalReference||!vocalReferenceContext)return;
    if(current?.id!==vocalReferenceContext.project||separation?.id!==vocalReferenceContext.job||!separation.source_matches_current){el('remixVocalReferenceError').textContent='The source song changed. Close this dialog and separate the current song.';return;}
    for(const id of ['remixVocalReferenceName','remixVocalReferenceStart','remixVocalReferenceSeconds'])if(!el(id).reportValidity())return;
    if(!el('remixVocalReferenceConsent').checked){el('remixVocalReferenceError').textContent='Confirm that this is your voice or you have permission to use it as a reference.';return;}
    const context={...vocalReferenceContext},body={name:el('remixVocalReferenceName').value.trim(),start:Number(el('remixVocalReferenceStart').value),seconds:Number(el('remixVocalReferenceSeconds').value),consent:true};
    savingVocalReference=true;busy=true;sync();
    const controls=[...el('remixVocalReferenceDialog').querySelectorAll('input,button')];for(const control of controls)control.disabled=true;
    el('remixVocalReferenceError').textContent='Saving your vocal excerpt…';
    try{
      const sample=await json(`/api/audio/remixes/${context.project}/separation/${context.job}/voice-reference`,'POST',body);
      voiceSamples=[sample,...voiceSamples.filter(item=>item.id!==sample.id)];renderVoiceChoices('reference:'+sample.id);dirty=true;
      el('remixVocalReferenceStatus').textContent='Voice reference saved and selected for future covers. It is also available in Create Audio.';
      el('remixVoiceStatus').textContent='Separated vocal reference selected. Save the project to retain this choice.';
      el('remixVocalReferenceDialog').close();status('Voice reference saved. Your source and separated tracks are unchanged. Save the project to retain this voice selection.');
    }catch(error){el('remixVocalReferenceError').textContent=error.message;}
    finally{savingVocalReference=false;busy=false;for(const control of controls)control.disabled=false;sync();}
  };
  el('remixVoiceChoice').onchange=()=>{renderVoicePreview();sync();};
  el('remixVoiceRefresh').onclick=loadVoices;
  el('remixVoiceUpload').onclick=async()=>{
    if(busy||arranging||voicesLoading)return;
    const file=el('remixVoiceFile').files[0],name=el('remixVoiceName').value.trim();
    if(!file||!name){el('remixVoiceStatus').textContent='Choose a recording and give it a name.';return;}
    if(!el('remixVoiceConsent').checked){el('remixVoiceStatus').textContent='Confirm that this is your voice or you have permission to use it.';return;}
    if(file.size>25*1024*1024){el('remixVoiceStatus').textContent='Voice samples must be 25 MB or smaller.';return;}
    busy=true;sync();el('remixVoiceStatus').textContent='Checking and saving your voice reference…';
    try{
      const form=new FormData();form.append('voice',file);form.append('name',name);form.append('consent','true');
      const sample=await api('/api/audio/voices',{method:'POST',body:form});
      voiceSamples=[sample,...voiceSamples.filter(item=>item.id!==sample.id)];renderVoiceChoices('reference:'+sample.id);dirty=true;
      el('remixVoiceFile').value='';el('remixVoiceConsent').checked=false;el('remixVoiceStatus').textContent='Voice saved and selected. Create a new cover to use it.';
    }catch(error){el('remixVoiceStatus').textContent=error.message;}
    finally{busy=false;sync();}
  };
  el('remixArrangementModelRefresh').onclick=loadArrangementModels;
  el('remixArrangementRefreshStatus').onclick=loadArrangement;
  el('remixArrangeSeparate').onclick=()=>document.querySelector('[data-music-tab="separate"]').click();
  el('remixArrangementOpenActive').onclick=async()=>{
    if(!activeArrangementProject||busy)return;
    const project=projects.find(item=>item.id===activeArrangementProject.id);
    if(!await mayLeave())return;
    if(project){select(project);document.querySelector('[data-music-tab=brief]').click();}
    else location.href='/remix.html?project='+encodeURIComponent(activeArrangementProject.id)+(activeArrangementProject.workspace==='karaoke'?'#karaoke':'#brief');
  };
  el('remixArrange').onclick=async()=>{
    if(!current||busy||arranging)return;if(el('remixArrangementMode').value!=='voice-only'&&!el('remixBrief').value.trim()){status('Describe the style for your new version first.',true);el('remixBrief').focus();return;}if(!el('remixForm').reportValidity())return;
    activeArrangementProject=null;el('remixArrangementOpenActive').hidden=true;
    const projectId=current.id,settings=arrangementSettings();if(settings.mode!=='accompaniment'&&(settings.language==='unknown'||!el('remixLyrics').value.trim())){const message='Select the original song language and fill Project lyrics. If extraction is complete, click Use extracted lyrics first.';el('remixVoiceStatus').textContent=message;status(message,true);if(settings.language==='unknown')el('remixCoverLanguage').focus();else document.querySelector('[data-music-tab=lyrics]').click();return;}busy=true;sync();
    try{await save();const signature=JSON.stringify({projectId,brief:current.brief,lyrics:current.lyrics,tracks:current.tracks,...settings}),key=uncertainArrangement?.signature===signature?uncertainArrangement.key:extractionKey();uncertainArrangement={signature,key};arranging=true;el('remixArrangementStatus').textContent='Sending your audio to the AI server…';const data=await json('/api/audio/remixes/'+projectId+'/arrangement','POST',{...settings,request_key:key});if(current?.id!==projectId)return;uncertainArrangement=null;status('Project saved. The '+(settings.mode==='voice-only'?'voice-only':settings.mode==='cover'?'voice and arrangement':'arrangement-only')+' request was accepted.');arrangement=data.arrangement;if(arrangement?.request_key&&arrangement.request_key===uncertainArrangement?.key)uncertainArrangement=null;arranging=['pending','queued'].includes(arrangement?.state);renderArrangement();}
    catch(error){if(current?.id===projectId){
      const active=error.active_arrangement,owner=error.active_project;
      if(active&&owner?.id===projectId&&['pending','queued'].includes(active.state)){
        arrangement=active;arranging=true;renderArrangement();status('Reconnected to your existing version. No second job was started.');
      }else{
        arranging=false;activeArrangementProject=owner||null;
        const canOpen=!!owner;
        el('remixArrangementOpenActive').hidden=!canOpen;
        el('remixArrangementOpenActive').textContent='View active version'+(owner?.name?' · '+owner.name:'');
        status(error.message,!active);el('remixArrangementStatus').textContent=error.message;
      }
    }if(error.status&&error.status<500)uncertainArrangement=null;}
    finally{busy=false;sync();clearTimeout(arrangementTimer);if(current?.id===projectId)arrangementTimer=setTimeout(loadArrangement,1000);}
  };
  document.addEventListener('visibilitychange',()=>{scheduleArrangementElapsed();if(!document.hidden&&current){void loadTranscription();void loadSeparation();void loadArrangement();}});
  el('heroLogout').onclick=async()=>{await api('/api/auth/logout',{method:'POST'});location.href='/login.html';};
  el('languageToggle').onchange=event=>{document.documentElement.lang=event.target.value;try{localStorage.setItem('ui_language',event.target.value);}catch(_){}};
  (async()=>{try{const user=await api('/api/auth/me');transcriptionModelKey='photokiaCreative.transcriptionModel.'+user.id;try{const saved=localStorage.getItem(transcriptionModelKey);if(Object.hasOwn(transcriptionNames,saved))el('remixTranscriptionModel').value=saved;}catch(_){}if(el('remixTranscriptionModel').value==='vietlyrics-large-v2')el('remixTranscriptionLanguage').value='vi';el('heroLogout').hidden=false;document.querySelector('a[href="/admin.html"]').hidden=user.role!=='admin';projects=await api('/api/audio/remixes?workspace='+projectWorkspace);ready=true;select(projects.find(project=>project.id===new URLSearchParams(location.search).get('project'))||projects[0]||null);void loadDownloadedSongs();void loadVoices();void loadArrangementModels();void loadSeparationModels();}catch(error){if([401,403].includes(error.status))location.href='/login.html?next=%2Fremix.html';else status(error.message,true);}})();
})();
