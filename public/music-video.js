(() => {
  'use strict';
  const $=id=>document.getElementById('mv'+id),api='/api/music-videos';
  let project=null,user=null,selected=null,dirty=false,version=0,saving=null,saveTimer,polling=false,capabilities=null,recovery=null,timelinePlaying=false,previewClip=null;
  let sessionState='loading';
  const undo=[],redo=[];
  // LAN pages served over HTTP may expose getRandomValues without randomUUID.
  function newId(){
    if(typeof globalThis.crypto?.randomUUID==='function')return globalThis.crypto.randomUUID();
    if(typeof globalThis.crypto?.getRandomValues!=='function')throw new Error('This browser cannot create secure project identifiers. Please use a supported browser.');
    const bytes=globalThis.crypto.getRandomValues(new Uint8Array(16));
    bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
    const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  }
  const message=(value,error=false)=>{$('Message').textContent=value;$('Message').classList.toggle('mv-error',error);};
  async function request(url,options={}) {
    const response=await fetch(url,{credentials:'same-origin',...options,headers:options.body instanceof FormData?{}:{'Content-Type':'application/json',...options.headers}});
    const value=await response.json();if(!response.ok){const e=new Error(value.message||'Request failed.');e.status=response.status;throw e;}return value;
  }
  const json=(method,body)=>({method,body:JSON.stringify(body)});
  const attempt=fn=>async(...args)=>{try{await fn(...args);}catch(e){message(e.message,true);}};
  function element(tag,text,attrs={}) {const el=document.createElement(tag);if(text!=null)el.textContent=text;for(const[k,v]of Object.entries(attrs))el.setAttribute(k,v);return el;}
  function button(text,fn){const b=element('button',text,{type:'button'});b.onclick=attempt(async()=>{b.disabled=true;try{await fn();}finally{b.disabled=false;}});return b;}
  const asset=id=>project?.assets.find(a=>a.id===id),job=id=>project?.jobs.find(j=>j.id===id);
  const duration=()=>asset(project?.config.soundtrack)?.metadata.duration||0;
  const time=t=>`${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}`;
  const recoveryKey=()=>`music-video-recovery:${user.id}:${project.id}`;
  function backup(){try{localStorage.setItem(recoveryKey(),JSON.stringify({revision:project.revision,config:project.config,saved_at:Date.now()}));}catch(_){message('Browser recovery storage is full. Save your project or download a recovery file.',true);}}
  function changed(){if(!project)return;dirty=true;version++;$('Saved').textContent='Unsaved changes';backup();clearTimeout(saveTimer);saveTimer=setTimeout(()=>attempt(save)(),900);}
  function snapshot(){undo.push(JSON.stringify(project.config));if(undo.length>60)undo.shift();redo.length=0;}
  async function save() {
    if(!project||!dirty)return;
    clearTimeout(saveTimer);if(saving){await saving;if(dirty)return save();return;}
    const id=project.id,at=version,config=structuredClone(project.config),revision=project.revision;
    $('Saved').textContent='Saving…';
    saving=(async()=>{
      try {
        const saved=await request(`${api}/${id}`,json('PUT',{config,revision,archived:project.archived}));
        if(project?.id!==id)return;
        project.revision=saved.revision;
        const option=[...$('Projects').options].find(o=>o.value===id);if(option)option.textContent=config.name+(project.archived?' · archived':'');
        if(at===version){dirty=false;localStorage.removeItem(recoveryKey());recovery=null;$('Recovery').hidden=true;$('Saved').textContent='Project saved';}else {$('Saved').textContent='New edits waiting to save';backup();}
      }catch(e){$('Saved').textContent=e.status===409?'Save conflict · recovery available':'Save failed · recovery available';backup();recovery={revision:project.revision,config:structuredClone(project.config)};$('Recovery').hidden=false;throw e;}
    })();
    try{await saving;}finally{saving=null;}
    if(dirty&&at!==version)return save();
  }
  async function refreshProjects() {
    const rows=await request(api),select=$('Projects');select.replaceChildren(element('option','Choose a project',{value:''}));
    for(const row of rows)select.append(element('option',row.name+(row.archived?' · archived':''),{value:row.id}));
    select.value=project?.id||'';
  }
  async function open(id){if(dirty)await save();project=await request(`${api}/${id}`);selected=project.config.scenes[0]?.id||null;dirty=false;undo.length=redo.length=0;timelinePlaying=false;$('Audio').pause();previewClip=null;
    recovery=null;try{recovery=JSON.parse(localStorage.getItem(recoveryKey())||'null');}catch(_){}
    $('Recovery').hidden=!recovery;$('Saved').textContent='Project saved';render();history.replaceState(null,'','#'+id);
  }
  function field(label,value,fn,{type='text',options=null,max=null,min=null,step=null,assistantContext=null}={}) {
    const l=element('label',label),input=element(options?'select':type==='textarea'?'textarea':'input');
    if(options)for(const [v,t]of options)input.append(element('option',t,{value:v}));else if(type!=='textarea')input.type=type;
    const promptContexts={'Motion and performance prompt':'video','Negative prompt':'video','Lighting':'video','Emotional tone':'video','Location':'video','Appearance and age':'character','Clothing and accessories':'character','Identity preservation instructions':'facts','Default prompt':'character'};
    if((assistantContext||promptContexts[label])&&!options){input.dataset.promptContext=assistantContext||promptContexts[label];if(label==='Negative prompt')input.dataset.promptNegative='true';}
    if(max!==null)input.setAttribute(type==='number'?'max':'maxlength',max);if(min!==null)input.min=min;if(step!==null)input.step=step;
    input.value=value??'';input.onchange=()=>attempt(async()=>fn(type==='number'?Number(input.value):input.value))();l.append(input);return l;
  }
  function scene(){return project.config.scenes.find(s=>s.id===selected);}
  function renderEmpty(){
    const ready=!!user,hasProjects=$('Projects').options.length>1;
    $('New').disabled=!ready;$('Projects').disabled=!ready||sessionState==='loading';
    $('EmptySignIn').hidden=sessionState!=='signed-out';$('EmptyCreate').hidden=!ready||sessionState==='error';$('EmptyRetry').hidden=sessionState!=='error';
    $('EmptyTitle').textContent=sessionState==='loading'?'Loading your studio…':sessionState==='signed-out'?'Sign in to your music video studio':sessionState==='error'?'Your projects could not be loaded':hasProjects?'Welcome back to your music video studio':'Your next music video starts here';
    $('EmptyDescription').textContent=sessionState==='loading'?'Checking your account and saved projects.':sessionState==='signed-out'?'Sign in to create a private project or resume your saved work.':sessionState==='error'?'Your account is signed in. Retry loading your projects to continue.':hasProjects?'Choose a saved project above, or create a new music video project.':'Create a project, upload your song, then add a character and plan your scenes. Projects are private to your account.';
    $('EmptyCreate').textContent=hasProjects?'Create a new project':'Create your first project';
  }
  function selectScene(id){selected=id;renderScenes();renderProperties();renderVersions();}
  function render(){const exists=!!project;$('Editor').hidden=!exists;$('Empty').hidden=exists;for(const id of ['Save','Duplicate','Archive','Delete'])$(id).disabled=!exists;
    renderEmpty();document.querySelectorAll('[data-tab]').forEach(b=>b.disabled=!exists);
    if(!exists)return;
    $('Projects').value=project.id;
    $('Name').value=project.config.name;$('Description').value=project.config.description;$('Direction').value=project.config.direction;
    $('Archive').textContent=project.archived?'Unarchive':'Archive';$('Package').href=`${api}/${project.id}/package`;
    for(const [id,key]of [['Height','height'],['Ratio','ratio'],['Fps','fps']])$(id).value=project.config.settings[key];$('IncludeLyrics').checked=project.config.settings.subtitles;
    $('Lyrics').value=JSON.stringify(project.config.lyrics,null,2);$('Sections').value=JSON.stringify(project.config.sections,null,2);
    renderAssets();renderScenes();renderCharacters();renderProperties();renderStoryboard();renderVersions();renderTimeline();renderJobs();renderCapabilities();
  }
  function renderAssets(){const list=$('Assets');list.replaceChildren();
    for(const a of project.assets){const box=element('div',null,{class:'mv-asset'});if(a.kind==='image'){const img=element('img',null,{src:a.url,alt:a.name,loading:'lazy'});box.append(img);}
      box.append(element('p',a.name));const link=element('a','Download',{href:a.url+'?download=1',download:''});box.append(link);
      if(a.kind==='audio')for(const [slot,label]of [['soundtrack','Master soundtrack'],['vocals','Vocals'],['instrumental','Instrumental']])box.append(button('Use as '+label,()=>{snapshot();project.config[slot]=a.id;changed();renderAudio();}));
      if(a.kind==='image')box.append(button('Use for selected scene',()=>{if(!scene())throw new Error('Select a scene first.');snapshot();scene().reference=a.id;changed();renderProperties();}));
      list.append(box);
    }renderAudio();
  }
  function renderAudio(){for(const [id,key]of [['Soundtrack','soundtrack'],['Vocals','vocals'],['Instrumental','instrumental']]){const select=$(id);select.replaceChildren(element('option','None',{value:''}));for(const a of project.assets.filter(a=>a.kind==='audio'))select.append(element('option',a.name,{value:a.id}));select.value=project.config[key]||'';}
    const a=asset(project.config.soundtrack);if(a){if($('Audio').getAttribute('src')!==a.url){$('Audio').src=a.url;previewClip=null;}$('Scrub').max=a.metadata.duration;const m=a.metadata;$('AudioMeta').textContent=`${time(m.duration)} · ${m.sample_rate} Hz · ${m.channels} channel(s) · ${m.bpm?m.bpm+' estimated BPM':'BPM unavailable'} · ${m.silence?.length||0} silent regions`;}else{$('Audio').removeAttribute('src');$('AudioMeta').textContent='Upload a song, then choose it as the master soundtrack.';}
    drawWaveform();
  }
  function drawWaveform(){const canvas=$('Waveform'),ctx=canvas.getContext('2d'),values=asset(project.config.soundtrack)?.metadata.waveform||[];canvas.width=Math.max(300,Math.round(canvas.getBoundingClientRect().width*devicePixelRatio));canvas.height=100*devicePixelRatio;ctx.clearRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#5cd4b0';values.forEach((v,i)=>{const h=Math.max(1,v*canvas.height*.9);ctx.fillRect(i/values.length*canvas.width,(canvas.height-h)/2,Math.max(1,canvas.width/values.length),h);});}
  function renderScenes(){const list=$('Scenes');list.replaceChildren();for(const [i,s]of project.config.scenes.entries()){const b=button(`${String(i+1).padStart(2,'0')} · ${s.name} · ${time(s.start)}–${time(s.end)}`,()=>selectScene(s.id));b.className='mv-scene'+(s.id===selected?' is-selected':'');list.append(b);}}
  function renderProperties(){const target=$('SceneProperties'),s=scene();target.replaceChildren();if(!s){target.append(element('p','Select or add a scene.'));return;}
    const change=key=>v=>{snapshot();s[key]=v;changed();renderScenes();renderStoryboard();};
    target.append(field('Scene name',s.name,change('name'),{max:120}),field('Start (seconds)',s.start,change('start'),{type:'number',min:0,max:600,step:.01}),field('End (seconds)',s.end,change('end'),{type:'number',min:0,max:600,step:.01}),
      field('Scene mode',s.type,v=>{change('type')(v);renderProperties();},{options:[['singing','Singing · Wan2.2 S2V 14B'],['cinematic','Cinematic · Wan2.2 I2V 14B'],['scenery','Scenery · Wan2.2 T2V 14B'],['draft','Draft · Wan2.2 TI2V 5B']]}),
      field('Character',s.character,v=>change('character')(v||null),{options:[['','None'],...project.config.characters.map(c=>[c.id,c.name])]}),
      field('Reference photo',s.reference,v=>change('reference')(v||null),{options:[['','Use character reference'],...project.assets.filter(a=>a.kind==='image').map(a=>[a.id,a.name])]}),
      field('Motion and performance prompt',s.prompt,change('prompt'),{type:'textarea',max:2000}),field('Negative prompt',s.negative,change('negative'),{type:'textarea',max:2000}),
      field('Camera movement',s.camera,change('camera'),{options:['Static camera','Slow push-in','Pull-back','Pan left','Pan right','Tilt up','Tilt down','Tracking shot','Dolly shot','Orbit','Handheld cinematic','Aerial shot'].map(v=>[v,v])}),
      field('Lighting',s.lighting,change('lighting'),{max:160}),field('Emotional tone',s.emotion,change('emotion'),{max:160}),field('Location',s.location,change('location'),{max:200}),
      field('Quality',s.quality,change('quality'),{options:[['draft','Draft settings'],['standard','Standard'],['cinematic','Cinematic · slower']]}));
    const advanced=element('details'),summary=element('summary','Sampling settings');advanced.append(summary);
    for(const [id,label,value,min,max,step]of [['Width','Width',512,256,1280,16],['HeightGen','Height',288,256,1280,16],['Seed','Seed',Math.floor(Math.random()*2147483647),0,2147483647,1],['Steps','Sampling steps',20,4,40,1],['Cfg','CFG',s.type==='singing'?6:s.type==='draft'?5:3.5,1,10,.5],['Shift','Sampling shift',s.type==='draft'?8:5,1,12,.5]]){
      const l=field(label,value,()=>{},{type:'number',min,max,step});l.lastChild.id='mvGen'+id;advanced.append(l);
    }
    const audio=field('Singing audio','vocals',()=>{},{options:[['vocals','Prefer isolated vocals'],['original','Original soundtrack']]});audio.lastChild.id='mvGenAudio';advanced.append(audio);target.append(advanced);
    const generate=button('Generate scene',async()=>{await queue({kind:'scene',scene_id:s.id,audio:$('GenAudio').value,settings:{width:Number($('GenWidth').value),height:Number($('GenHeightGen').value),seed:Number($('GenSeed').value),steps:Number($('GenSteps').value),cfg:Number($('GenCfg').value),shift:Number($('GenShift').value)}});});generate.id='mvGenerateScene';generate.disabled=!capabilities?.modes.some(m=>m.type===s.type&&m.available);target.append(generate);
    target.append(element('p',`Selected range: ${(s.end-s.start).toFixed(2)}s. Shots up to 5s. Camera choices guide the prompt; they do not guarantee controlled motion.`));
    const actions=element('div',null,{class:'mv-scene-actions'});
    actions.append(button('Duplicate',()=>{snapshot();const copy=structuredClone(s);copy.id=newId();copy.name+=' copy';copy.selected_job=null;project.config.scenes.splice(project.config.scenes.indexOf(s)+1,0,copy);changed();selectScene(copy.id);renderStoryboard();}),
      button('Split at playhead',()=>{const t=$('Audio').currentTime;if(t<=s.start||t>=s.end)throw new Error('Move the playhead inside this scene.');snapshot();const copy={...structuredClone(s),id:newId(),name:s.name+' B',start:t,selected_job:null};s.end=t;s.selected_job=null;project.config.scenes.splice(project.config.scenes.indexOf(s)+1,0,copy);changed();renderScenes();renderProperties();renderStoryboard();}),
      button('Merge with next',()=>{const i=project.config.scenes.indexOf(s),next=project.config.scenes[i+1];if(!next)throw new Error('There is no next scene.');snapshot();s.end=next.end;s.selected_job=null;project.config.scenes.splice(i+1,1);changed();renderScenes();renderProperties();renderStoryboard();}),
      button('Delete scene',()=>{if(!confirm('Delete this scene definition? Generated clips remain in history.'))return;snapshot();project.config.scenes=project.config.scenes.filter(v=>v.id!==s.id);selected=project.config.scenes[0]?.id;changed();renderScenes();renderProperties();renderStoryboard();}));target.append(actions);
  }
  function renderCharacters(){const list=$('Characters');list.replaceChildren();for(const c of project.config.characters){const box=element('div',null,{class:'mv-character'}),change=key=>value=>{snapshot();c[key]=value;changed();};
    box.append(field('Character name',c.name,change('name'),{max:80}));for(const [key,label]of [['description','Appearance and age'],['clothing','Clothing and accessories'],['identity','Identity preservation instructions'],['prompt','Default prompt'],['negative','Negative prompt']])box.append(field(label,c[key],change(key),{type:'textarea',max:2000,assistantContext:key==='identity'?'facts':'character'}));
    box.append(field('Add reference image','',value=>{if(value&&!c.references.includes(value)){snapshot();c.references.push(value);changed();renderCharacters();}},{options:[['','Choose image'],...project.assets.filter(a=>a.kind==='image').map(a=>[a.id,a.name])]}));
    for(const id of c.references){const a=asset(id);if(a){box.append(element('img',null,{src:a.url,alt:a.name,style:'width:90px;border-radius:6px'}),button('Remove reference',()=>{snapshot();c.references=c.references.filter(v=>v!==id);changed();renderCharacters();}));}}
    box.append(button('Delete profile',()=>{if(!confirm('Delete this character profile? Reference photos are retained.'))return;snapshot();project.config.characters=project.config.characters.filter(v=>v.id!==c.id);for(const s of project.config.scenes)if(s.character===c.id)s.character=null;changed();renderCharacters();renderProperties();}));list.append(box);
  }}
  function renderStoryboard(){const list=$('Storyboard');list.replaceChildren();for(const [i,s]of project.config.scenes.entries()){const card=element('div',null,{class:'mv-story-card'});card.append(element('h3',`${i+1}. ${s.name} · ${s.start.toFixed(2)}–${s.end.toFixed(2)}s`),element('p',`${s.type} · ${s.camera} · ${s.prompt}`),button('Edit',()=>{selectScene(s.id);tab('scenes');}));
    for(const [label,delta]of [['Move up',-1],['Move down',1]])card.append(button(label,()=>{const index=i+delta;if(index<0||index>=project.config.scenes.length)return;snapshot();[project.config.scenes[i],project.config.scenes[index]]=[project.config.scenes[index],project.config.scenes[i]];changed();renderScenes();renderStoryboard();}));list.append(card);}}
  function approve(j){const s=project.config.scenes.find(s=>s.id===j.scene_id);snapshot();if(s)s.selected_job=j.id;
    const existing=project.config.timeline.find(c=>c.job===j.id),previous=project.config.timeline.filter(c=>job(c.job)?.scene_id===j.scene_id);
    if(!existing&&previous.length){for(const c of previous){if(c.in+c.duration>j.result.duration+.025)throw new Error('The regenerated clip is shorter than an existing trim. Adjust its timeline duration first.');c.job=j.id;}}
    else if(!existing)project.config.timeline.push({id:newId(),job:j.id,start:j.config.start,in:0,duration:j.config.seconds,track:'video',transition:s?.transition||'cut'});
    changed();renderTimeline();message('Clip added to the timeline. Earlier versions are retained.');
  }
  function preview(j){timelinePlaying=false;previewClip=null;$('Audio').pause();$('Player').style.visibility='visible';$('Player').src=j.result.asset.url;$('Player').muted=true;$('PreviewEmpty').hidden=true;message('Silent scene preview. Use Play timeline to preview with the master soundtrack.');}
  function renderVersions(){const target=$('SceneVersions');target.replaceChildren();for(const j of project.jobs.filter(j=>j.kind==='scene'&&j.scene_id===selected&&j.state==='done')){const box=element('div',null,{class:'mv-job'});box.append(element('p',`${j.config.type} · ${j.config.width}×${j.config.height} · seed ${j.config.seed}`),button('Preview',()=>preview(j)),button('Approve / add to timeline',()=>approve(j)));target.append(box);}}
  function renderJobs(){for(const id of ['Jobs','Exports'])$(id).replaceChildren();for(const j of project.jobs){const box=element('div',null,{class:'mv-job'});box.append(element('strong',`${j.kind} · ${j.state}`),element('p',j.error||j.progress?.status||`${j.config.type} · ${new Date(j.created_at).toLocaleString()}`));
    if(j.progress?.progress!=null){const bar=element('progress',null,{max:'100',value:j.progress.progress,'aria-label':'Generation progress'});box.append(bar);}
    if(['pending','submitting','queued','running','cancelling'].includes(j.state))box.append(button('Cancel',async()=>{await request(`${api}/${project.id}/jobs/${j.id}/cancel`,json('POST',{}));await poll();}));
    if(['failed','cancelled'].includes(j.state))box.append(button('Retry',async()=>{ensureConsent();await save();await request(`${api}/${project.id}/jobs/${j.id}/retry`,json('POST',{request_key:newId(),consent:true}));await poll();}));
    if(j.state==='done'){
      if(j.kind==='scene')box.append(button('Preview',()=>preview(j)),button('Approve / add to timeline',()=>approve(j)));
      if(j.result?.asset)box.append(element('a','Download',{href:j.result.asset.url+'?download=1',download:''}));
      if(j.kind==='separation')box.append(button('Use separated tracks',()=>{if(j.config.audio!==project.config.soundtrack)throw new Error('These stems belong to a previous soundtrack.');snapshot();project.config.vocals=j.result.vocals.id;project.config.instrumental=j.result.instrumental.id;changed();renderAudio();message('Separated vocals and instrumental selected.');}));
      if(j.kind==='transcription')box.append(button('Review transcript',()=>{$('Lyrics').value=JSON.stringify(j.result.lyrics,null,2);tab('audio');message('Review every lyric and timestamp, then choose Apply lyric timings. Existing lyrics are unchanged.');}));
      if(j.kind==='planner')box.append(button('Apply storyboard proposal',()=>{if(project.config.scenes.length&&!confirm('Replace the scene definitions with this AI proposal? Timeline clips remain unchanged.'))return;snapshot();project.config.scenes=structuredClone(j.result.scenes);selected=project.config.scenes[0]?.id;changed();renderScenes();renderProperties();renderStoryboard();tab('storyboard');message('AI proposal applied. Review character, emotion, location and prompts before generating.');}));
      if(j.kind==='export') {box.append(button('Preview export',()=>{timelinePlaying=false;$('Audio').pause();$('Player').src=j.result.asset.url;$('Player').muted=false;$('PreviewEmpty').hidden=true;}));$('Exports').append(box.cloneNode(true));}
    }
    $('Jobs').append(box);
  }
  // Export links use the same history records; no cloned event handlers.
  $('Exports').replaceChildren(...project.jobs.filter(j=>j.kind==='export'&&j.state==='done').map(j=>{const el=element('div',null,{class:'mv-job'});el.append(element('p',`${j.result.width}×${j.result.height} · ${j.result.format}`),element('a','Download video',{href:j.result.asset.url+'?download=1',download:''}),button('Preview',()=>{timelinePlaying=false;$('Audio').pause();$('Player').src=j.result.asset.url;$('Player').muted=false;$('PreviewEmpty').hidden=true;}));return el;}));
  }
  function snap(value){const mode=$('Snap').value;if(mode==='beat'){const beats=asset(project.config.soundtrack)?.metadata.beats||[];if(beats.length)return beats.reduce((a,b)=>Math.abs(b-value)<Math.abs(a-value)?b:a);}if(mode==='scene'){const bounds=project.config.scenes.flatMap(s=>[s.start,s.end]);if(bounds.length)return bounds.reduce((a,b)=>Math.abs(b-value)<Math.abs(a-value)?b:a);}return Math.round(value*project.config.settings.fps)/project.config.settings.fps;}
  function renderTimeline(){const target=$('Tracks'),length=duration()||1;target.replaceChildren();target.style.width=(Number($('Zoom').value)*100)+'%';
    const add=(track,start,seconds,label,clip)=>{const b=element('button',label,{type:'button',class:'mv-timeline-clip'});b.style.left=start/length*100+'%';b.style.width=seconds/length*100+'%';if(clip){b.draggable=true;b.ondragstart=e=>e.dataTransfer.setData('text/plain',clip.id);b.onclick=()=>editClip(clip.id);}track.append(b);};
    for(const key of ['video','overlay','audio','vocals','instrumental','lyrics']){const track=element('div',null,{class:'mv-track','data-track':key});track.append(element('span',key,{class:'mv-track-label'}));
      if(['video','overlay'].includes(key)){for(const clip of project.config.timeline.filter(c=>c.track===key))add(track,clip.start,clip.duration,project.config.scenes.find(s=>s.id===job(clip.job)?.scene_id)?.name||'Scene',clip);
        track.ondragover=e=>e.preventDefault();track.ondrop=attempt(async e=>{e.preventDefault();const c=project.config.timeline.find(c=>c.id===e.dataTransfer.getData('text/plain'));if(!c)return;const rect=track.getBoundingClientRect();snapshot();c.start=Math.max(0,Math.min(length-c.duration,snap((e.clientX-rect.left)/rect.width*length)));c.track=key;changed();renderTimeline();});
      }else if(key==='lyrics'){for(const l of project.config.lyrics)add(track,l.start,l.end-l.start,l.text);}else if(asset(project.config[key==='audio'?'soundtrack':key]))add(track,0,length,key==='audio'?'Original soundtrack':key);
      if(key==='audio')for(const beat of asset(project.config.soundtrack)?.metadata.beats||[]){const mark=element('i',null,{class:'mv-beat'});mark.style.left=beat/length*100+'%';track.append(mark);}
      const head=element('i',null,{class:'mv-playhead'});head.style.left=Number($('Scrub').value)/length*100+'%';track.append(head);target.append(track);
    }$('ClipEditor').replaceChildren();for(const clip of project.config.timeline){const box=element('div',null,{class:'mv-clip-editor'});box.append(element('strong',`Clip · ${clip.id.slice(0,8)}`));
      for(const [key,label]of [['start','Timeline start'],['in','Source in-point'],['duration','Duration']])box.append(field(label,clip[key],v=>{snapshot();clip[key]=v;changed();renderTimeline();},{type:'number',min:0,max:600,step:1/project.config.settings.fps}));
      box.append(field('Transition',clip.transition,v=>{snapshot();clip.transition=v;changed();},{options:[['cut','Hard cut'],['dissolve','Cross dissolve'],['black','Fade from black'],['white','Fade from white'],['blur','Soft blur']]}),
        button('Split at playhead',()=>{const offset=$('Audio').currentTime-clip.start;if(offset<=0||offset>=clip.duration)throw new Error('Move the playhead inside this clip.');snapshot();project.config.timeline.push({...clip,id:newId(),start:clip.start+offset,in:clip.in+offset,duration:clip.duration-offset,transition:'cut'});clip.duration=offset;changed();renderTimeline();}),
        button('Duplicate clip',()=>{snapshot();project.config.timeline.push({...clip,id:newId(),start:Math.min(length-clip.duration,clip.start+clip.duration)});changed();renderTimeline();}),
        button('Remove from timeline',()=>{snapshot();project.config.timeline=project.config.timeline.filter(c=>c.id!==clip.id);changed();renderTimeline();}));box.id='mvClip-'+clip.id;$('ClipEditor').append(box);
    }
  }
  function editClip(id){tab('timeline');document.getElementById('mvClip-'+id)?.scrollIntoView({block:'nearest',behavior:'smooth'});}
  function renderCapabilities(){const target=$('Capabilities');target.replaceChildren();if(!capabilities)return;target.append(element('p',capabilities.worker.available?'AI worker connected':'AI worker unavailable'),element('p',capabilities.ffmpeg?'FFmpeg available':'FFmpeg / FFprobe unavailable'));
    for(const mode of capabilities.modes)target.append(element('p',`${mode.type}: ${mode.available?'schema validated · '+mode.model:'unavailable · '+mode.missing.join('; ')}`));
    for(const g of capabilities.worker.gpus||[])target.append(element('p',`${g.name} · ${(g.vram_total/1024**3).toFixed(1)} GB VRAM · ${(g.vram_free/1024**3).toFixed(1)} GB currently free`));
    for(const [id,type]of [['Separate','separation'],['GenerateCharacter','character'],['AiPlan','planner'],['Transcribe','transcription']])$(id).disabled=!capabilities.modes.some(m=>m.type===type&&m.available);
    if(capabilities.formats){for(const option of $('Codec').options)option.disabled=!capabilities.formats.includes(option.value);if($('Codec').selectedOptions[0]?.disabled)$('Codec').value=capabilities.formats[0]||'';$('Export').disabled=!capabilities.formats.length;}
    if(capabilities.transcription_models){for(const option of $('TranscribeModel').options)option.disabled=!capabilities.transcription_models.includes(option.value);}
    $('EnhanceStatus').textContent='No enhancement workflow has passed end-to-end validation.';
  }
  function tab(name){document.querySelectorAll('[data-tab]').forEach(b=>{const active=b.dataset.tab===name;b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;});document.querySelectorAll('.mv-pane').forEach(p=>p.hidden=p.id!=='mvPane-'+name);if(name==='audio')drawWaveform();}
  function ensureConsent(){if(!$('Consent').checked)throw new Error('Confirm permission to use the songs, photographs and identifiable likenesses.');}
  async function queue(body){ensureConsent();await save();const j=await request(`${api}/${project.id}/jobs`,json('POST',{...body,consent:true,request_key:newId()}));project.jobs.unshift(j);renderJobs();message('Job queued. You can keep editing and return later.');}
  async function poll(){if(!project||polling||saving)return;polling=true;const id=project.id;
    try{const latest=await request(`${api}/${id}`);if(project?.id!==id)return;const assetsChanged=JSON.stringify(latest.assets)!==JSON.stringify(project.assets);project.jobs=latest.jobs;project.assets=latest.assets;if(!dirty&&latest.revision>project.revision){project=latest;render();}else{renderJobs();renderVersions();if(assetsChanged)renderAssets();}}
    finally{polling=false;}
  }
  function syncPreview(){if(!project)return;const t=$('Audio').currentTime;$('Scrub').value=t;$('Time').textContent=`${time(t)} / ${time(duration())}`;
    for(const h of document.querySelectorAll('.mv-playhead'))h.style.left=t/(duration()||1)*100+'%';
    const lyric=project.config.lyrics.find(l=>l.start<=t&&l.end>t);$('Subtitle').textContent=lyric?.text||'';
    if(!timelinePlaying)return;
    const candidates=project.config.timeline.filter(c=>c.start<=t&&c.start+c.duration>t).sort((a,b)=>(a.track==='overlay')-(b.track==='overlay')||a.start-b.start),clip=candidates.at(-1),player=$('Player');
    if(!clip){player.pause();player.style.visibility='hidden';previewClip=null;return;}player.style.visibility='visible';const j=job(clip.job);if(!j?.result?.asset)return;
    const target=t-clip.start+clip.in;if(previewClip!==clip.id){previewClip=clip.id;player.src=j.result.asset.url;player.muted=true;$('PreviewEmpty').hidden=true;player.onloadedmetadata=()=>{player.currentTime=target;if(!$('Audio').paused)player.play().catch(()=>{});};}
    else if(player.readyState>=1&&Math.abs(player.currentTime-target)>.12)player.currentTime=target;
    if(!$('Audio').paused&&player.paused&&player.readyState>=2)player.play().catch(()=>{});
  }
  $('New').onclick=attempt(async()=>{if(!user)throw new Error('Sign in to create a project.');if(dirty)await save();const p=await request(api,json('POST',{name:'Untitled music video'}));await open(p.id);await refreshProjects();});
  $('EmptyCreate').onclick=()=>$('New').click();
  $('EmptyRetry').onclick=()=>initialize();
  $('Projects').onchange=attempt(async()=>{if($('Projects').value)await open($('Projects').value);});$('Save').onclick=attempt(save);
  $('Duplicate').onclick=attempt(async()=>{await save();const p=await request(`${api}/${project.id}/duplicate`,json('POST',{}));await open(p.id);await refreshProjects();});
  $('Archive').onclick=attempt(async()=>{await save();project.archived=!project.archived;changed();await save();render();await refreshProjects();});
  $('Delete').onclick=attempt(async()=>{if(!confirm('Permanently delete this project and its uploaded and generated assets?'))return;await request(`${api}/${project.id}`,json('DELETE',{confirm:true}));localStorage.removeItem(recoveryKey());dirty=false;project=null;render();await refreshProjects();});
  for(const[id,key]of [['Name','name'],['Description','description'],['Direction','direction']])$(id).oninput=()=>{project.config[key]=$(id).value;changed();};
  for(const[id,key]of [['Soundtrack','soundtrack'],['Vocals','vocals'],['Instrumental','instrumental']])$(id).onchange=()=>{snapshot();project.config[key]=$(id).value||null;changed();renderAudio();renderTimeline();};
  $('AssetUpload').onchange=attempt(async()=>{ensureConsent();const file=$('AssetUpload').files[0];if(!file)return;if(file.size>100*1024**2)throw new Error('Maximum upload size is 100 MB.');const id=project.id,data=new FormData();data.append('consent','true');data.append('asset',file);message('Uploading and analyzing media…');const a=await request(`${api}/${id}/assets`,{method:'POST',body:data});if(project?.id!==id)return;project.assets.push(a);snapshot();if(a.kind==='audio'&&!project.config.soundtrack)project.config.soundtrack=a.id;changed();renderAssets();renderTimeline();$('AssetUpload').value='';message('Media saved privately.');});
  $('Separate').onclick=attempt(()=>queue({kind:'separation'}));
  const transcription=element('div'),transcribeLanguage=field('Transcription language','auto',()=>{},{options:[['auto','Detect language'],['vi','Vietnamese'],['en','English']]}),transcribeModel=field('Local transcription model','whisper-medium',()=>{},{options:[['whisper-medium','Whisper Medium'],['vietlyrics-large-v2','VietLyrics Large v2'],['qwen3-asr-1.7b','Qwen3-ASR 1.7B']]});
  transcribeLanguage.lastChild.id='mvTranscribeLanguage';transcribeModel.lastChild.id='mvTranscribeModel';const transcribe=button('Transcribe locally for review',()=>queue({kind:'transcription',language:$('TranscribeLanguage').value,model:$('TranscribeModel').value}));transcribe.id='mvTranscribe';transcription.append(transcribeLanguage,transcribeModel,transcribe);$('ApplyLyrics').after(transcription);
  $('AddCharacter').onclick=attempt(async()=>{const id=newId();snapshot();project.config.characters.push({id,name:'Character '+(project.config.characters.length+1),description:'',clothing:'',identity:'Preserve the same facial structure, age and appearance across scenes.',prompt:'',negative:'',references:[]});changed();renderCharacters();renderProperties();tab('characters');});
  $('GenerateCharacter').onclick=attempt(()=>queue({kind:'character',prompt:$('CharacterPrompt').value}));
  $('AddScene').onclick=attempt(async()=>{const start=Math.min(duration()||5,project.config.scenes.at(-1)?.end||0);if(start>=(duration()||600))return message('The scenes already reach the end of the song.',true);const id=newId();snapshot();const s={id,name:'Scene '+(project.config.scenes.length+1),start,end:Math.min(duration()||600,start+4),type:'cinematic',character:project.config.characters[0]?.id||null,reference:null,prompt:project.config.direction,negative:'',camera:'Static camera',quality:'standard',transition:'cut',selected_job:null};project.config.scenes.push(s);selected=s.id;changed();renderScenes();renderProperties();renderStoryboard();tab('scenes');});
  $('Plan').onclick=attempt(async()=>{await save();if(project.config.scenes.length&&!confirm('Replace the storyboard proposal? Generated clips and the timeline are retained.'))return;const result=await request(`${api}/${project.id}/storyboard`,json('POST',{mode:$('PlanMode').value}));snapshot();project.config.scenes=result.scenes;selected=result.scenes[0]?.id;changed();renderScenes();renderProperties();renderStoryboard();message(result.method);});
  $('AiPlan').onclick=attempt(()=>queue({kind:'planner',mode:$('PlanMode').value}));
  $('ApplyLyrics').onclick=attempt(async()=>{const lyrics=JSON.parse($('Lyrics').value);if(!Array.isArray(lyrics))throw new Error('Use an array of timed lyric lines.');snapshot();project.config.lyrics=lyrics;changed();await save();renderTimeline();message('Lyric timings saved.');});
  $('ApplySections').onclick=attempt(async()=>{const sections=JSON.parse($('Sections').value);if(!Array.isArray(sections))throw new Error('Use an array of musical sections.');snapshot();project.config.sections=sections;changed();await save();message('Musical sections saved.');});
  $('LyricUpload').onchange=attempt(async()=>{const file=$('LyricUpload').files[0];if(!file)return;if(file.size>100000)throw new Error('Lyrics must be under 100 KB.');const text=await file.text(),format=file.name.split('.').at(-1).toLowerCase();let lyrics;
    if(format==='txt'){const lines=text.split(/\r?\n/).filter(v=>v.trim());if(!lines.length||!duration())throw new Error('Upload a song before importing lyrics.');lyrics=lines.map((text,i)=>({start:duration()*i/lines.length,end:duration()*(i+1)/lines.length,text}));message('TXT imported with provisional timings. Correct every timestamp before applying.');}
    else {await save();lyrics=(await request(`${api}/${project.id}/lyrics`,json('POST',{text,format}))).lyrics;message('Lyrics imported. Review timestamps and apply.');}$('Lyrics').value=JSON.stringify(lyrics,null,2);
  });
  for(const[id,key]of [['Height','height'],['Ratio','ratio'],['Fps','fps']])$(id).onchange=()=>{snapshot();project.config.settings[key]=key==='ratio'?$(id).value:Number($(id).value);changed();};$('IncludeLyrics').onchange=()=>{project.config.settings.subtitles=$('IncludeLyrics').checked;changed();};
  $('Export').onclick=attempt(()=>queue({kind:'export',format:$('Codec').value}));
  $('Undo').onclick=()=>{if(!undo.length)return;redo.push(JSON.stringify(project.config));project.config=JSON.parse(undo.pop());changed();render();};$('Redo').onclick=()=>{if(!redo.length)return;undo.push(JSON.stringify(project.config));project.config=JSON.parse(redo.pop());changed();render();};
  $('Zoom').oninput=renderTimeline;$('Scrub').oninput=()=>{if(!project)return;$('Audio').currentTime=Number($('Scrub').value);timelinePlaying=true;syncPreview();};
  $('Play').onclick=attempt(async()=>{if(!duration())throw new Error('Choose a master soundtrack first.');timelinePlaying=true;syncPreview();if($('Audio').paused){await $('Audio').play();$('Play').textContent='Pause timeline';}else{$('Audio').pause();$('Play').textContent='Play timeline';}});
  $('Audio').ontimeupdate=syncPreview;$('Audio').onseeked=syncPreview;$('Audio').onpause=()=>{if(timelinePlaying)$('Player').pause();$('Play').textContent='Play timeline';};$('Audio').onplay=()=>{if(timelinePlaying){syncPreview();$('Play').textContent='Pause timeline';}};
  $('Fullscreen').onclick=attempt(async()=>{await $('PlayerWrap').requestFullscreen();});
  $('Recover').onclick=()=>{if(!recovery)return;snapshot();project.config=recovery.config;$('Recovery').hidden=true;changed();render();};
  $('DownloadRecovery').onclick=()=>{const blob=new Blob([JSON.stringify(recovery||{config:project.config},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=element('a','',{href:url,download:'music-video-recovery.json'});a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  $('DiscardRecovery').onclick=()=>{if(confirm('Discard this browser recovery copy?')){localStorage.removeItem(recoveryKey());recovery=null;$('Recovery').hidden=true;}};
  document.querySelectorAll('[data-tab]').forEach(b=>{b.id='mvTab-'+b.dataset.tab;document.getElementById(b.getAttribute('aria-controls')).setAttribute('aria-labelledby',b.id);b.onclick=()=>tab(b.dataset.tab);b.onkeydown=e=>{const buttons=[...document.querySelectorAll('[data-tab]')],i=buttons.indexOf(b);if(['ArrowRight','ArrowLeft','Home','End'].includes(e.key)){e.preventDefault();const index=e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;tab(buttons[index].dataset.tab);buttons[index].focus();}};});
  window.addEventListener('beforeunload',e=>{if(dirty){backup();e.preventDefault();e.returnValue='';}});window.addEventListener('resize',()=>{if(project)drawWaveform();});
  setInterval(()=>{if(project&&!document.hidden)attempt(poll)();},5000);
  async function initialize(){
    sessionState='loading';$('EmptyRetry').disabled=true;renderEmpty();
    try {user=await request('/api/auth/me');}
    catch(e){user=null;sessionState=[401,403].includes(e.status)?'signed-out':'error';$('Saved').textContent=sessionState==='signed-out'?'Sign in to start':'Studio unavailable';renderEmpty();if(sessionState==='error'){$('EmptyDescription').textContent='Unable to check your account. Retry when the connection is available.';message(e.message,true);}$('EmptyRetry').disabled=false;return;}
    const logout=document.getElementById('heroLogout');logout.hidden=false;logout.onclick=attempt(async()=>{await save();await request('/api/auth/logout',json('POST',{}));location.href='/login.html';});
    sessionState='ready';renderEmpty();$('Saved').textContent='Loading projects…';
    const checkCapabilities=request(api+'/capabilities').then(value=>{capabilities=value;renderCapabilities();const s=project&&scene();if($('GenerateScene')&&s)$('GenerateScene').disabled=!capabilities.modes.some(m=>m.type===s.type&&m.available);}).catch(()=>{message('Generation availability could not be checked. Your projects can still be edited.',true);});
    try {await refreshProjects();if(/^#[a-f0-9-]{36}$/i.test(location.hash))await open(location.hash.slice(1));else $('Saved').textContent='Ready';render();}
    catch(e){sessionState='error';$('Saved').textContent='Projects unavailable';renderEmpty();message(e.message,true);}
    finally{$('EmptyRetry').disabled=false;}
    await checkCapabilities;
  }
  render();void initialize();
})();
