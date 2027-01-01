(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const names = { song: 'Song', instrumental: 'Instrumental', effect: 'Sound effect', ambience: 'Ambience' };
  const icons = { song: '🎙️', instrumental: '🎹', effect: '🔊', ambience: '🌿' };
  const ideas = {
    song: [
      ['Homecoming', 'A hopeful story about returning home after many years and reconnecting with loved ones.'],
      ['After the rain', 'A quiet reflection on loss, finding courage and beginning again after a difficult time.'],
      ['First love', 'Remembering the shy excitement of a first love, small shared moments and feelings that remain years later.'],
      ['Unspoken feelings', 'Two people care deeply for each other but struggle to say it, until a small act of kindness reveals what words cannot.'],
      ['Long-distance love', 'Two lovers in different places stay connected through messages, familiar memories and the promise of meeting again.'],
      ['Old photographs', 'Looking through old photographs brings back the people, places and ordinary moments that shaped a life.'],
      ['Mother’s love', 'An adult child remembers a mother’s quiet sacrifices, everyday care and the comfort of her voice.'],
      ['A father’s hands', 'A tribute to a father whose hardworking hands and simple acts of care taught patience, courage and love.'],
      ['Lifelong friends', 'Friends grow older and follow different paths, yet their shared laughter and loyalty bring them back together.'],
      ['Wedding day', 'Two people celebrate choosing a life together, promising companionship through everyday joys and difficult seasons.'],
      ['City at midnight', 'Someone walks through a city late at night, reflecting on loneliness, passing strangers and the possibility of connection.'],
      ['Childhood memories', 'Remembering a childhood neighborhood, familiar games, family meals and the bittersweet feeling of growing up.'],
      ['Chasing a dream', 'A person keeps pursuing a meaningful dream despite setbacks, learning to value small steps and the people who believe in them.'],
      ['A fresh start', 'After a difficult chapter, someone makes a small brave decision and discovers hope in an unfamiliar beginning.'],
      ['Letting go', 'Saying goodbye to a relationship with tenderness, accepting what cannot be changed and finding peace without blame.'],
      ['Thank you', 'Expressing gratitude to someone whose kindness made a difference, especially through small moments they may never have noticed.'],
      ['Birthday wish', 'A warm birthday message celebrating a loved one’s journey, shared memories and hopes for the year ahead.'],
      ['Passing seasons', 'The changing seasons mirror a relationship growing from excitement through uncertainty into a deeper, steadier connection.']
    ],
    instrumental: [['Quiet piano', 'Warm acoustic piano with a gentle, reflective mood and spacious natural reverb, instrumental.'], ['Cinematic', 'A slowly building cinematic instrumental, warm strings, delicate piano and a sense of wonder.']],
    effect: [['Camera shutter', 'One crisp mechanical camera shutter click, close up, clean recording, no music or speech.'], ['Soft chime', 'One soft resonant glass chime fading gently into silence, clean recording, no music or speech.']],
    ambience: [['Rainy window', 'Steady gentle rain against a window, soft outdoor wind, calm atmosphere, no music or voices.'], ['Forest morning', 'A quiet forest at dawn, light birdsong, leaves rustling in a gentle breeze, no music or voices.']]
  };
  let models = [], tracks = [], ready = false, starting = false, writing = false, refreshing = false, polling = false, timer, draftKey, userId;
  let uncertain = null, previousLyrics = null, deleteTarget = null, deleteFocus = null, loaded = false;
  const cards = new Map();
  const lastConfirmed = new Map();
  let elapsedTimer;
  let voiceSamples=[],voiceBusy=false;
  const styleTemplates=window.PhotokiaMusicTemplates.styles,songTemplatePrompt=window.PhotokiaMusicTemplates.songPrompt;
  let previousStyle=null;
  const musicSettings=window.PhotokiaMusicSettings;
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
  const instrumentOptions=window.PhotokiaAudioInstruments;
  const selectedInstruments=()=>[...document.querySelectorAll('#audioInstrumentChoices input:checked')].map(input=>input.value);
  for(const group of instrumentOptions.groups){
    const fieldset=document.createElement('fieldset');fieldset.className='audio-instrument-group';
    const legend=document.createElement('legend');legend.textContent=group.name;fieldset.append(legend);
    for(const item of group.items){const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.name='instrument';input.value=item[0];label.append(input,document.createTextNode(item[1]));fieldset.append(label);}
    el('audioInstrumentChoices').append(fieldset);
  }
  function settings() {
    const musical=['song','instrumental'].includes(kind()), content=el('audioPrompt').value.trim(),style=el('audioCustomStyle').value.trim();
    return { title:el('audioTitle').value.trim(), prompt:musical?musicSettings.compose(style,content,el('audioInstrumentMode').value,selectedInstruments()):content, ...(musical?{content,style_prompt:style,instrument_mode:el('audioInstrumentMode').value,instruments:selectedInstruments(),style_id:el('audioStyleTemplate').value,tempo_mode:el('audioTempoMode').value,key_mode:el('audioKeyMode').value}:{}), lyrics:kind()==='song'?el('audioLyrics').value.trim():'', kind:kind(), ...(kind()==='song'&&el('audioDurationMode').value==='auto'?{duration_mode:'auto'}:{}), seconds:kind()==='song'&&el('audioDurationMode').value==='auto'?window.PhotokiaAudioDuration.estimate(el('audioLyrics').value,Number(el('audioBpm').value),el('audioLanguage').value):Number(el('audioSeconds').value), bpm:Number(el('audioBpm').value), language:el('audioLanguage').value, key:el('audioKey').value, ...(kind()==='song'?{vocal_range:el('audioVocalRange').value,vocal_tone:el('audioVocalTone').value,vocal_delivery:el('audioVocalDelivery').value,...(el('audioVoiceSelect').value?{voice_reference_id:el('audioVoiceSelect').value}:{})}:{}) };
  }
  function saveDraft() { if (draftKey) storage.set(draftKey,JSON.stringify({ ...settings(), lyrics:el('audioLyrics').value, custom_style:el('audioCustomStyle').value, style_template:el('audioStyleTemplate').value, duration_mode:el('audioDurationMode').value, manual_seconds:el('audioSeconds').value, fit_lyrics_to_length:el('audioFitLyrics').checked, instrument_mode:el('audioInstrumentMode').value, instruments:selectedInstruments() })); }
  function sync() {
    window.PhotokiaActivity?.set('audio-submit',{active:starting,label:'Submitting audio generation',percent:null});
    window.PhotokiaActivity?.set('audio-lyrics',{active:writing,label:'Writing lyrics',detail:'The AI server is working on your text.',percent:null});
    window.PhotokiaActivity?.set('audio-voice',{active:voiceBusy,label:'Updating voice reference',percent:null});
    const selected = kind(), musical = ['song','instrumental'].includes(selected), model = models.find(item=>item.kinds.includes(selected));
    el('audioVocalStyle').hidden = selected !== 'song'; el('audioVoiceReference').hidden = selected !== 'song';
    el('audioLyricsSection').hidden = selected !== 'song'; el('audioLyrics').required = selected === 'song'; el('audioLyrics').disabled = selected !== 'song' || writing || starting;
    const suggestion=musicSettings.suggest(el('audioStyleTemplate').value,el('audioCustomStyle').value,el('audioPrompt').value);
    if(musical&&el('audioTempoMode').value==='auto')el('audioBpm').value=String(suggestion.bpm);
    if(musical&&el('audioKeyMode').value==='auto')el('audioKey').value=suggestion.key;
    el('audioTempoLabel').hidden = !musical; el('audioBpm').disabled = !musical || starting || writing;
    el('audioKeyLabel').hidden=!musical;el('audioMusicSettingsHelp').hidden=!musical;
    el('audioLanguage').disabled = selected !== 'song' || starting || writing;
    el('audioLanguageLabel').hidden = selected !== 'song';
    const instrumentCount=selectedInstruments().length,instrumentsInvalid=musical&&el('audioInstrumentMode').value==='custom'&&(instrumentCount===0||instrumentCount>8);
    const automatic=selected==='song'&&el('audioDurationMode').value==='auto';
    const estimated=automatic?window.PhotokiaAudioDuration.estimate(el('audioLyrics').value,Number(el('audioBpm').value),el('audioLanguage').value):null;
    el('audioDurationMode').hidden=selected!=='song';
    el('audioManualDuration').hidden=automatic;el('audioAutoDuration').hidden=!automatic;
    el('audioAutoDuration').textContent=estimated===null?'Write or paste lyrics to estimate length. Write lyrics uses the manual duration as its initial target.':estimated>600?`Estimated ${estimated} sec exceeds 10 minutes. Shorten the lyrics or split them into songs.`:`Estimated ${Math.floor(estimated/60)}:${String(estimated%60).padStart(2,'0')} including phrasing and instrumental space. Estimate only; review the generated song for omitted lines.`;
    const maximum = musical ? 600 : 47, minimum = musical ? 10 : 1;
    el('audioSeconds').min = String(minimum); el('audioSeconds').max = String(maximum); el('audioDurationLimit').textContent = `${minimum}–${maximum} sec`;
    el('audioModelName').textContent = model?.name || 'Model unavailable';
    el('audioSubmit').disabled = !ready || !model || starting || writing || voiceBusy || tracks.some(active) || (automatic && (estimated===null || estimated>600)) || instrumentsInvalid;
    el('audioSubmit').textContent = starting ? 'Starting…' : `✦ Create ${selected==='effect'?'sound effect':selected==='ambience'?'ambience':selected==='instrumental'?'music':'song'}`;
    el('audioSubmit').title = tracks.some(active) ? 'Your current audio will finish before you can start another.' : '';
    el('audioWriteLyrics').disabled = !ready || writing || starting || instrumentsInvalid;
    el('audioWriteLyrics').textContent = writing ? 'Writing lyrics…' : '✨ Write lyrics';
    el('audioLyricsRevert').hidden = previousLyrics === null; el('audioLyricsRevert').disabled = writing || starting;
    el('audioPromptCount').textContent = `${el('audioPrompt').value.length.toLocaleString('en-US')} / 2,000`;
    el('audioForm').setAttribute('aria-busy', String(starting || writing));
    for (const input of el('audioForm').querySelectorAll('input:not(#audioBpm),select:not(#audioLanguage),#audioPrompt')) input.disabled = starting;
    el('audioSeconds').disabled=starting||writing||automatic;
    el('audioDurationMode').disabled=starting||writing;
    el('audioFitLyrics').disabled=starting||writing||automatic;
    el('audioLyricLengthHelp').textContent=automatic?'Auto length follows the lyrics. Choose Manual length to write lyrics for a fixed duration.':el('audioFitLyrics').checked?`Write lyrics will target ${el('audioSeconds').value} seconds at ${el('audioBpm').value} BPM, allowing instrumental space. Singing time is approximate.`:'Lyrics length is not strictly limited to the selected duration.';
    for(const id of ['audioKey','audioKeyMode','audioTempoMode'])el(id).disabled=starting||writing;
    for (const button of el('audioExamples').querySelectorAll('button')) button.disabled = starting || writing;
    el('audioRefresh').disabled = !ready || refreshing || starting;
    el('audioVoiceUpload').disabled = voiceBusy || starting; el('audioVoiceRemove').disabled = voiceBusy || starting || tracks.some(active);
    el('audioCustomStyleFields').hidden=false;el('audioCustomStyle').disabled=!ready||starting||writing;
    el('audioApplyCustomStyle').disabled=!ready||starting||writing||!el('audioCustomStyle').value.trim();
    el('audioInstruments').hidden=!musical;
    const customInstruments=el('audioInstrumentMode').value==='custom';
    el('audioInstrumentMode').disabled=starting||writing;el('audioInstrumentChoices').hidden=!customInstruments;
    el('audioInstrumentMode').setCustomValidity(instrumentsInvalid?'Choose between 1 and 8 instruments, or select Follow style.':'');
    el('audioInstrumentSummary').textContent=customInstruments?`${instrumentCount} selected`:'Follow style';
    for(const input of el('audioInstrumentChoices').querySelectorAll('input'))input.disabled=starting||writing||!customInstruments||(instrumentCount>=8&&!input.checked);
    const template=styleTemplates.find(item=>item.id===el('audioStyleTemplate').value);
    el('audioStyleTemplates').hidden=!musical;el('audioStyleTemplate').disabled=!ready||starting||writing;
    el('audioUndoTemplate').disabled=!ready||starting||writing;
    el('audioUndoTemplate').hidden=previousStyle===null;el('audioTemplatePreview').hidden=!template;el('audioTemplatePreview').textContent=template?.hint||'';
  }
  function modeChanged(clamp = true) {
    const value = kind(); el('audioPromptLabel').textContent = value==='song'?'Song content':value==='instrumental'?'Music content':value==='effect'?'Describe the sound':'Describe the atmosphere';
    el('audioPrompt').placeholder = ['song','instrumental'].includes(value)?'Describe the story, theme, feelings or message. Switching styles keeps this content.':ideas[value][0][1];
    if (clamp) el('audioSeconds').value = String(Math.max(['song','instrumental'].includes(value)?10:1,Math.min(['song','instrumental'].includes(value)?600:47,Number(el('audioSeconds').value)||10)));
    el('audioExamples').replaceChildren();
    const ideasLabel=document.createElement('span');ideasLabel.className='audio-examples-label';ideasLabel.textContent=value==='song'?'Try a song topic:':'Try an idea:';el('audioExamples').append(ideasLabel);
    for (const [label,prompt] of ideas[value]) {
      const button=document.createElement('button');button.type='button';button.className='ghost';button.textContent=label;button.title='Use this starting idea';
      button.onclick=()=>{el('audioPrompt').value=prompt;el('audioPrompt').focus();sync();saveDraft();};el('audioExamples').append(button);
    }
    sync();
  }
  function applySettings(track) {
    previousStyle=null;
    el('audioInstrumentMode').value=track.instrument_mode==='custom'?'custom':'style';
    for(const input of el('audioInstrumentChoices').querySelectorAll('input'))input.checked=Array.isArray(track.instruments)&&track.instruments.includes(input.value);
    el('audioDurationMode').value=track.duration_mode==='auto'?'auto':'manual';
    el('audioFitLyrics').checked=track.fit_lyrics_to_length!==false;
    const choice=document.querySelector(`input[name=kind][value="${track.kind}"]`);if(choice)choice.checked=true;
    for(const [field,key] of [['audioTitle','title'],['audioPrompt','prompt'],['audioLyrics','lyrics'],['audioSeconds','seconds'],['audioBpm','bpm'],['audioLanguage','language'],['audioKey','key']])if(track[key]!==undefined)el(field).value=String(track[key]);
    if(track.manual_seconds!==undefined)el('audioSeconds').value=String(track.manual_seconds);
    for (const [id,field] of [['audioVocalRange','vocal_range'],['audioVocalTone','vocal_tone'],['audioVocalDelivery','vocal_delivery']]) el(id).value = track[field] || 'auto';
    el('audioVoiceSelect').value = voiceSamples.some(sample=>sample.id===track.voice_reference_id)?track.voice_reference_id:'';syncVoicePreview();
    const legacyTemplate=styleTemplates.find(item=>songTemplatePrompt(item)===track.prompt);
    el('audioCustomStyle').value=track.style_prompt??track.custom_style??(legacyTemplate?songTemplatePrompt(legacyTemplate):'');
    el('audioPrompt').value=track.content??(legacyTemplate||track.prompt===track.custom_style?'':track.prompt||'');
    el('audioLegacyBriefNotice').hidden=track.content!==undefined||Boolean(legacyTemplate)||track.prompt===track.custom_style||!track.prompt||!['song','instrumental'].includes(track.kind);
    el('audioStyleTemplate').value=track.style_id??track.style_template??legacyTemplate?.id??'';
    el('audioTempoMode').value=track.tempo_mode||'manual';el('audioKeyMode').value=track.key_mode||'manual';
    previousLyrics=null;modeChanged();saveDraft();
  }
  for(const template of styleTemplates)el('audioStyleTemplate').add(new Option(template.name,template.id));
  el('audioStyleTemplate').add(new Option('Custom style…','custom'));
  el('audioCustomStyle').oninput=()=>{el('audioStyleTemplate').value='custom';sync();saveDraft();};
  el('audioApplyCustomStyle').onclick=()=>{
    if(!ready||starting||writing)return;
    sync();saveDraft();status('Style applied. Your content and lyrics are unchanged.');
  };
  el('audioStyleTemplate').onchange=()=>{
    if(!ready||starting||writing)return;
    const template=styleTemplates.find(item=>item.id===el('audioStyleTemplate').value);
    if(template){
      const text=el('audioCustomStyle').value;
      previousStyle={text,id:styleTemplates.find(item=>songTemplatePrompt(item)===text)?.id||(text?'custom':'')};
      el('audioCustomStyle').value=songTemplatePrompt(template);
    }
    sync();saveDraft();
    if(el('audioStyleTemplate').value==='custom')el('audioCustomStyle').focus();
    status('Style updated. Your content and lyrics are unchanged.');
  };
  el('audioUndoTemplate').onclick=()=>{
    if(!previousStyle||starting||writing)return;
    el('audioCustomStyle').value=previousStyle.text;el('audioStyleTemplate').value=previousStyle.id;previousStyle=null;
    sync();saveDraft();status('Previous style restored. Your content and lyrics are unchanged.');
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
      const elapsed=document.createElement('p');elapsed.className='audio-elapsed';elapsed.setAttribute('role','timer');elapsed.setAttribute('aria-live','off');elapsed.setAttribute('aria-label','Time since submission');article.append(elapsed);
      const heartbeat=document.createElement('p');heartbeat.className='audio-heartbeat';article.append(heartbeat);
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
  function clock(seconds) {
    const total=Math.max(0,Math.floor(seconds)),hours=Math.floor(total/3600),minutes=Math.floor(total/60)%60;
    return (hours?`${hours}:${String(minutes).padStart(2,'0')}`:String(minutes))+':'+String(total%60).padStart(2,'0');
  }
  function updateElapsed() {
    const now=Date.now();
    for(const track of tracks.filter(active)){
      const node=cards.get(track.id)?.node;if(!node)continue;
      const started=new Date(track.submitted_at||track.created_at).getTime();
      const elapsed=Number.isFinite(started)?Math.max(0,(now-started)/1000):null;
      node.querySelector('.audio-elapsed').textContent=elapsed===null?'Elapsed time unavailable':`Elapsed ${clock(elapsed)} since submission`;
      const confirmed=lastConfirmed.get(track.id),age=confirmed?Math.max(0,(now-confirmed.time)/1000):null;
      const heartbeat=node.querySelector('.audio-heartbeat');
      heartbeat.dataset.delayed=String(age===null?elapsed!==null&&elapsed>=30:age>=30);
      heartbeat.textContent=age===null?'Waiting for AI server confirmation. The timer alone does not confirm progress.':age>=30?`Last AI confirmation ${clock(age)} ago. Status updates are delayed; use Refresh to reconnect. The timer does not confirm progress.`:`AI server confirmed ${confirmed.phase==='running'?'processing': 'queued'} · ${clock(age)} ago`;
    }
  }
  function scheduleElapsed() {
    updateElapsed();clearInterval(elapsedTimer);
    if(tracks.some(active)&&!document.hidden)elapsedTimer=setInterval(updateElapsed,1000);
  }
  function render() {
    for(const track of tracks){
      const checked=new Date(track.checked_at).getTime();
      if(track.checked_at&&Number.isFinite(checked)&&['running','queued'].includes(track.phase))lastConfirmed.set(track.id,{time:checked,phase:track.phase});
    }
    const query=el('audioSearch').value.trim().toLowerCase(),filter=el('audioFilter').value;
    const visible=tracks.filter(track=>!active(track)&&(filter==='all'||filter===track.kind)&&`${track.title} ${track.prompt}`.toLowerCase().includes(query));
    const nodesFor=list=>list.map(track=>{
      const signature=JSON.stringify(track),cached=cards.get(track.id);
      if(cached?.signature===signature)return cached.node;
      const node=buildCard(track);cards.set(track.id,{signature,node});return node;
    });
    arrange(el('audioActive'),nodesFor(tracks.filter(active)));arrange(el('audioResults'),nodesFor(visible));
    for(const [id]of cards)if(!tracks.some(track=>track.id===id))cards.delete(id);
    for(const [id]of lastConfirmed)if(!tracks.some(track=>track.id===id&&active(track)))lastConfirmed.delete(id);
    el('audioCount').textContent=String(tracks.filter(track=>track.state==='saved').length);
    el('audioEmpty').hidden=!loaded||tracks.length>0;
    el('audioLibraryStatus').textContent=!loaded?'Loading your audio…':!visible.length&&tracks.some(track=>!active(track))?'No tracks match your search.':tracks.some(active)?'Your audio continues creating even if you leave this page.':tracks.length?'Preview, download, or add a track to your slideshow.':'';
    el('audioResults').setAttribute('aria-busy','false');sync();scheduleElapsed();
  }
  async function loadModels() {
    const data=await api('/api/audio/models');models=data.models||[];
    el('audioConnection').textContent=models.length?'AI server connected':'Models unavailable';el('audioConnection').dataset.ready=String(models.length>0);sync();
  }
  async function loadHistory() {tracks=await api('/api/audio');loaded=true;render();}
  function schedule() {clearTimeout(timer);if(tracks.some(active)&&!document.hidden)timer=setTimeout(poll,5000);}
  async function poll() {if(polling||starting)return schedule();polling=true;try{await loadHistory();}catch(error){el('audioLibraryStatus').textContent=error.message;}finally{polling=false;schedule();}}
  document.addEventListener('visibilitychange',()=>{scheduleElapsed();if(document.hidden)clearTimeout(timer);else if(ready&&!starting)poll();});
  document.addEventListener('play',event=>{if(event.target.tagName==='AUDIO')document.querySelectorAll('.audio-card audio').forEach(audio=>{if(audio!==event.target)audio.pause();});},true);
  el('audioBpm').addEventListener('input',()=>{el('audioTempoMode').value='manual';});
  el('audioKey').addEventListener('input',()=>{el('audioKeyMode').value='manual';});
  for(const input of el('audioForm').querySelectorAll('input,textarea,select'))input.addEventListener('input',()=>{if(input.name==='kind')modeChanged();sync();saveDraft();});
  el('audioSearch').oninput=render;el('audioFilter').onchange=render;
  el('audioWriteLyrics').onclick=async()=>{
    if(writing||starting)return;
    const selected=settings(),prompt=selected.prompt,seconds=selected.seconds||Number(el('audioSeconds').value);
    if(!el('audioPrompt').value.trim()){status('Describe the song content first so AI can write lyrics for your idea.','error');el('audioPrompt').focus();return;}
    if(!el('audioSeconds').reportValidity())return;
    const original=el('audioLyrics').value;writing=true;sync();status('Writing original lyrics on your AI server…');
    try{const result=await post('/api/audio/lyrics',{prompt,content:selected.content,style_prompt:selected.style_prompt,style_id:selected.style_id,instrument_mode:selected.instrument_mode,instruments:selected.instruments,tempo_mode:selected.tempo_mode,key_mode:selected.key_mode,bpm:selected.bpm,seconds,language:el('audioLanguage').value,fit_to_length:el('audioDurationMode').value==='manual'&&el('audioFitLyrics').checked},100000);previousLyrics=original;el('audioLyrics').value=result.lyrics;saveDraft();status(result.fit_to_length?`Lyrics sized for ${result.target_seconds} seconds at ${result.bpm} BPM.${result.trimmed?' Extra complete lines were removed to fit.':''} Review the lyrics before creating the song.`:'Your lyrics are ready. Review or edit them before creating the song.');}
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
