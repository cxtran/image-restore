(() => {
  'use strict';
  const el = id => document.getElementById(id);
  let models = [], videos = [], photos = [], reference = null, objectUrl = null, draftKey = null;
  let photoLibraryError=false;
  let endReference=null,endObjectUrl=null,guideReference=null,savedGuides=[];
  let ready = false, busy = false, loading = false, timer, deleting = null, deleteFocus = null, uncertain = null;
  let polling = false, historyRevision = 0;
  const cache = new Map(),cancellingIds=new Set(),activityIds=new Set();
  const parameterTools=window.PhotokiaVideoParameters;
  const parameterFields={lens:'videoLens',aperture:'videoAperture',lighting:'videoLighting',palette:'videoPalette',camera_movement:'videoCameraMovement',motion_strength:'videoMotionStrength',mood:'videoMood',resolution:'videoResolution',frame_rate:'videoFrameRate'};
  const parameterInput=()=>Object.fromEntries(Object.entries(parameterFields).map(([key,id])=>[key,el(id).value]));
  const status = (message, tone = 'info') => { el('videoStatus').textContent = message; el('videoStatus').dataset.tone = tone; };
  async function api(url, options = {}) {
    const { timeoutMs = 30000, ...fetchOptions } = options;
    const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { credentials: 'include', ...fetchOptions, signal: controller.signal });
      let data;
      try { data = await res.json(); }
      catch (error) {
        if (controller.signal.aborted) throw error;
        throw Object.assign(new Error('The video service returned an invalid response. Please try again.'), { status: res.ok ? 502 : res.status });
      }
      if (!res.ok) throw Object.assign(new Error(data.message || 'The video service is unavailable.'), { status: res.status });
      return data;
    } catch (error) {
      if (controller.signal.aborted) throw new Error('The video service took too long to respond. Please try again.');
      throw error;
    } finally { clearTimeout(timeout); }
  }
  function requestKey() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16)); bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
    const hex = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  }
  function sync() {
    const activeIds=new Set();for(const video of videos){const active=['queued','cancelling'].includes(video.state);if(active)activeIds.add(video.id);window.PhotokiaActivity?.set('video:'+video.id,{active,key:video.id,label:video.state==='cancelling'?'Stopping video generation':'Generating video',detail:video.status||'Waiting for the AI server',percent:video.state==='cancelling'?null:Number.isFinite(video.progress)&&video.progress>0?video.progress:null,estimated:true,progressId:'videoProgress-'+video.id,cancel:()=>cancelVideo(video),cancelling:cancellingIds.has(video.id)||video.state==='cancelling'});}
    for(const id of activityIds)if(!activeIds.has(id))window.PhotokiaActivity?.set('video:'+id,{active:false});activityIds.clear();for(const id of activeIds)activityIds.add(id);
    window.PhotokiaActivity?.set('video-submit',{active:busy,label:'Preparing video request',percent:null});
    el('videoRatio').querySelector('option[value="auto"]').disabled = !reference;
    const model = models.find(item => item.id === el('videoModel').value), queued = videos.some(video => ['queued','cancelling'].includes(video.state));
    const incompatible = reference && model?.mode === 'text', missing = model?.mode === 'image' && !reference,missingGuide=model?.requires_control_video&&!guideReference;
    el('videoEndControls').hidden=!model?.supports_end_frame;el('videoGuideControls').hidden=!model?.supports_control_video;
    let effective,parameterError='';
    try{effective=parameterTools.resolve(el('videoPrompt').value,{...parameterInput(),aspect_ratio:el('videoRatio').value,seconds:Number(el('videoDuration').value)},model?.fps||16);}catch(error){parameterError=error.message;}
    const selectedRatio=effective?.values.aspect_ratio||el('videoRatio').value;
    const seconds = effective?.values.seconds||Number(el('videoDuration').value), unsupportedDuration = seconds > (model?.max_seconds ?? 60);
    [...el('videoDuration').options].forEach(option => { option.disabled = Number(option.value) > (model?.max_seconds ?? 60); });
    el('videoSubmit').disabled = !ready || busy || loading || !model || incompatible || missing || unsupportedDuration || missingGuide || !!parameterError;
    el('videoSubmit').textContent = busy ? 'Starting video…' : queued ? 'Generate next video' : '✦ Generate video';
    el('videoSubmit').title = queued ? 'Checks whether the current video has finished before starting another.' : '';
    el('videoRefresh').disabled = !ready || busy || loading;
    el('videoPromptCount').textContent = `${el('videoPrompt').value.length.toLocaleString('en-US')} / 2,000`;
    const nativeFrame = model?.frame_sizes?.[selectedRatio],frame=nativeFrame&&effective?parameterTools.exportSize(nativeFrame[0],nativeFrame[1],effective.values.resolution):nativeFrame;
    const frameHint = selectedRatio === 'auto' ? ' The frame follows your photo without cropping.' : frame ? ` Output: ${frame[0]} × ${frame[1]}.` : '';
    let lengthHint = '';
    if (model && seconds > (model.max_segment_seconds||5)) {
      let sections = 1; const maxFrames = model.fps * (model.max_segment_seconds||5) + 1;
      while (sections * maxFrames - (sections - 1) * 5 < seconds * model.fps) sections++;
      const continuation = models.find(item => item.id === model.continuation_model);
      lengthHint = ` ${sections} connected sections, continuing from matching overlap frames.` + (model.mode === 'text' && continuation ? ` Later sections use ${continuation.name}.` : '');
    }
    el('videoModelHint').textContent = parameterError?parameterError:incompatible ? 'Choose a photo-to-video model or remove the starting photo.' : missing ? 'Add a starting photo to use this model.' : missingGuide ? 'Upload or select a motion-guide video for this model.' : unsupportedDuration ? (model?.single_segment?'This experimental workflow supports samples up to 5 seconds.':'This model needs an available photo-to-video model for longer clips. Choose another model or a shorter length.') : (model?.description || 'No compatible video models are currently available.') + frameHint + lengthHint;
    el('videoModelEvidence').textContent=model?.experimental?'Experimental · installed workflow checked · local quality and speed unmeasured · start with 2 seconds.':model?.benchmark?`Measured photo-animation sample: ${model.benchmark.seconds.toFixed(2)} seconds at ${model.benchmark.width} × ${model.benchmark.height} took ${Math.round(model.benchmark.wall_seconds)} seconds. One run, not a guarantee.`:model?'Workflow checked · full-size local quality and speed not benchmarked for this preset.':'';
    const overrideNames={aspect_ratio:'aspect ratio',seconds:'duration',resolution:'resolution',frame_rate:'frame rate',...parameterTools.creative};
    el('videoEffectiveSettings').textContent=parameterError?parameterError:effective?`Effective output: ${selectedRatio==='auto'?'match photo':selectedRatio} · ${effective.values.resolution==='native'?'native resolution':effective.values.resolution} · ${effective.output_fps} FPS · ${seconds} seconds.${effective.overrides.length?' Prompt overrides: '+effective.overrides.map(key=>`${overrideNames[key]||key}: ${String(effective.values[key]).slice(0,80)}`).join(' · ')+'.':''}`:'';
    el('videoFrameRate').querySelector('option[value="native"]').textContent=`Native model rate${model?' · '+model.fps+' FPS':''}`;
    for(const id of [...Object.values(parameterFields),'videoExampleSettings'])el(id).disabled=busy;
    for (const id of ['videoPhotoPick', 'videoPhotoFile', 'videoPhotoLibrary','videoPhotoLibraryToggle', 'videoPhotoRemove','videoEndPick','videoEndFile','videoEndLibrary','videoEndRemove','videoGuideLibrary','videoGuideFile','videoGuideMode','videoGuideRemove']) el(id).disabled = busy;
    if(busy)closePhotoPicker(false);
    el('videoForm').setAttribute('aria-busy', String(busy));
  }
  function saveDraft() {
    if (!draftKey) return;
    try { localStorage.setItem(draftKey, JSON.stringify({ prompt: el('videoPrompt').value, negative_prompt: el('videoNegative').value, model: el('videoModel').value, aspect_ratio: el('videoRatio').value, seconds: el('videoDuration').value,reference_image_id:reference?.imageId,end_image_id:endReference?.imageId,control_reference_id:guideReference?.id,control_mode:el('videoGuideMode').value,parameters:parameterInput() })); } catch (_) {}
  }
  function readDraft() {
    try { return JSON.parse(localStorage.getItem(draftKey) || 'null'); } catch (_) { return null; }
  }
  function applySettings(settings) {
    el('videoPrompt').value = (settings.prompt || '').slice(0, 2000); el('videoNegative').value = (settings.negative_prompt || '').slice(0, 2000);
    el('videoNegativeDetails').open = !!el('videoNegative').value;
    el('videoGuideMode').value=settings.control_mode==='prepared'?'prepared':'edges';
    const defaults=settings.parameter_defaults||settings.parameters||{};
    for(const [key,id]of Object.entries(parameterFields))el(id).value=defaults[key]||(['resolution','frame_rate'].includes(key)?'native':'');
    for (const [id, value] of [['videoModel', settings.model], ['videoRatio', defaults.aspect_ratio??settings.aspect_ratio], ['videoDuration', defaults.seconds??settings.seconds]]) {
      if ([...el(id).options].some(option => option.value === String(value))) el(id).value = String(value);
    }
    if (el('videoRatio').value === 'auto' && !reference) el('videoRatio').value = '16:9';
    sync();
  }
  function setReference(next, switchModel = true) {
    if (objectUrl) URL.revokeObjectURL(objectUrl); objectUrl = next?.file ? URL.createObjectURL(next.file) : null; reference = next;
    el('videoPhotoPreview').hidden = !next;
    el('videoPhotoEmpty').hidden=!!next;el('videoPhotoRemove').hidden=!next;el('videoPhotoName').hidden=!next;
    el('videoReferenceCard').dataset.selected=String(!!next);
    el('videoPhotoSelectionTitle').textContent=next?'Photo selected':'Add a photo to animate';
    el('videoPhotoHelp').textContent=next?(next.fromLibrary?'From your Library':'From your device'):'JPG, PNG, WebP or TIFF · up to 25 MB';
    if (next) { el('videoPhotoImage').hidden = false; el('videoPhotoImage').src = objectUrl || next.path.replace('/uploads/', '/uploads/thumb-'); } else el('videoPhotoImage').removeAttribute('src');
    el('videoPhotoName').textContent = next?.name || ''; el('videoPhotoName').title = next?.name || '';
    el('videoPhotoLibrary').value = next?.fromLibrary ? String(next.imageId) : '';
    syncPhotoPicker();
    if (!next?.file) el('videoPhotoFile').value = '';
    if (!next && el('videoRatio').value === 'auto') el('videoRatio').value = '16:9';
    if (next && switchModel && models.find(model => model.id === el('videoModel').value)?.mode === 'text') {
      const compatible = models.find(model => model.mode === 'both') || models.find(model => model.mode === 'image'); if (compatible) el('videoModel').value = compatible.id;
    }
    sync(); saveDraft();
  }
  el('videoPhotoImage').onerror = event => { event.target.hidden = true; };
  el('videoPhotoPick').onclick = () => el('videoPhotoFile').click();
  el('videoPhotoRemove').onclick = () => setReference(null);
  el('videoPhotoFile').onchange = event => {
    const file = event.target.files?.[0]; if (!file) return;
    if (file.size > 25 * 1024 * 1024 || !/\.(jpe?g|png|webp|tiff?)$/i.test(file.name)) {
      status('Choose a JPEG, PNG, WebP or TIFF photo, up to 25 MB.', 'error'); event.target.value = ''; return;
    }
    setReference({ file, name: file.name }); status('');
  };
  function photoThumbnail(photo){
    const icon=String(photo.icon_path||'');
    if(icon.startsWith('/uploads/icons/')||(photo.original_path===photo.current_path&&icon.startsWith('/uploads/thumb-')))return icon;
    const original=String(photo.original_path||'');return /^\/uploads\/[^/]+$/.test(original)?original.replace('/uploads/','/uploads/thumb-'):original;
  }
  function thumbnailImage(photo){
    const image=document.createElement('img');image.src=photoThumbnail(photo);image.loading='lazy';image.decoding='async';image.alt=photo.original_name||`Photo ${photo.id}`;
    image.onerror=()=>{const fallback=photo.original_path.replace('/uploads/','/uploads/thumb-');image.onerror=null;if(image.getAttribute('src')!==fallback)image.src=fallback;else{image.hidden=true;image.parentElement?.classList.add('photo-unavailable');}};
    return image;
  }
  function syncPhotoPicker(){
    el('videoPhotoLibraryToggle').setAttribute('aria-label','Choose starting photo from Library');
    for(const button of el('videoPhotoChoices').querySelectorAll('button[data-photo-id]'))button.setAttribute('aria-pressed',String(Number(button.dataset.photoId)===Number(reference?.imageId)));
  }
  function renderPhotoChoices(){
    const query=el('videoPhotoSearch').value.trim().toLocaleLowerCase(),matches=photos.filter(p=>!query||`${p.original_name||''} ${p.caption||''}`.toLocaleLowerCase().includes(query));
    el('videoPhotoChoices').replaceChildren(...matches.map(photo=>{
      const button=document.createElement('button');button.type='button';button.dataset.photoId=String(photo.id);button.title=photo.original_name||`Photo ${photo.id}`;button.setAttribute('aria-label',`Use starting photo: ${button.title}`);button.setAttribute('aria-pressed',String(Number(photo.id)===Number(reference?.imageId)));
      button.append(thumbnailImage(photo));button.onclick=()=>{if(busy)return;setReference({imageId:photo.id,path:photo.original_path,name:photo.original_name,fromLibrary:true});closePhotoPicker();status('');};return button;
    }));
    el('videoPhotoPickerEmpty').hidden=matches.length>0;el('videoPhotoPickerEmpty').textContent=photoLibraryError?'Library could not be loaded. Upload a photo or refresh the page.':photos.length?'No matching photos.':'Your Library is empty. Upload a starting photo to begin.';
  }
  function positionPhotoPicker(){
    const panel=el('videoPhotoPicker');if(panel.hidden)return;
    const rect=el('videoPhotoLibraryToggle').getBoundingClientRect(),width=Math.min(560,innerWidth-24);panel.style.width=width+'px';panel.style.left=Math.max(12,Math.min(rect.left,innerWidth-width-12))+'px';panel.style.top=Math.max(12,Math.min(rect.bottom+6,innerHeight-panel.offsetHeight-12))+'px';
  }
  function closePhotoPicker(restoreFocus=true){
    const panel=el('videoPhotoPicker');if(panel.hidden)return;panel.hidden=true;el('videoPhotoLibraryToggle').setAttribute('aria-expanded','false');if(restoreFocus)el('videoPhotoLibraryToggle').focus();
  }
  el('videoPhotoLibraryToggle').onclick=()=>{if(busy)return;if(!el('videoPhotoPicker').hidden){closePhotoPicker();return;}el('videoPhotoSearch').value='';renderPhotoChoices();el('videoPhotoPicker').hidden=false;el('videoPhotoLibraryToggle').setAttribute('aria-expanded','true');positionPhotoPicker();el('videoPhotoSearch').focus();};
  el('videoPhotoPickerClose').onclick=()=>closePhotoPicker();
  el('videoPhotoSearch').oninput=()=>{renderPhotoChoices();positionPhotoPicker();};
  el('videoPhotoSearch').onkeydown=event=>{if(event.key==='Enter'||event.key==='ArrowDown'){event.preventDefault();el('videoPhotoChoices').querySelector('button')?.focus();}};
  el('videoPhotoChoices').onkeydown=event=>{
    const buttons=[...el('videoPhotoChoices').querySelectorAll('button')],index=buttons.indexOf(document.activeElement);if(index<0)return;
    const columns=getComputedStyle(el('videoPhotoChoices')).gridTemplateColumns.split(' ').length,offset={ArrowLeft:-1,ArrowRight:1,ArrowUp:-columns,ArrowDown:columns}[event.key];
    if(offset!==undefined||event.key==='Home'||event.key==='End'){event.preventDefault();buttons[Math.max(0,Math.min(buttons.length-1,event.key==='Home'?0:event.key==='End'?buttons.length-1:index+offset))]?.focus();}
  };
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!el('videoPhotoPicker').hidden){event.preventDefault();closePhotoPicker();}});
  document.addEventListener('click',event=>{if(!el('videoPhotoPicker').hidden&&!el('videoPhotoPicker').contains(event.target)&&!el('videoPhotoLibraryToggle').contains(event.target))closePhotoPicker(false);});
  document.addEventListener('focusin',event=>{if(!el('videoPhotoPicker').hidden&&!el('videoPhotoPicker').contains(event.target)&&!el('videoPhotoLibraryToggle').contains(event.target))closePhotoPicker(false);});
  window.addEventListener('resize',positionPhotoPicker);window.addEventListener('scroll',positionPhotoPicker,{passive:true,capture:true});
  function setEndReference(next){
    if(endObjectUrl)URL.revokeObjectURL(endObjectUrl);endObjectUrl=next?.file?URL.createObjectURL(next.file):null;endReference=next;
    el('videoEndPreview').hidden=!next;el('videoEndName').textContent=next?.name||'';
    if(next)el('videoEndImage').src=endObjectUrl||next.path.replace('/uploads/','/uploads/thumb-');else el('videoEndImage').removeAttribute('src');
    el('videoEndLibrary').value=next?.fromLibrary?String(next.imageId):'';if(!next?.file)el('videoEndFile').value='';sync();saveDraft();
  }
  function setGuide(next){guideReference=next;el('videoGuideName').textContent=next?`Selected: ${next.name} · first 5 seconds · silent guide`:'';el('videoGuideRemove').hidden=!next;el('videoGuideLibrary').value=next?.id||'';sync();saveDraft();}
  function renderGuides(){el('videoGuideLibrary').replaceChildren(new Option('No guide / choose a saved guide…',''),...savedGuides.map(g=>new Option(g.name,g.id)));if(guideReference)el('videoGuideLibrary').value=guideReference.id;}
  el('videoEndPick').onclick=()=>el('videoEndFile').click();el('videoEndRemove').onclick=()=>setEndReference(null);
  el('videoEndFile').onchange=event=>{const file=event.target.files?.[0];if(!file)return;if(file.size>25*1024*1024||!/\.(jpe?g|png|webp|tiff?)$/i.test(file.name)){status('Choose a JPEG, PNG, WebP or TIFF photo, up to 25 MB.','error');event.target.value='';return;}setEndReference({file,name:file.name});};
  el('videoEndLibrary').onchange=event=>{const photo=photos.find(p=>String(p.id)===event.target.value);setEndReference(photo?{imageId:photo.id,path:photo.original_path,name:photo.original_name,fromLibrary:true}:null);};
  el('videoGuideLibrary').onchange=()=>setGuide(savedGuides.find(g=>g.id===el('videoGuideLibrary').value)||null);
  el('videoGuideMode').onchange=()=>{sync();saveDraft();};
  el('videoGuideFile').onchange=async event=>{
    const file=event.target.files?.[0];if(!file||busy)return;
    if(file.size>50*1024*1024||!/\.(mp4|mov|webm)$/i.test(file.name)){status('Choose MP4, MOV or WebM footage up to 50 MB.','error');event.target.value='';return;}
    busy=true;sync();status('Preparing your private motion guide…');
    try{const form=new FormData();form.append('video',file);const guide=await api('/api/videos/control-references',{method:'POST',body:form,timeoutMs:180000});savedGuides.unshift(guide);renderGuides();setGuide(guide);status('Motion guide saved. Its sound has been removed.');}
    catch(error){status(error.message,'error');}finally{busy=false;event.target.value='';sync();schedulePoll();}
  };
  el('videoGuideRemove').onclick=async()=>{if(!guideReference||busy)return;busy=true;sync();try{const id=guideReference.id;await api(`/api/videos/control-references/${id}`,{method:'DELETE'});savedGuides=savedGuides.filter(g=>g.id!==id);setGuide(null);renderGuides();status('Saved guide deleted.');}catch(error){status(error.message,'error');}finally{busy=false;sync();}};
  for (const id of ['videoPrompt', 'videoNegative', 'videoModel', 'videoRatio', 'videoDuration']) el(id).addEventListener(['videoPrompt', 'videoNegative'].includes(id) ? 'input' : 'change', () => { sync(); saveDraft(); });
  for(const id of Object.values(parameterFields))el(id).addEventListener(el(id).tagName==='SELECT'?'change':'input',()=>{sync();saveDraft();});
  el('videoExampleSettings').onclick=()=>{
    const example={lens:'50mm',aperture:'f/4',lighting:'Warm afternoon sunlight',palette:'Blush pink, ivory, golden amber',camera_movement:'Slow backward tracking',motion_strength:'Low to medium',mood:'Romantic, nostalgic, peaceful',resolution:'1080p',frame_rate:'24'};
    for(const [key,id]of Object.entries(parameterFields))el(id).value=example[key];el('videoRatio').value='16:9';el('videoDuration').value='10';sync();saveDraft();
  };
  el('videoForm').addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.isComposing) { event.preventDefault(); if (!event.repeat && !el('videoSubmit').disabled) el('videoForm').requestSubmit(); }
  });
  function reuse(video) {
    if (busy) return;
    const photo = photos.find(item => Number(item.id) === Number(video.reference_image_id));
    setReference(photo ? { imageId: photo.id, path: photo.original_path, name: photo.original_name, fromLibrary: true } : null, false);
    const end=photos.find(p=>Number(p.id)===Number(video.end_image_id));setEndReference(end?{imageId:end.id,path:end.original_path,name:end.original_name,fromLibrary:true}:null);setGuide(savedGuides.find(g=>g.id===video.control_reference_id)||null);
    applySettings(video); saveDraft();
    status(models.some(model => model.id === video.model) ? '' : 'The original model is unavailable. Choose another installed model.', models.some(model => model.id === video.model) ? 'info' : 'error');
    el('videoPrompt').focus();
  }
  async function cancelVideo(video){
    if(cancellingIds.has(video.id)||video.state==='cancelling')return;cancellingIds.add(video.id);++historyRevision;render();sync();
    try{const result=await api(`/api/videos/${video.id}/cancel`,{method:'POST'});videos=videos.map(item=>item.id===result.id?result:item);status(result.state==='saved'?'This video finished before cancellation. Your download is available.':result.state==='cancelled'?'Video generation cancelled.':'Cancelling video generation…');}
    catch(error){status('Unable to confirm cancellation: '+error.message,'error');}
    finally{cancellingIds.delete(video.id);render();sync();schedulePoll();}
  }
  function card(video) {
    const signature = JSON.stringify(video)+':'+cancellingIds.has(video.id), previous = cache.get(video.id); if (previous?.signature === signature) return previous.node;
    const article = document.createElement('article'); article.className = 'video-card'; article.dataset.id = video.id; article.dataset.state = video.state;
    const frame = document.createElement('div'); frame.className = 'video-frame'; frame.style.aspectRatio = `${video.width} / ${video.height}`;
    const copy = document.createElement('div'); copy.className = 'video-copy';
    if (video.path) {
      const player = document.createElement('video'); player.src = video.path; player.controls = true; player.playsInline = true; player.preload = 'none'; player.setAttribute('aria-label', video.prompt);
      if (video.reference_path) player.poster = video.reference_path.replace('/uploads/', '/uploads/thumb-');
      player.onerror = () => { if (!copy.querySelector('.video-playback-error')) { const error = document.createElement('p'); error.className = 'video-playback-error'; error.textContent = 'Playback could not load. Try Download or refresh the page.'; copy.append(error); } };
      frame.append(player);
    } else {
      const pending = document.createElement('div'); pending.className = 'generation-pending';
      const icon = document.createElement('span'); icon.className = 'generation-pending-icon'; icon.textContent = video.state === 'failed' ? '!' : '✦'; icon.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span'); label.textContent = video.state === 'failed' ? video.error || 'Video generation failed.' : video.status || 'Waiting to generate…'; pending.append(icon, label);
      if (['queued','cancelling'].includes(video.state)) {
        const progress = document.createElement('progress'); progress.max = 100;progress.id='videoProgress-'+video.id; progress.setAttribute('aria-label',video.state==='cancelling'?'Stopping video generation':'Video generation progress');
        if (video.state!=='cancelling'&&Number.isFinite(video.progress)) { progress.value = Math.max(0, Math.min(99, video.progress)); const percent = document.createElement('span'); percent.className = 'generation-progress-value'; percent.textContent = `${Math.round(progress.value)}%`; pending.append(percent); }
        pending.append(progress);
      }
      frame.append(pending);
    }
    const metadata = document.createElement('div'); metadata.className = 'video-card-meta';
    const model = document.createElement('span'); model.textContent = models.find(model => model.id === video.model)?.name || video.model;
    const size = document.createElement('span'); size.textContent = `${video.width} × ${video.height} · ${video.workflow_version >= 3 ? '' : '~'}${video.seconds}s · ${video.fps} fps${video.segment_count > 1 ? ` · ${video.segment_count} sections` : ''}`; metadata.append(model, size);
    const prompt = document.createElement('p'); prompt.className = 'video-card-prompt'; prompt.textContent = video.generation_prompt||video.prompt; prompt.title = video.prompt;
    const usedPrompt = document.createElement('details'); usedPrompt.className = 'used-prompt';
    const promptSummary = document.createElement('summary'); promptSummary.textContent = 'Used prompt';
    usedPrompt.append(promptSummary, prompt);
    copy.append(metadata, usedPrompt);
    if(video.parameters){const details=document.createElement('details'),summary=document.createElement('summary'),values=document.createElement('p');summary.textContent='Video parameters used';values.textContent=Object.entries(parameterTools.creative).filter(([key])=>video.parameters[key]).map(([key,label])=>`${label}: ${video.parameters[key]}`).join(' · ');details.append(summary,values);const native=document.createElement('p');native.textContent=`Native generation: ${video.render_width||video.width} × ${video.render_height||video.height} · ${video.native_fps||video.fps} FPS. Export: ${video.width} × ${video.height} · ${video.fps} FPS.`;details.append(native);copy.append(details);}
    if (video.state === 'saved' && (!video.workflow_version || video.workflow_version < 2)) {
      const note = document.createElement('p'); note.className = 'video-legacy-note'; note.textContent = 'Created with older video settings. Use settings to regenerate with the color and framing fixes.'; copy.append(note);
    }
    if (video.negative_prompt) { const negative = document.createElement('details'); negative.className = 'generation-group-negative'; const summary = document.createElement('summary'); summary.textContent = 'Negative prompt'; const p = document.createElement('p'); p.textContent = video.negative_prompt; negative.append(summary, p); copy.append(negative); }
    const actions = document.createElement('div'); actions.className = 'video-actions';
    const use = document.createElement('button'); use.type = 'button'; use.textContent = '↗ Use settings'; use.onclick = () => reuse(video); actions.append(use);
    if (video.path) { const download = document.createElement('a'); download.href = video.download; download.textContent = '↓ Download MP4'; actions.append(download); }
    if(['queued','cancelling'].includes(video.state)){const cancel=document.createElement('button');cancel.type='button';cancel.className='video-cancel';cancel.textContent=video.state==='cancelling'||cancellingIds.has(video.id)?'Cancelling…':'Cancel generation';cancel.disabled=video.state==='cancelling'||cancellingIds.has(video.id);cancel.onclick=()=>cancelVideo(video);actions.append(cancel);}
    if (video.can_resume) {
      const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = video.can_retry_export?'Retry export':'Retry unfinished section';
      retry.onclick = async () => {
        if (busy) return; busy = true; ++historyRevision; sync(); retry.disabled = true;
        try {
          const resumed = await api(`/api/videos/${video.id}/retry`, { method: 'POST', timeoutMs: 120000 });
          videos = videos.map(item => item.id === resumed.id ? resumed : item); render(); status(video.can_retry_export?'Retrying export from the saved sections.':'Resuming from the last completed section.');
        } catch (error) { status(error.message, 'error'); }
        finally { busy = false; retry.disabled = false; sync(); schedulePoll(); }
      };
      actions.append(retry);
    }
    if (!['queued','cancelling'].includes(video.state)) {
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'video-remove'; remove.textContent = 'Delete'; remove.setAttribute('aria-label', `Delete video: ${video.prompt}`);
      remove.onclick = () => { deleting = video; deleteFocus = remove; el('videoDeleteError').textContent = ''; el('videoDelete').showModal(); el('videoDeleteCancel').focus(); }; actions.append(remove);
    }
    copy.append(actions); article.append(frame, copy); cache.set(video.id, { signature, node: article }); return article;
  }
  function render() {
    const grid = el('videoResults'), nodes = videos.map(card);
    if (!nodes.length) {
      let empty = grid.querySelector('.generation-empty');
      if (!empty) { empty = document.createElement('div'); empty.className = 'generation-empty'; const icon = document.createElement('span'); icon.textContent = '▷'; icon.setAttribute('aria-hidden', 'true'); const title = document.createElement('h3'); title.textContent = 'Give your imagination a little motion.'; const hint = document.createElement('p'); hint.textContent = 'Describe a scene above, or add a photo to bring it to life. Your saved videos will appear here.'; empty.append(icon, title, hint); }
      nodes.push(empty);
    }
    nodes.forEach((node, index) => { if (grid.children[index] !== node) grid.insertBefore(node, grid.children[index] || null); });
    while (grid.children.length > nodes.length) { grid.lastElementChild.querySelector('video')?.pause(); grid.lastElementChild.remove(); }
    const ids = new Set(videos.map(video => video.id)); for (const id of cache.keys()) if (!ids.has(id)) cache.delete(id);
    const saved = videos.filter(video => video.state === 'saved').length, pending = videos.filter(video => ['queued','cancelling'].includes(video.state)).length, failed = videos.filter(video => video.state === 'failed').length;
    el('videoHistoryCount').textContent = videos.length ? `(${videos.length})` : '';
    el('videoHistorySummary').textContent = [saved ? `${saved} saved` : '', pending ? `${pending} generating` : '', failed ? `${failed} need attention` : ''].filter(Boolean).join(' · ') || 'Your next story starts here.';
    sync();
  }
  function schedulePoll() {
    clearTimeout(timer); if (!videos.some(video => ['queued','cancelling'].includes(video.state))) return;
    timer = setTimeout(pollHistory, 4000);
  }
  async function pollHistory() {
    if (polling || busy || loading) { schedulePoll(); return; }
    const previous = new Set(videos.filter(video => ['queued','cancelling'].includes(video.state)).map(video => video.id));
    if (!previous.size) return;
    polling = true;
    try {
      await loadHistory();
      if (!busy && !videos.some(video => ['queued','cancelling'].includes(video.state))) {
        const failed = videos.some(video => previous.has(video.id) && video.state === 'failed');
        status(failed ? 'The video could not be generated. Review the message below and try different settings.' : 'Your video is ready and saved to your account.', failed ? 'error' : 'success');
      }
    } catch (error) { status(`${error.message} Progress will be checked again.`, 'error'); }
    finally { polling = false; sync(); schedulePoll(); }
  }
  function resumePolling() {
    if (document.hidden || !ready || busy || loading || !videos.some(video => ['queued','cancelling'].includes(video.state))) return;
    clearTimeout(timer); void pollHistory();
  }
  document.addEventListener('visibilitychange', resumePolling);
  window.addEventListener('focus', resumePolling);
  window.addEventListener('online', resumePolling);
  async function loadHistory() {
    const revision = ++historyRevision;
    el('videoResults').setAttribute('aria-busy', 'true');
    try {
      const latest = await api('/api/videos');
      if (!Array.isArray(latest)) throw new Error('The video service returned invalid history. Please try again.');
      if (revision === historyRevision) {
        videos = latest;
        if (uncertain && latest.some(video => video.request_key === uncertain.key)) uncertain = null;
        render();
      }
    }
    catch (error) { if (revision === historyRevision) throw error; }
    finally { if (revision === historyRevision) el('videoResults').setAttribute('aria-busy', 'false'); }
  }
  async function loadModels() {
    const selected = el('videoModel').value, available = await api('/api/videos/models');
    if (!Array.isArray(available)) throw new Error('The video service returned an invalid model list. Please try again.');
    models = available;
    el('videoModel').replaceChildren(...models.map(model => new Option(model.name, model.id)));
    if (models.some(model => model.id === selected)) el('videoModel').value = selected;
    if (!models.length) { el('videoModel').add(new Option('No compatible models available', '')); status('No compatible video models are available on the AI server.', 'error'); }
    el('videoModel').disabled = !models.length;
  }
  el('videoRefresh').onclick = async () => {
    if (busy || loading) return; loading = true; sync(); status('');
    try { await loadModels(); await loadHistory(); }
    catch (error) { status(error.message, 'error'); }
    finally { loading = false; sync(); schedulePoll(); }
  };
  el('videoForm').onsubmit = async event => {
    event.preventDefault(); if (el('videoSubmit').disabled) return;
    const prompt = el('videoPrompt').value.trim(); if (!prompt) { status('Describe the video you want to create.', 'error'); el('videoPrompt').focus(); return; }
    const selectedReference = reference,selectedEnd=endReference,selectedGuide=guideReference,selectedModel=models.find(m=>m.id===el('videoModel').value), selected = { prompt, negative_prompt: el('videoNegative').value.trim(), model: el('videoModel').value, aspect_ratio: el('videoRatio').value, seconds: Number(el('videoDuration').value),parameters:parameterInput() };
    busy = true; ++historyRevision; sync(); saveDraft();
    try {
      if (videos.some(video => ['queued','cancelling'].includes(video.state))) {
        status('Checking the current video…');
        await loadHistory();
        if (videos.some(video => ['queued','cancelling'].includes(video.state))) {
          status('Your current video is still generating. You can start another as soon as it finishes.');
          return;
        }
      }
      if (selectedReference?.file && !selectedReference.imageId) {
        status('Uploading the starting photo…'); const form = new FormData(); form.append('photo', selectedReference.file);
        const uploaded = await api('/api/images/upload', { method: 'POST', body: form, timeoutMs: 120000 }); selectedReference.imageId = uploaded.imageId; selectedReference.path = uploaded.path;
      }
      if (selectedReference) selected.reference_image_id = selectedReference.imageId;
      if(selectedModel?.supports_end_frame&&selectedEnd){
        if(selectedEnd.file&&!selectedEnd.imageId){status('Uploading the ending photo…');const form=new FormData();form.append('photo',selectedEnd.file);const uploaded=await api('/api/images/upload',{method:'POST',body:form,timeoutMs:120000});selectedEnd.imageId=uploaded.imageId;selectedEnd.path=uploaded.path;}
        selected.end_image_id=selectedEnd.imageId;
      }
      if(selectedModel?.supports_control_video&&selectedGuide){selected.control_reference_id=selectedGuide.id;selected.control_mode=el('videoGuideMode').value;}
      saveDraft();
      const signature = JSON.stringify(selected), key = uncertain?.signature === signature ? uncertain.key : requestKey(); uncertain = { signature, key };
      status('Starting your video…');
      const video = await api('/api/videos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...selected, request_key: key }), timeoutMs: 120000 });
      ++historyRevision; el('videoResults').setAttribute('aria-busy', 'false');
      uncertain = null; videos = [video, ...videos.filter(item => item.id !== video.id)]; render();
      status(video.state === 'failed' ? video.error : 'Your video is generating. It will be saved automatically, even if you leave this page.', video.state === 'failed' ? 'error' : 'info');
    } catch (error) {
      if (error.status && error.status < 500) uncertain = null;
      status(error.message, 'error');
      try { await loadHistory(); } catch (_) { /* Retain the request key so retry cannot duplicate an accepted job. */ }
    } finally { busy = false; el('videoResults').setAttribute('aria-busy', 'false'); sync(); schedulePoll(); }
  };
  el('videoDeleteCancel').onclick = () => el('videoDelete').close();
  el('videoDelete').addEventListener('cancel', event => { if (el('videoDeleteAccept').disabled) event.preventDefault(); });
  el('videoDelete').addEventListener('close', () => { deleting = null; (deleteFocus?.isConnected ? deleteFocus : el('videoRefresh')).focus({ preventScroll: true }); deleteFocus = null; });
  el('videoDeleteAccept').onclick = async () => {
    if (!deleting) return; const target = deleting; el('videoDeleteAccept').disabled = true; el('videoDeleteCancel').disabled = true; el('videoDeleteError').textContent = '';
    try { await api(`/api/videos/${target.id}`, { method: 'DELETE' }); cache.get(target.id)?.node.querySelector('video')?.pause(); videos = videos.filter(video => video.id !== target.id); render(); el('videoDelete').close(); status('Video deleted.'); }
    catch (error) { el('videoDeleteError').textContent = error.message; }
    finally { el('videoDeleteAccept').disabled = false; el('videoDeleteCancel').disabled = false; }
  };
  el('heroLogout').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }); location.href = '/login.html'; };
  el('languageToggle').value = localStorage.getItem('ui_language') === 'vi' ? 'vi' : 'en'; document.documentElement.lang = el('languageToggle').value;
  el('languageToggle').onchange = event => { localStorage.setItem('ui_language', event.target.value); document.documentElement.lang = event.target.value; };
  (async () => {
    try {
      const user = await api('/api/auth/me'); if (user.force_password_change) { location.href = '/photo-tools.html'; return; }
      el('heroLogout').hidden = false; const admin = document.querySelector('.section-nav a[href="/admin.html"]'); if (admin) admin.hidden = user.role !== 'admin';
      draftKey = `photoStudio.videoDraft.${user.id}.v1`;
    } catch (error) { if ([401, 403].includes(error.status)) location.href = '/login.html?next=%2Fvideo.html'; else status(error.message, 'error'); return; }
    try {
      await loadModels();
      const draft = readDraft(); if (draft) applySettings(draft);
      try { photos = await api('/api/images'); photos.forEach(photo=>el('videoEndLibrary').add(new Option(photo.original_name||`Photo ${photo.id}`,String(photo.id))));renderPhotoChoices(); }
      catch (_) { photoLibraryError=true;renderPhotoChoices(); }
      try{savedGuides=await api('/api/videos/control-references');renderGuides();}catch(_){}
      const photo = photos.find(item => Number(item.id) === Number(new URLSearchParams(location.search).get('photo')||draft?.reference_image_id));
      const end=photos.find(p=>Number(p.id)===Number(draft?.end_image_id));if(end)setEndReference({imageId:end.id,path:end.original_path,name:end.original_name,fromLibrary:true});
      if(draft?.control_reference_id)setGuide(savedGuides.find(g=>g.id===draft.control_reference_id)||null);
      if (photo) setReference({ imageId: photo.id, path: photo.original_path, name: photo.original_name, fromLibrary: true });
      await loadHistory();
    } catch (error) { status(error.message, 'error'); el('videoHistorySummary').textContent = 'Unable to load video tools. Use refresh to try again.'; }
    finally { ready = true; el('videoResults').setAttribute('aria-busy', 'false'); sync(); schedulePoll(); }
  })();
})();
