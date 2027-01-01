(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const names = { song: 'Song', instrumental: 'Instrumental', effect: 'Sound effect', ambience: 'Ambience' };
  const icons = { song: '🎙️', instrumental: '🎹', effect: '🔊', ambience: '🌿' };
  const ideas = {
    song: [['Acoustic folk', 'A warm acoustic folk song about a journey home, gentle guitar, intimate vocals and a hopeful chorus.'], ['Dreamy pop', 'Dreamy pop with soft synths, a steady beat and expressive vocals, a nostalgic late-night mood.']],
    instrumental: [['Quiet piano', 'Warm acoustic piano with a gentle, reflective mood and spacious natural reverb, instrumental.'], ['Cinematic', 'A slowly building cinematic instrumental, warm strings, delicate piano and a sense of wonder.']],
    effect: [['Camera shutter', 'One crisp mechanical camera shutter click, close up, clean recording, no music or speech.'], ['Soft chime', 'One soft resonant glass chime fading gently into silence, clean recording, no music or speech.']],
    ambience: [['Rainy window', 'Steady gentle rain against a window, soft outdoor wind, calm atmosphere, no music or voices.'], ['Forest morning', 'A quiet forest at dawn, light birdsong, leaves rustling in a gentle breeze, no music or voices.']]
  };
  let models = [], tracks = [], ready = false, starting = false, writing = false, refreshing = false, polling = false, timer, draftKey, userId;
  let uncertain = null, previousLyrics = null, deleteTarget = null, deleteFocus = null, loaded = false;
  const cards = new Map();
  let voiceSamples=[],voiceBusy=false;
  const styleTemplates=window.PhotokiaMusicTemplates.styles,songTemplatePrompt=window.PhotokiaMusicTemplates.songPrompt;
  let previousTemplatePrompt=null,lastTemplatePrompt=null,templateConfirming=false;
  const kind = () => document.querySelector('input[name=kind]:checked').value;
  const active = track => ['pending','queued'].includes(track.state);
  const status = (message, tone = 'info') => { el('audioStatus').textContent = message; el('audioStatus').dataset.tone = tone; };
  const storage = { get(key) { try { return localStorage.getItem(key); } catch (_) { return null; } }, set(key,value) { try { localStorage.setItem(key,value); } catch (_) {} } };
  function requestKey() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16)); bytes[6]=(bytes[6]&15)|64; bytes[8]=(bytes[8]&63)|128;
    const hex = [...bytes].map(value=>value.toString(16).padStart(2,'0')).join('');
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  }
  async function api(url, options = {}) {
    const { timeoutMs = 45000, ...init } = options;
    const controller = new AbortController(), timeout = setTimeout(()=>controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { credentials:'include', ...init, signal:controller.signal });
      let body; try { body = await res.json(); } catch (_) { throw new Error('The audio service returned an invalid response. Use refresh to reconnect.'); }
      if (!res.ok) throw Object.assign(new Error(body.message || 'Audio service is unavailable.'), { status:res.status });
      return body;
    } catch (error) { if (controller.signal.aborted) throw new Error('The server took too long to respond. Refresh to check whether the request was accepted.'); throw error; }
    finally { clearTimeout(timeout); }
  }
  const post = (url, body, timeoutMs) => api(url, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body), timeoutMs });
  function settings() {
    return { title:el('audioTitle').value.trim(), prompt:el('audioPrompt').value.trim(), lyrics:kind()==='song'?el('audioLyrics').value.trim():'', kind:kind(), seconds:Number(el('audioSeconds').value), bpm:Number(el('audioBpm').value), language:el('audioLanguage').value, key:el('audioKey').value, ...(kind()==='song'?{vocal_range:el('audioVocalRange').value,vocal_tone:el('audioVocalTone').value,vocal_delivery:el('audioVocalDelivery').value,...(el('audioVoiceSelect').value?{voice_reference_id:el('audioVoiceSelect').value}:{})}:{}) };
  }
  function saveDraft() { if (draftKey) storage.set(draftKey,JSON.stringify({ ...settings(), lyrics:el('audioLyrics').value })); }
  function sync() {
    window.PhotokiaActivity?.set('audio-submit',{active:starting,label:'Submitting audio generation',percent:null});
    window.PhotokiaActivity?.set('audio-lyrics',{active:writing,label:'Writing lyrics',detail:'The AI server is working on your text.',percent:null});
    window.PhotokiaActivity?.set('audio-voice',{active:voiceBusy,label:'Updating voice reference',percent:null});
    const selected = kind(), musical = ['song','instrumental'].includes(selected), model = models.find(item=>item.kinds.includes(selected));
    el('audioVocalStyle').hidden = selected !== 'song'; el('audioVoiceReference').hidden = selected !== 'song';
    el('audioLyricsSection').hidden = selected !== 'song'; el('audioLyrics').required = selected === 'song'; el('audioLyrics').disabled = selected !== 'song' || writing || starting;
    el('audioTempoLabel').hidden = !musical; el('audioBpm').disabled = !musical || starting;
    el('audioAdvanced').hidden = !musical; el('audioLanguage').disabled = selected !== 'song' || starting;
    el('audioLanguageLabel').hidden = selected !== 'song';
    const maximum = musical ? 600 : 47, minimum = musical ? 10 : 1;
    el('audioSeconds').min = String(minimum); el('audioSeconds').max = String(maximum); el('audioDurationLimit').textContent = `${minimum}–${maximum} sec`;
    el('audioModelName').textContent = model?.name || 'Model unavailable';
    el('audioSubmit').disabled = !ready || !model || starting || writing || voiceBusy || tracks.some(active);
    el('audioSubmit').textContent = starting ? 'Starting…' : `✦ Create ${selected==='effect'?'sound effect':selected==='ambience'?'ambience':selected==='instrumental'?'music':'song'}`;
    el('audioSubmit').title = tracks.some(active) ? 'Your current audio will finish before you can start another.' : '';
    el('audioWriteLyrics').disabled = !ready || writing || starting;
    el('audioWriteLyrics').textContent = writing ? 'Writing lyrics…' : '✨ Write lyrics';
    el('audioLyricsRevert').hidden = previousLyrics === null; el('audioLyricsRevert').disabled = writing || starting;
    el('audioPromptCount').textContent = `${el('audioPrompt').value.length.toLocaleString('en-US')} / 2,000`;
    el('audioForm').setAttribute('aria-busy', String(starting || writing));
    for (const input of el('audioForm').querySelectorAll('input:not(#audioBpm),select:not(#audioLanguage),#audioPrompt')) input.disabled = starting;
    for (const button of el('audioExamples').querySelectorAll('button')) button.disabled = starting || writing;
    el('audioRefresh').disabled = !ready || refreshing || starting;
    el('audioVoiceUpload').disabled = voiceBusy || starting; el('audioVoiceRemove').disabled = voiceBusy || starting || tracks.some(active);
    const template=styleTemplates.find(item=>item.id===el('audioStyleTemplate').value);
    el('audioStyleTemplates').hidden=selected!=='song';el('audioStyleTemplate').disabled=!ready||starting||writing;
    el('audioUndoTemplate').disabled=!ready||starting||writing;
    el('audioUndoTemplate').hidden=previousTemplatePrompt===null;el('audioTemplatePreview').hidden=!template;el('audioTemplatePreview').textContent=template?.hint||'';
  }
  function modeChanged(clamp = true) {
    const value = kind(); el('audioPromptLabel').textContent = value==='song'?'Describe your song':value==='instrumental'?'Describe your music':value==='effect'?'Describe the sound':'Describe the atmosphere';
    el('audioPrompt').placeholder = ideas[value][0][1];
    if (clamp) el('audioSeconds').value = String(Math.max(['song','instrumental'].includes(value)?10:1,Math.min(['song','instrumental'].includes(value)?600:47,Number(el('audioSeconds').value)||10)));
    el('audioExamples').replaceChildren();
    for (const [label,prompt] of ideas[value]) {
      const button=document.createElement('button');button.type='button';button.className='ghost';button.textContent=label;button.title='Use this starting idea';
      button.onclick=()=>{el('audioPrompt').value=prompt;el('audioPrompt').focus();sync();saveDraft();};el('audioExamples').append(button);
    }
    sync();
  }
  function applySettings(track) {
    previousTemplatePrompt=null;lastTemplatePrompt=null;
    const choice=document.querySelector(`input[name=kind][value="${track.kind}"]`);if(choice)choice.checked=true;
    for(const [field,key] of [['audioTitle','title'],['audioPrompt','prompt'],['audioLyrics','lyrics'],['audioSeconds','seconds'],['audioBpm','bpm'],['audioLanguage','language'],['audioKey','key']])if(track[key]!==undefined)el(field).value=String(track[key]);
    for (const [id,field] of [['audioVocalRange','vocal_range'],['audioVocalTone','vocal_tone'],['audioVocalDelivery','vocal_delivery']]) el(id).value = track[field] || 'auto';
    el('audioVoiceSelect').value = voiceSamples.some(sample=>sample.id===track.voice_reference_id)?track.voice_reference_id:'';syncVoicePreview();
    el('audioStyleTemplate').value=styleTemplates.find(item=>songTemplatePrompt(item)===el('audioPrompt').value)?.id||'';
    previousLyrics=null;modeChanged();saveDraft();
  }
  function confirmTemplate(title,message,action){
    if(templateConfirming)return Promise.resolve(false);templateConfirming=true;
    const dialog=el('audioTemplateConfirm'),focus=document.activeElement;el('audioTemplateConfirmTitle').textContent=title;el('audioTemplateConfirmMessage').textContent=message;el('audioTemplateAccept').textContent=action;
    return new Promise(resolve=>{let settled=false;const finish=accepted=>{if(settled)return;settled=true;dialog.close();templateConfirming=false;if(focus?.isConnected&&!focus.disabled)focus.focus();resolve(accepted);};
      el('audioTemplateCancel').onclick=()=>finish(false);el('audioTemplateAccept').onclick=()=>finish(true);dialog.oncancel=event=>{event.preventDefault();finish(false);};dialog.showModal();el('audioTemplateCancel').focus();
    });
  }
  for(const template of styleTemplates)el('audioStyleTemplate').add(new Option(template.name,template.id));
  el('audioStyleTemplate').onchange=async()=>{
    sync();
    if(!ready||starting||writing||kind()!=='song')return;const template=styleTemplates.find(item=>item.id===el('audioStyleTemplate').value);if(!template)return;
    const old=el('audioPrompt').value,prompt=songTemplatePrompt(template);if(old===prompt)return;
    if(old.trim()&&!styleTemplates.some(item=>songTemplatePrompt(item)===old)&&!await confirmTemplate('Replace song description?','Use the '+template.name+' starting prompt instead of your current description. Your lyrics stay unchanged.','Replace description')){el('audioStyleTemplate').value='';sync();saveDraft();return;}
    previousTemplatePrompt=old;lastTemplatePrompt=prompt;el('audioPrompt').value=prompt;sync();saveDraft();status(template.name+' template applied. Edit the description and lyrics before creating your song.');
  };
  el('audioUndoTemplate').onclick=async()=>{
    if(previousTemplatePrompt===null||starting||writing)return;
    if(el('audioPrompt').value!==lastTemplatePrompt&&!await confirmTemplate('Restore previous description?','Restore the description from before the template. Edits made afterward will be discarded; your lyrics stay unchanged.','Restore description'))return;
    el('audioPrompt').value=previousTemplatePrompt;previousTemplatePrompt=null;lastTemplatePrompt=null;el('audioStyleTemplate').value=styleTemplates.find(item=>songTemplatePrompt(item)===el('audioPrompt').value)?.id||'';sync();saveDraft();status('Previous song description restored.');
  };
  function action(label, icon, run) {
    const button=document.createElement('button');button.type='button';button.textContent=icon;button.title=label;button.setAttribute('aria-label',label);button.onclick=run;return button;
  }
  function buildCard(track) {
    const article=document.createElement('article');article.className='audio-card';article.dataset.id=track.id;
    const header=document.createElement('div');header.className='audio-card-header';
    const art=document.createElement('div');art.className='audio-art';art.textContent=icons[track.kind];art.setAttribute('aria-hidden','true');
    const copy=document.createElement('div');copy.className='audio-card-title';
    const title=document.createElement('h3');title.textContent=track.title;
    const meta=document.createElement('div');meta.className='audio-card-meta';const date=new Date(track.created_at);meta.textContent=`${names[track.kind]} · ${track.seconds}s · ${Number.isNaN(date.getTime())?'':date.toLocaleDateString(undefined,{month:'short',day:'numeric'})}`;
    copy.append(title,meta);const actions=document.createElement('div');actions.className='audio-card-actions';
    actions.append(action('Reuse these settings','↶',()=>{if(starting||writing)return;applySettings(track);el('audioPrompt').scrollIntoView({block:'center',behavior:'smooth'});el('audioPrompt').focus();status('Settings restored. Edit them or create a new variation.');}));
    if(track.state==='saved') {
      const download=document.createElement('a');download.href=track.download;download.textContent='📥';download.title='Download MP3';download.setAttribute('aria-label','Download MP3');actions.append(download);
      actions.append(action('Use in a slideshow','🎞️',async()=>{
        status('Preparing this track for your slideshow…');
        try {await post(`/api/audio/${track.id}/share`,{});location.href=`/slideshow.html?audio=${encodeURIComponent(track.id)}`;}
        catch(error){status(error.message,'error');}
      }));
    }
    if(!active(track))actions.append(action('Delete track','🗑️',event=>{deleteTarget=track;deleteFocus=event.currentTarget;el('audioDeleteError').textContent='';el('audioDelete').showModal();}));
    header.append(art,copy,actions);article.append(header);
    if(track.state==='saved'){
      const audio=document.createElement('audio');audio.controls=true;audio.preload='none';audio.src=track.path;audio.setAttribute('aria-label',`Listen to ${track.title}`);article.append(audio);
    }else if(active(track)){
      const progress=document.createElement('div');progress.className='audio-card-progress';const spinner=document.createElement('span');spinner.className='audio-spinner';spinner.setAttribute('aria-hidden','true');const text=document.createElement('span');text.textContent=track.status;progress.append(spinner,text);const meter=document.createElement('progress');meter.className='audio-generation-meter';meter.max=100;meter.setAttribute('aria-label','Creating '+(track.title||'audio'));if(Number.isFinite(track.progress))meter.value=Math.min(99,Math.max(0,track.progress));progress.append(meter);article.append(progress);
    }else{
      const error=document.createElement('p');error.className='audio-card-error';error.textContent=track.error||'Audio could not be created.';article.append(error);
    }
    const details=document.createElement('details'),summary=document.createElement('summary'),prompt=document.createElement('p');summary.textContent='Description & settings';prompt.textContent=track.prompt;details.append(summary,prompt);
    if(track.lyrics){const lyrics=document.createElement('p');lyrics.textContent=track.lyrics;details.append(lyrics);}
    const voice=document.createElement('p');voice.textContent=[track.vocal_range,track.vocal_tone,track.vocal_delivery].filter(Boolean).map(value=>value.replaceAll('_',' ')).join(' · ');if(voice.textContent)details.append(voice);
    const model=document.createElement('p');model.textContent=`${track.model==='ace-step-1.5'?'ACE-Step 1.5 Turbo':'Stable Audio Open 1.0'}${['song','instrumental'].includes(track.kind)?` · ${track.bpm} BPM · ${track.key}`:''} · Seed ${track.seed}`;details.append(model);article.append(details);return article;
  }
  function arrange(container, nodes) {
    const keep=new Set(nodes);
    [...container.children].forEach(child=>{if(!keep.has(child)){child.querySelector('audio')?.pause();child.remove();}});
    nodes.forEach((node,index)=>{if(container.children[index]!==node)container.insertBefore(node,container.children[index]||null);});
  }
  function render() {
    const query=el('audioSearch').value.trim().toLowerCase(),filter=el('audioFilter').value;
    const visible=tracks.filter(track=>!active(track)&&(filter==='all'||filter===track.kind)&&`${track.title} ${track.prompt}`.toLowerCase().includes(query));
    const nodesFor=list=>list.map(track=>{
      const signature=JSON.stringify(track),cached=cards.get(track.id);
      if(cached?.signature===signature)return cached.node;
      const node=buildCard(track);cards.set(track.id,{signature,node});return node;
    });
    arrange(el('audioActive'),nodesFor(tracks.filter(active)));arrange(el('audioResults'),nodesFor(visible));
    for(const [id]of cards)if(!tracks.some(track=>track.id===id))cards.delete(id);
    el('audioCount').textContent=String(tracks.filter(track=>track.state==='saved').length);
    el('audioEmpty').hidden=!loaded||tracks.length>0;
    el('audioLibraryStatus').textContent=!loaded?'Loading your audio…':!visible.length&&tracks.some(track=>!active(track))?'No tracks match your search.':tracks.some(active)?'Your audio continues creating even if you leave this page.':tracks.length?'Preview, download, or add a track to your slideshow.':'';
    el('audioResults').setAttribute('aria-busy','false');sync();
  }
  async function loadModels() {
    const data=await api('/api/audio/models');models=data.models||[];
    el('audioConnection').textContent=models.length?'AI server connected':'Models unavailable';el('audioConnection').dataset.ready=String(models.length>0);sync();
  }
  async function loadHistory() {tracks=await api('/api/audio');loaded=true;render();}
  function schedule() {clearTimeout(timer);if(tracks.some(active)&&!document.hidden)timer=setTimeout(poll,5000);}
  async function poll() {if(polling||starting)return schedule();polling=true;try{await loadHistory();}catch(error){el('audioLibraryStatus').textContent=error.message;}finally{polling=false;schedule();}}
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTimeout(timer);else if(ready&&!starting)poll();});
  document.addEventListener('play',event=>{if(event.target.tagName==='AUDIO')document.querySelectorAll('.audio-card audio').forEach(audio=>{if(audio!==event.target)audio.pause();});},true);
  for(const input of el('audioForm').querySelectorAll('input,textarea,select'))input.addEventListener('input',()=>{if(input.name==='kind')modeChanged();sync();saveDraft();});
  el('audioSearch').oninput=render;el('audioFilter').onchange=render;
  el('audioWriteLyrics').onclick=async()=>{
    if(writing||starting)return;
    const prompt=el('audioPrompt').value.trim(),seconds=Number(el('audioSeconds').value);
    if(!prompt){status('Describe the song first so AI can write lyrics for your idea.','error');el('audioPrompt').focus();return;}
    if(!el('audioSeconds').reportValidity())return;
    const original=el('audioLyrics').value;writing=true;sync();status('Writing original lyrics on your AI server…');
    try{const result=await post('/api/audio/lyrics',{prompt,seconds,language:el('audioLanguage').value},100000);previousLyrics=original;el('audioLyrics').value=result.lyrics;saveDraft();status('Your lyrics are ready. Review or edit them before creating the song.');}
    catch(error){status(error.message,'error');}finally{writing=false;sync();}
  };
  el('audioLyricsRevert').onclick=()=>{if(previousLyrics===null)return;el('audioLyrics').value=previousLyrics;previousLyrics=null;sync();saveDraft();status('Previous lyrics restored.');};
  el('audioForm').onsubmit=async event=>{
    event.preventDefault();if(el('audioSubmit').disabled)return;
    const selected=settings();if(!selected.prompt||!el('audioForm').reportValidity())return;
    const signature=JSON.stringify(selected),key=uncertain?.signature===signature?uncertain.key:requestKey();uncertain={signature,key};
    starting=true;sync();saveDraft();status('Sending your idea to the AI server…');
    try{
      const track=await post('/api/audio',{...selected,request_key:key},60000);uncertain=null;tracks=[track,...tracks.filter(item=>item.id!==track.id)];loaded=true;render();
      status(track.state==='failed'?track.error:'Your audio is queued and will be saved automatically.',track.state==='failed'?'error':'info');
    }catch(error){if(error.status&&error.status<500)uncertain=null;status(error.message,'error');try{await loadHistory();}catch(_){} }
    finally{starting=false;sync();schedule();}
  };
  el('audioRefresh').onclick=async()=>{
    if(refreshing||starting)return;refreshing=true;sync();
    const results=await Promise.allSettled([loadModels(),loadHistory(),loadVoiceSamples()]);const error=results.find(result=>result.status==='rejected');
    if(error)status(error.reason.message,'error');else status('Audio and model connection refreshed.');refreshing=false;sync();schedule();
  };
  el('audioDeleteCancel').onclick=()=>el('audioDelete').close();
  el('audioDelete').addEventListener('cancel',event=>{if(el('audioDeleteConfirm').disabled)event.preventDefault();});
  el('audioDelete').addEventListener('close',()=>{deleteTarget=null;(deleteFocus?.isConnected?deleteFocus:el('audioRefresh')).focus({preventScroll:true});deleteFocus=null;});
  el('audioDeleteConfirm').onclick=async()=>{
    if(!deleteTarget||el('audioDeleteConfirm').disabled)return;const target=deleteTarget;el('audioDeleteConfirm').disabled=true;el('audioDeleteCancel').disabled=true;
    try{await api(`/api/audio/${target.id}`,{method:'DELETE'});tracks=tracks.filter(track=>track.id!==target.id);render();el('audioDelete').close();status('Track deleted.');}
    catch(error){el('audioDeleteError').textContent=error.message;}
    finally{el('audioDeleteConfirm').disabled=false;el('audioDeleteCancel').disabled=false;}
  };
  async function loadVoiceSamples(){
    const selected=el('audioVoiceSelect').value;voiceSamples=await api('/api/audio/voices');
    el('audioVoiceSelect').replaceChildren(new Option('No reference · use vocal style',''));
    for(const sample of voiceSamples)el('audioVoiceSelect').add(new Option(sample.name,sample.id));
    el('audioVoiceSelect').value=voiceSamples.some(sample=>sample.id===selected)?selected:'';syncVoicePreview();
  }
  function syncVoicePreview(){
    const sample=voiceSamples.find(item=>item.id===el('audioVoiceSelect').value),preview=el('audioVoicePreview');preview.pause();preview.hidden=!sample;
    if(sample)preview.src=sample.url;else preview.removeAttribute('src');el('audioVoiceRemove').hidden=!sample;
  }
  el('audioVoiceSelect').addEventListener('change',()=>{syncVoicePreview();saveDraft();});
  el('audioVoiceUpload').onclick=async()=>{
    if(voiceBusy||starting)return;const file=el('audioVoiceFile').files[0],name=el('audioVoiceName').value.trim();
    if(!file||!name||!el('audioVoiceConsent').checked){el('audioVoiceStatus').textContent='Choose a recording, give it a name, and confirm permission.';return;}
    if(file.size>25*1024*1024){el('audioVoiceStatus').textContent='Use an audio file up to 25 MB.';return;}
    voiceBusy=true;sync();el('audioVoiceStatus').textContent='Checking and saving your sample…';
    try{const data=new FormData();data.append('voice',file);data.append('name',name);data.append('consent','true');const sample=await api('/api/audio/voices',{method:'POST',body:data,timeoutMs:90000});await loadVoiceSamples();el('audioVoiceSelect').value=sample.id;syncVoicePreview();saveDraft();el('audioVoiceFile').value='';el('audioVoiceConsent').checked=false;el('audioVoiceStatus').textContent='Sample saved and selected. Generate a new song to use it.';}
    catch(error){el('audioVoiceStatus').textContent=error.message;}finally{voiceBusy=false;sync();}
  };
  el('audioVoiceRemove').onclick=()=>{if(voiceBusy)return;el('audioVoiceDeleteError').textContent='';el('audioVoiceDelete').showModal();};
  el('audioVoiceDeleteCancel').onclick=()=>el('audioVoiceDelete').close();
  el('audioVoiceDelete').addEventListener('cancel',event=>{if(voiceBusy)event.preventDefault();});
  el('audioVoiceDeleteConfirm').onclick=async()=>{
    const id=el('audioVoiceSelect').value;if(!id||voiceBusy)return;voiceBusy=true;sync();el('audioVoiceDeleteConfirm').disabled=true;el('audioVoiceDeleteCancel').disabled=true;
    try{await api('/api/audio/voices/'+encodeURIComponent(id),{method:'DELETE'});await loadVoiceSamples();saveDraft();el('audioVoiceDelete').close();el('audioVoiceStatus').textContent='Sample removed from your library.';}
    catch(error){el('audioVoiceDeleteError').textContent=error.message;}finally{voiceBusy=false;el('audioVoiceDeleteConfirm').disabled=false;el('audioVoiceDeleteCancel').disabled=false;sync();}
  };
  el('heroLogout').onclick=async()=>{await post('/api/auth/logout',{});location.href='/login.html';};
  el('languageToggle').value=storage.get('ui_language')==='vi'?'vi':'en';document.documentElement.lang=el('languageToggle').value;
  el('languageToggle').onchange=event=>{storage.set('ui_language',event.target.value);document.documentElement.lang=event.target.value;};
  modeChanged();
  (async()=>{
    try{const user=await api('/api/auth/me');if(user.force_password_change){location.href='/photo-tools.html';return;}userId=user.id;el('heroLogout').hidden=false;document.querySelector('.section-nav a[href="/admin.html"]').hidden=user.role!=='admin';draftKey=`photoStudio.audioDraft.${userId}.v1`;await loadVoiceSamples();try{const draft=JSON.parse(storage.get(draftKey));if(draft)applySettings(draft);}catch(_){} }
    catch(error){if([401,403].includes(error.status))location.href='/login.html?next=%2Faudio.html';else status(error.message,'error');return;}
    const results=await Promise.allSettled([loadModels(),loadHistory()]);const error=results.find(result=>result.status==='rejected');if(error){status(error.reason.message,'error');el('audioLibraryStatus').textContent='Use refresh to reconnect. Your saved tracks are kept.';}
    ready=true;sync();schedule();
  })();
})();
