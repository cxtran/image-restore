(() => {
  'use strict';
  const $=id=>document.getElementById('ya'+id),api='/api/youtube-audio';
  const activeStates=new Set(['queued','running','cancelling']),deletedIds=new Set(),studioSelections=new Map(),studioImports=new Map();
  let jobs=[],projects=[],next=null,busy=false,loading=false,signedIn=false,filter='all',selected=null;
  let savedPlaylists=[],catalogJobs=[],activePlaylist=null,playlistStorageKey=null,playlistLoadToken=0,lastPlaylistSync=0,editorOpening=false,editorSaving=false,editorTarget=null,editorRequestKey=null,editorDraft=[],editorChoices=new Map();
  const paths={
    link:'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
    download:'M12 3v12M7 10l5 5 5-5M4 17v4h16v-4',search:'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
    refresh:'M20 7v5h-5M4 17v-5h5M5 8a8 8 0 0 1 13-3l2 2M19 16a8 8 0 0 1-13 3l-2-2',
    music:'M9 18V5l12-2v13M9 8l12-2M6 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM18 13a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
    play:'M8 5l11 7-11 7Z',pause:'M8 5v14M16 5v14',previous:'M5 5v14M19 5l-10 7 10 7Z',next:'M19 5v14M5 5l10 7-10 7Z',
    volume:'M11 4L5 9H2v6h3l6 5ZM15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14',muted:'M11 4L5 9H2v6h3l6 5ZM16 9l6 6M22 9l-6 6',
    trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',studio:'M3 5h12v14H3ZM15 10l6-4v12l-6-4'
  };
  function node(tag,text=null,attrs={}) {
    const el=document.createElement(tag);if(text!==null)el.textContent=text;
    for(const [k,v]of Object.entries(attrs))el.setAttribute(k,String(v));return el;
  }
  function icon(name) {
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS(svg.namespaceURI,'path');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.classList.add('ya-icon');path.setAttribute('d',paths[name]||paths.music);svg.append(path);return svg;
  }
  function setIcon(el,name){if(el.dataset.currentIcon!==name){el.replaceChildren(icon(name));el.dataset.currentIcon=name;}}
  document.querySelectorAll('[data-icon]').forEach(el=>el.append(icon(el.dataset.icon)));
  const time=value=>{const seconds=Math.max(0,Math.floor(Number(value)||0));return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;};
  const size=value=>Number(value)>1024**2?`${(Number(value)/1024**2).toFixed(1)} MB`:`${Math.max(0,Math.round(Number(value||0)/1024))} KB`;
  const thumbnail=item=>typeof item?.thumbnail==='string'&&/^https:\/\/(?:i|img)\d?\.ytimg\.com\//.test(item.thumbnail)?item.thumbnail:null;
  const fileUrl=(j,index)=>`${api}/${j.id}/files/${index}`,trackKey=(j,index)=>`${j.id}:${index}`;
  function message(text,error=false){$('Message').textContent=text;$('Message').hidden=!text;$('Message').classList.toggle('ya-error',error);}
  async function request(url,options) {
    const res=await fetch(url,options),data=await res.json();
    if(!res.ok){if([401,403].includes(res.status)){signedIn=false;$('Fields').disabled=true;$('SignIn').hidden=false;}throw Object.assign(new Error(data.message||'Request failed.'),{status:res.status});}return data;
  }
  const json=body=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const action=fn=>async()=>{try{await fn();}catch(e){message(e.message,true);}};
  function button(text,fn,{name,className='ghost'}={}) {
    const b=node('button',null,{type:'button',class:className});if(name)b.append(icon(name));b.append(document.createTextNode(text));
    b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){message(e.message,true);}finally{if(b.isConnected)b.disabled=false;}};return b;
  }
  const consent=()=>{if(!$('Consent').checked)throw new Error('Confirm that you have permission to download and use this content.');};
  async function queue(kind) {
    if(busy)return;consent();if(!$('Form').reportValidity())return;busy=true;$('Fields').disabled=true;$('Form').setAttribute('aria-busy','true');
    try {
      await request(api,json({url:$('Url').value,kind,format:$('Format').value,bitrate:Number($('Bitrate').value),consent:true,request_key:crypto.randomUUID()}));
      filter='all';$('Search').value='';message(kind==='inspect'?'Source inspection queued.':'Download queued. You can keep working while it finishes.');await refresh();
    }finally{busy=false;$('Fields').disabled=!signedIn;$('Form').removeAttribute('aria-busy');}
  }
  function catalogTracks(){return [...new Map([...catalogJobs,...jobs].map(j=>[j.id,j])).values()].filter(j=>j.kind==='download'&&j.state==='done'&&!deletedIds.has(j.id)).flatMap(j=>(j.result?.items||[]).map((item,index)=>({job:j,index,item,key:trackKey(j,index)})));}
  function queueTracks(){const all=catalogTracks();if(!activePlaylist)return all;const available=new Map(all.map(t=>[t.key,t]));return activePlaylist.tracks.map(r=>available.get(`${r.job_id}:${r.index}`)).filter(Boolean);}
  function mergeJobs(incoming){jobs=[...new Map([...jobs,...incoming.filter(j=>j.state!=='deleted'&&!deletedIds.has(j.id))].map(j=>[j.id,j])).values()];}
  function rememberPlaylist(id){if(playlistStorageKey)try{if(id)localStorage.setItem(playlistStorageKey,id);else localStorage.removeItem(playlistStorageKey);}catch(_){} }
  function syncPlaylistMenu() {
    const select=$('PlaylistSelect'),value=activePlaylist?.id||'';
    const signature=JSON.stringify(savedPlaylists.map(p=>[p.id,p.name,p.track_count]));
    if(select.dataset.signature!==signature){select.replaceChildren(node('option','All downloaded tracks',{value:''}),...savedPlaylists.map(p=>node('option',`${p.name} · ${p.track_count}`,{value:p.id})));select.dataset.signature=signature;}
    select.value=value;select.disabled=!signedIn;$('NewPlaylist').disabled=!signedIn;$('EditPlaylist').disabled=!activePlaylist;$('RemovePlaylist').disabled=!activePlaylist;
  }
  async function selectPlaylist(id,{remember=true}={}) {
    const token=++playlistLoadToken;
    if(!id){activePlaylist=null;queueMode=false;if(remember)rememberPlaylist('');syncPlaylistMenu();render();return;}
    const detail=await request(`${api}/playlists/${id}`);if(token!==playlistLoadToken)return;
    activePlaylist=detail;mergeJobs(detail.jobs);queueMode=false;
    savedPlaylists=savedPlaylists.map(p=>p.id===id?{...p,...detail}:p);
    if(remember)rememberPlaylist(id);syncPlaylistMenu();render();
  }
  async function loadPlaylists(preferred=activePlaylist?.id||'') {
    const token=playlistLoadToken;
    const [list,library]=await Promise.all([request(api+'/playlists'),request(api+'/playlists/tracks')]);savedPlaylists=list;catalogJobs=library.jobs;lastPlaylistSync=Date.now();
    const id=list.some(p=>p.id===preferred)?preferred:'';
    if($('PlaylistEditor').open||editorOpening||token!==playlistLoadToken){syncPlaylistMenu();return;}
    if(id){const detail=await request(`${api}/playlists/${id}`);if(token!==playlistLoadToken)return;activePlaylist=detail;mergeJobs(detail.jobs);}else{activePlaylist=null;if(preferred){queueMode=false;rememberPlaylist('');}}
    syncPlaylistMenu();render();
  }
  function renderEditor() {
    $('EditorCount').textContent=String(editorDraft.length);
    const focused=document.activeElement?.closest('[data-choice]')?.dataset.choice;
    const ordered=editorDraft.map((ref,index)=>{
      const key=`${ref.job_id}:${ref.index}`,track=editorChoices.get(key),li=node('li',null,{'data-order':key}),label=node('div');
      label.append(node('strong',track?.item.title||'Unavailable track'),node('span',track?.item.artist||''));
      const controls=node('div',null,{class:'ya-editor-order-actions'});
      const move=offset=>{if(editorSaving)return;const target=index+offset;if(target<0||target>=editorDraft.length)return;[editorDraft[index],editorDraft[target]]=[editorDraft[target],editorDraft[index]];renderEditor();$('EditorTracks').querySelector(`[data-order="${key}"] button`)?.focus({preventScroll:true});};
      const up=button('↑',()=>move(-1)),down=button('↓',()=>move(1)),remove=button('×',()=>{if(editorSaving)return;editorDraft=editorDraft.filter(r=>`${r.job_id}:${r.index}`!==key);renderEditor();});
      for(const [control,text]of [[up,'Move up'],[down,'Move down'],[remove,'Remove track']]){control.setAttribute('aria-label',text);control.title=text;}up.disabled=index===0;down.disabled=index===editorDraft.length-1;controls.append(up,down,remove);li.append(label,controls);return li;
    });
    if(!ordered.length)ordered.push(node('li','Choose tracks from the downloaded library.',{class:'ya-editor-empty'}));$('EditorTracks').replaceChildren(...ordered);
    const query=$('EditorSearch').value.trim().toLocaleLowerCase(),selectedKeys=new Set(editorDraft.map(r=>`${r.job_id}:${r.index}`));
    const choices=[...editorChoices.values()].filter(t=>!query||[t.item.title,t.item.artist,t.item.album].filter(Boolean).join(' ').toLocaleLowerCase().includes(query)).map(track=>{
      const label=node('label',null,{class:'ya-available-track','data-choice':track.key}),input=node('input',null,{type:'checkbox','aria-label':`Include ${track.item.title}`}),text=node('span');input.checked=selectedKeys.has(track.key);
      text.append(node('strong',track.item.title||'Untitled audio'),node('small',[track.item.artist,time(track.item.duration)].filter(Boolean).join(' · ')));
      input.onchange=()=>{if(editorSaving)return;if(input.checked)editorDraft.push({job_id:track.job.id,index:track.index});else editorDraft=editorDraft.filter(r=>`${r.job_id}:${r.index}`!==track.key);renderEditor();};label.append(input,text);return label;
    });
    if(!choices.length)choices.push(node('p',query?'No matching tracks.':'No completed downloads yet.',{class:'ya-editor-empty'}));$('AvailableTracks').replaceChildren(...choices);
    if(focused)$('AvailableTracks').querySelector(`[data-choice="${focused}"] input`)?.focus({preventScroll:true});
  }
  async function openPlaylistEditor(edit=false,seed=null) {
    if(!signedIn||editorOpening||$('PlaylistEditor').open)return;editorOpening=true;
    try {
      const target=edit&&activePlaylist?await request(`${api}/playlists/${activePlaylist.id}`):null;
      const library=await request(api+'/playlists/tracks');
      catalogJobs=library.jobs;
      editorChoices=new Map(library.jobs.flatMap(j=>(j.result?.items||[]).map((item,index)=>({job:j,index,item,key:trackKey(j,index)}))).map(t=>[t.key,t]));
      editorTarget=target;editorRequestKey=crypto.randomUUID();editorDraft=(target?.tracks||[]).filter(r=>editorChoices.has(`${r.job_id}:${r.index}`)).map(r=>({...r}));
      if(seed&&!editorDraft.some(r=>r.job_id===seed.job.id&&r.index===seed.index))editorDraft.push({job_id:seed.job.id,index:seed.index});
      $('PlaylistName').value=target?.name||'';$('EditorTitle').textContent=target?'Edit playlist':'New playlist';$('SavePlaylist').textContent=target?'Save changes':'Create playlist';$('EditorSearch').value='';$('EditorMessage').textContent='';
      renderEditor();$('PlaylistEditor').showModal();$('PlaylistName').focus();
    }finally{editorOpening=false;}
  }
  $('NewPlaylist').onclick=action(()=>openPlaylistEditor(false));$('EditPlaylist').onclick=action(()=>openPlaylistEditor(true));
  $('PlaylistSelect').onchange=action(()=>selectPlaylist($('PlaylistSelect').value));$('EditorSearch').oninput=renderEditor;
  for(const id of ['EditorClose','EditorCancel'])$(id).onclick=()=>{if(!editorSaving)$('PlaylistEditor').close();};
  $('PlaylistEditor').addEventListener('cancel',e=>{if(editorSaving)e.preventDefault();});
  $('PlaylistForm').onsubmit=async e=>{
    e.preventDefault();if(editorSaving||!$('PlaylistForm').reportValidity())return;editorSaving=true;
    const controls=[...$('PlaylistForm').querySelectorAll('button,input,select')],disabled=controls.map(el=>el.disabled);controls.forEach(el=>el.disabled=true);$('EditorMessage').textContent='Saving playlist…';
    try {
      const data={name:$('PlaylistName').value,tracks:editorDraft,...(editorTarget?{revision:editorTarget.revision}:{request_key:editorRequestKey})};
      const result=await request(api+'/playlists'+(editorTarget?'/'+editorTarget.id:''),{...json(data),method:editorTarget?'PUT':'POST'});
      ++playlistLoadToken;if(activePlaylist?.id!==result.id)queueMode=false;activePlaylist=result;savedPlaylists=[result,...savedPlaylists.filter(p=>p.id!==result.id)];mergeJobs(result.jobs);rememberPlaylist(result.id);$('PlaylistEditor').close();syncPlaylistMenu();render();message(editorTarget?'Playlist updated.':'Playlist created.');
      try{await loadPlaylists(result.id);}catch(error){message('Playlist saved. The playlist menu could not be refreshed; reload to reconnect.',true);}
    }catch(error){$('EditorMessage').textContent=error.message;}finally{editorSaving=false;controls.forEach((el,index)=>el.disabled=disabled[index]);}
  };
  $('RemovePlaylist').onclick=action(async()=>{
    if(!activePlaylist)return;const target=activePlaylist,dialog=$('RemovePlaylistDialog');dialog.returnValue='cancel';dialog.showModal();
    const confirmed=await new Promise(resolve=>dialog.addEventListener('close',()=>resolve(dialog.returnValue==='delete'),{once:true}));if(!confirmed)return;
    await request(`${api}/playlists/${target.id}`,{...json({revision:target.revision}),method:'DELETE'});activePlaylist=null;queueMode=false;rememberPlaylist('');await loadPlaylists('');message('Playlist deleted. Your audio files are kept.');
  });
  const players=new Map();
  let queueMode=false,playlistSignature='',lastVolume=1,lastMuted=false,lastSpeed=1;
  function syncPlaylist() {
    const list=queueTracks(),current=selected&&list.some(t=>t.key===selected.key)?players.get(selected.key):null,playing=!!current&&!current.audio.paused&&!current.audio.ended;
    const signature=JSON.stringify([activePlaylist?.id,activePlaylist?.revision,list.map(t=>[t.key,t.item.title,t.item.artist,t.item.duration]),selected?.key,playing,current?.audio.ended,queueMode,$('Repeat').value]);
    if(signature===playlistSignature)return;playlistSignature=signature;
    $('PlaylistCount').textContent=String(list.length);$('PlayAll').disabled=!list.length;$('Repeat').disabled=!list.length;
    setIcon($('PlayAllIcon'),queueMode&&playing?'pause':'play');$('PlayAllText').textContent=queueMode&&playing?'Pause playlist':'Play playlist';
    $('QueueStatus').textContent=current?`${current.audio.ended?'Finished':playing?'Playing':'Paused'} · ${current.track.item.title}`:list.length?`${list.length} ${list.length===1?'track':'tracks'} · ${time(list.reduce((sum,t)=>sum+(Number(t.item.duration)||0),0))}`:'Completed tracks appear here.';
    const focused=$('Playlist').contains(document.activeElement)?document.activeElement.closest('[data-queue]')?.dataset.queue:null;
    const rows=list.map((track,index)=>{
      const b=node('button',null,{type:'button',class:'ya-queue-track','data-queue':track.key,'aria-label':`Play ${track.item.title}`});
      const number=node('span',String(index+1),{class:'ya-queue-number'});if(track.key===selected?.key){number.replaceChildren(icon(playing?'volume':'play'));b.setAttribute('aria-current','true');}
      const detail=node('span',null,{class:'ya-queue-detail'});detail.append(node('strong',track.item.title||'Untitled audio'),node('span',track.item.artist||'Your downloaded audio'));
      b.append(number,detail,node('span',time(track.item.duration),{class:'ya-queue-time'}));b.onclick=action(()=>playTrack(track,{fromQueue:true,scroll:true}));return b;
    });
    if(!rows.length){const empty=node('div',null,{class:'ya-playlist-empty'});empty.append(icon('music'),node('strong',activePlaylist?'Your playlist is empty':'Your tracks, in one place'),node('p',activePlaylist?'Choose Edit or Add to playlist on a downloaded track.':'Download audio to build your listening queue.'));rows.push(empty);}
    $('Playlist').replaceChildren(...rows);
    if(focused)$('Playlist').querySelector(`[data-queue="${focused}"]`)?.focus({preventScroll:true});
  }
  function syncEntry(entry) {
    const {audio,track,play,seek,current,total,mute,volume,status}=entry,duration=Number.isFinite(audio.duration)?audio.duration:Number(track.item.duration)||0,playing=!audio.paused&&!audio.ended;
    current.textContent=time(audio.currentTime);total.textContent=time(duration);seek.max=String(duration||1);seek.value=String(Math.min(audio.currentTime||0,duration));seek.disabled=!Number.isFinite(audio.duration);seek.setAttribute('aria-valuetext',`${time(audio.currentTime)} of ${time(duration)}`);
    setIcon(play,playing?'pause':'play');play.setAttribute('aria-label',playing?'Pause audio':'Play audio');play.setAttribute('aria-pressed',String(playing));
    const muted=audio.muted||audio.volume===0;setIcon(mute,muted?'muted':'volume');mute.setAttribute('aria-label',muted?'Unmute audio':'Mute audio');mute.setAttribute('aria-pressed',String(muted));volume.value=String(Math.round(audio.volume*100));
    entry.speed.value=String(audio.playbackRate);entry.back.disabled=!Number.isFinite(audio.duration);entry.forward.disabled=!Number.isFinite(audio.duration);
    if(playing)status.textContent='Playing';
    entry.wrapper.classList.toggle('is-playing',playing);entry.wrapper.closest('[data-track]')?.classList.toggle('is-playing',playing);syncPlaylist();
  }
  function prunePlayers() {
    const keys=new Set(catalogTracks().map(t=>t.key));
    for(const [key,entry]of players){if(keys.has(key))continue;entry.disposed=true;entry.audio.pause();entry.audio.removeAttribute('src');entry.audio.load();players.delete(key);if(selected?.key===key){selected=null;queueMode=false;}}
    syncPlaylist();
  }
  async function playTrack(track,{fromQueue=false,scroll=false,toggle=true}={}) {
    if(!catalogTracks().some(t=>t.key===track.key))return;
    const missing=!jobs.some(j=>j.id===track.job.id);if(missing)mergeJobs([track.job]);
    if(scroll||missing){if(scroll){filter='all';$('Search').value='';}render();}
    miniPlayer(track);const entry=players.get(track.key);queueMode=fromQueue;
    if(toggle&&selected?.key===track.key&&!entry.audio.paused){entry.audio.pause();syncEntry(entry);return;}
    for(const other of players.values())if(other!==entry)other.audio.pause();
    selected=track;entry.audio.volume=lastVolume;entry.audio.muted=lastMuted;entry.audio.playbackRate=lastSpeed;
    if(!entry.audio.getAttribute('src'))entry.audio.src=fileUrl(track.job,track.index);
    entry.error.hidden=true;entry.status.textContent='Loading…';
    if(scroll){entry.wrapper.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});entry.play.focus({preventScroll:true});}
    try{await entry.audio.play();}catch(e){if(e.name!=='AbortError'&&!entry.disposed){entry.error.textContent='Playback is unavailable. Download the file or choose MP3/M4A for wider browser support.';entry.error.hidden=false;entry.status.textContent='Playback unavailable';queueMode=false;}}
    syncEntry(entry);
  }
  async function advanceQueue(entry) {
    if(entry.disposed||!queueMode||selected?.key!==entry.track.key)return;
    const list=queueTracks(),index=list.findIndex(t=>t.key===entry.track.key),repeat=$('Repeat').value;
    if(index<0){queueMode=false;syncPlaylist();return;}
    if(repeat==='one'){entry.audio.currentTime=0;await playTrack(entry.track,{fromQueue:true,toggle:false});return;}
    const nextTrack=list[index+1]||(repeat==='all'?list[0]:null);
    if(nextTrack)await playTrack(nextTrack,{fromQueue:true,toggle:false});else{queueMode=false;syncPlaylist();}
  }
  function miniPlayer(track) {
    if(players.has(track.key)){const entry=players.get(track.key);entry.track=track;entry.wrapper.setAttribute('aria-label',`Audio player for ${track.item.title}`);return entry.wrapper;}
    const wrapper=node('div',null,{class:'ya-mini-player',role:'group','aria-label':`Audio player for ${track.item.title}`}),audio=node('audio',null,{preload:'none',class:'ya-inline-audio',controls:''});
    const transport=node('div',null,{class:'ya-mini-transport'}),play=node('button',null,{type:'button',class:'ya-mini-play','aria-label':'Play audio','aria-pressed':'false'}),current=node('span','0:00',{class:'ya-mini-current'}),total=node('span',time(track.item.duration),{class:'ya-mini-duration'}),seek=node('input',null,{type:'range',min:0,max:track.item.duration||1,step:.1,value:0,class:'ya-mini-seek','aria-label':'Playback position',disabled:''});
    play.append(icon('play'));transport.append(play,current,seek,total);
    const options=node('div',null,{class:'ya-mini-options'}),back=node('button','−10',{type:'button',class:'ya-icon-button ghost','aria-label':'Back 10 seconds'}),forward=node('button','+10',{type:'button',class:'ya-icon-button ghost','aria-label':'Forward 10 seconds'}),mute=node('button',null,{type:'button',class:'ya-icon-button ghost','aria-label':'Mute audio','aria-pressed':'false'}),volume=node('input',null,{type:'range',min:0,max:100,value:lastVolume*100,class:'ya-mini-volume','aria-label':'Volume'}),speed=node('select',null,{'aria-label':'Playback speed',class:'ya-mini-speed'}),status=node('span','Ready to play',{class:'ya-mini-status'}),error=node('p',null,{class:'ya-mini-error',role:'status',hidden:''});
    for(const rate of [.75,1,1.25,1.5,2])speed.append(node('option',`${rate}×`,{value:rate}));speed.value=String(lastSpeed);mute.append(icon('volume'));options.append(back,forward,mute,volume,speed,status);wrapper.append(audio,transport,options,error);
    const entry={track,wrapper,audio,play,current,total,seek,mute,volume,speed,status,error,back,forward,disposed:false};players.set(track.key,entry);
    play.onclick=action(()=>playTrack(entry.track));seek.oninput=()=>{if(Number.isFinite(audio.duration)){audio.currentTime=Math.min(audio.duration,Math.max(0,Number(seek.value)));syncEntry(entry);}};
    for(const [control,offset]of [[back,-10],[forward,10]])control.onclick=()=>{if(Number.isFinite(audio.duration)){audio.currentTime=Math.min(audio.duration,Math.max(0,audio.currentTime+offset));syncEntry(entry);}};
    volume.oninput=()=>{audio.volume=Number(volume.value)/100;audio.muted=audio.volume===0;lastVolume=audio.volume;lastMuted=audio.muted;};
    mute.onclick=()=>{if(audio.volume===0){audio.volume=.5;audio.muted=false;}else audio.muted=!audio.muted;lastVolume=audio.volume;lastMuted=audio.muted;syncEntry(entry);};speed.onchange=()=>{audio.playbackRate=Number(speed.value);lastSpeed=audio.playbackRate;};
    for(const event of ['timeupdate','durationchange','loadedmetadata','volumechange','ratechange','emptied'])audio.addEventListener(event,()=>{if(!entry.disposed)syncEntry(entry);});
    audio.addEventListener('play',()=>{if(entry.disposed)return;selected=entry.track;for(const other of players.values())if(other!==entry)other.audio.pause();syncEntry(entry);});
    for(const [event,text]of [['playing','Playing'],['pause','Paused'],['waiting','Buffering…']])audio.addEventListener(event,()=>{if(!entry.disposed){status.textContent=text;syncEntry(entry);}});
    audio.addEventListener('ended',()=>{status.textContent='Finished';syncEntry(entry);void advanceQueue(entry);});
    audio.addEventListener('error',()=>{if(!entry.disposed){error.textContent='Playback is unavailable. Download the file or choose MP3/M4A.';error.hidden=false;status.textContent='Playback unavailable';queueMode=false;syncEntry(entry);}});
    wrapper.classList.add('ya-mini-ready');syncEntry(entry);return wrapper;
  }
  $('PlayAll').onclick=action(async()=>{
    const list=queueTracks(),entry=selected&&list.some(t=>t.key===selected.key)&&players.get(selected.key);if(!list.length)return;
    if(queueMode&&entry&&!entry.audio.paused){entry.audio.pause();syncPlaylist();return;}
    const resume=queueMode&&entry&&!entry.audio.ended,track=resume?list.find(t=>t.key===entry.track.key)||list[0]:list[0];
    if(!resume&&players.has(track.key))players.get(track.key).audio.currentTime=0;
    await playTrack(track,{fromQueue:true,scroll:true,toggle:false});
  });
  $('Repeat').onchange=()=>syncPlaylist();syncPlaylist();

  function progressLabel(j) {
    const p=j.progress||{},stages={starting:'Starting',queued:'Waiting for the worker',inspecting:'Reading source information',downloading:'Downloading audio',converting:'Converting audio',artwork:'Preparing cover artwork',tagging:'Saving metadata',cancelling:'Stopping task'};
    return `${stages[p.stage||j.state]||'Processing'}${p.total?` · track ${(p.index||0)+1} of ${p.total}`:''}${Number.isFinite(p.percent)?` · ${Math.round(p.percent)}%`:''}`;
  }
  function updateProgress(card,j) {
    const label=progressLabel(j),bar=card.querySelector('progress'),text=card.querySelector('[data-progress-label]');if(text)text.textContent=label;
    if(bar){bar.setAttribute('aria-label',label);if(Number.isFinite(j.progress?.percent))bar.value=j.progress.percent;else bar.removeAttribute('value');}
  }
  function emptyState(filtered) {
    const el=node('div',null,{class:'ya-empty','data-empty':''});el.append(icon(filtered?'search':'music'),node('h3',filtered?'No matching tasks':'Your next soundtrack starts here'),node('p',filtered?'Try a different search or task filter.':'No downloads yet. Inspect a source or start a download.'));
    if(filtered)el.append(button('Clear filters',()=>{filter='all';$('Search').value='';render();}));return el;
  }
  async function confirmDelete() {
    const dialog=$('DeleteDialog');if(dialog.open)return false;dialog.returnValue='cancel';dialog.showModal();return new Promise(resolve=>dialog.addEventListener('close',()=>resolve(dialog.returnValue==='delete'),{once:true}));
  }
  async function deleteJob(j) {
    if(!await confirmDelete())return;
    await request(`${api}/${j.id}`,{method:'DELETE'});deletedIds.add(j.id);jobs=jobs.filter(job=>job.id!==j.id);
    if(activePlaylist)activePlaylist.tracks=activePlaylist.tracks.filter(r=>r.job_id!==j.id);
    prunePlayers();render();message('Task deleted. Its audio files have been removed.');await refresh();await loadPlaylists();$('Refresh').focus({preventScroll:true});
  }
  function jobCard(j) {
    const card=node('article',null,{class:'ya-job','data-job':j.id}),head=node('div',null,{class:'ya-job-head'}),heading=node('div',null,{class:'ya-job-title'}),body=node('div',null,{class:'ya-job-body'});
    const label=j.kind==='inspect'?'Source inspection':j.config.format.toUpperCase()+' audio',states={done:j.kind==='inspect'?'Inspected':'Ready',queued:'Queued',running:'Processing',cancelling:'Stopping',cancelled:'Cancelled',failed:'Failed'};
    heading.append(node('h3',label),node('span',states[j.state]||j.state,{class:'ya-badge','data-state':j.state}));
    if(j.created_at){const date=new Date(j.created_at);if(!Number.isNaN(date.valueOf()))heading.append(node('time',new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(date),{class:'ya-job-time',datetime:date.toISOString()}));}
    head.append(heading);
    if(activeStates.has(j.state)&&j.state!=='cancelling')head.append(button('Cancel',async()=>{await request(`${api}/${j.id}/cancel`,json({}));await refresh();}));
    if(['failed','cancelled'].includes(j.state))head.append(button('Retry',async()=>{consent();await request(`${api}/${j.id}/retry`,json({consent:true}));message('Task queued for retry.');filter='all';await refresh();},{name:'refresh'}));
    const source=node('div',null,{class:'ya-job-source'});source.append(icon('link'),node('a',j.config.url,{href:j.config.url,target:'_blank',rel:'noopener noreferrer'}));body.append(source);
    if(activeStates.has(j.state)){const status=node('div',null,{class:'ya-job-progress'});status.append(node('p',progressLabel(j),{'data-progress-label':''}));const bar=node('progress',null,{max:'100','aria-label':progressLabel(j)});if(Number.isFinite(j.progress?.percent))bar.value=j.progress.percent;status.append(bar);body.append(status);}
    if(j.error)body.append(node('p',j.error,{class:'ya-job-error'}));
    for(const [index,item]of (j.result?.items||[]).entries()) {
      const row=node('div',null,{class:'ya-item','data-track':trackKey(j,index)}),details=node('div',null,{class:'ya-item-details'}),image=thumbnail(item);
      if(image){const img=node('img',null,{src:image,alt:'',loading:'lazy',referrerpolicy:'no-referrer'});img.onerror=()=>{const art=node('span',null,{class:'ya-item-art','aria-hidden':'true'});art.append(icon('music'));img.replaceWith(art);};row.append(img);}else {const art=node('span',null,{class:'ya-item-art','aria-hidden':'true'});art.append(icon('music'));row.append(art);}
      details.append(node('strong',item.title||'Untitled audio'),node('p',[item.artist||'Unknown artist',item.album,time(item.duration),item.bytes?size(item.bytes):null].filter(Boolean).join(' · ')));
      if(j.kind==='inspect') {
        const formats=node('details',null,{class:'ya-formats'});formats.append(node('summary','Available audio formats'),node('p',item.formats?.length?item.formats.map(f=>`${f.extension} / ${f.codec}${f.bitrate?' / '+Math.round(f.bitrate)+' kbps':''}`).join(' · '):'No audio-only format information available.'));details.append(formats,button('Download this video',async()=>{$('Url').value=item.url;await queue('download');},{name:'download'}));
      }else if(j.state==='done') {
        const actions=node('div',null,{class:'ya-actions'}),download=node('a','Download file',{href:fileUrl(j,index)+'?download=1',download:''});
        details.append(miniPlayer({job:j,item,index,key:trackKey(j,index)}));actions.append(download,button('Add to playlist',()=>openPlaylistEditor(!!activePlaylist,{job:j,item,index,key:trackKey(j,index)}),{name:'music'}));
        const available=projects.filter(p=>!p.archived);
        if(available.length) {
          const studio=node('div',null,{class:'ya-studio-actions'}),select=node('select',null,{'aria-label':`Studio project for ${item.title}`});select.append(node('option','Choose Studio project',{value:''}));for(const p of available)select.append(node('option',p.name,{value:p.id}));
          const key=trackKey(j,index);select.value=studioSelections.get(key)||'';select.onchange=()=>studioSelections.set(key,select.value);
          studio.append(select,button('Import to Studio',async()=>{consent();if(!select.value)throw new Error('Choose a Music Video Studio project first.');const result=await request(`${api}/${j.id}/import`,json({project_id:select.value,index,consent:true}));studioImports.set(key,result.url);message('Audio imported. Open the project and choose it in Music and Audio.');let link=studio.querySelector('a');if(!link){link=node('a','Open Studio project');studio.append(link);}link.href=result.url;},{name:'studio'}));
          if(studioImports.has(key))studio.append(node('a','Open Studio project',{href:studioImports.get(key)}));actions.append(studio);
        }else actions.append(node('a','Open Music Video Studio',{href:'/music-video.html'}));
        details.append(actions);
      }
      row.append(details);body.append(row);
    }
    if(!activeStates.has(j.state)) {
      const footer=node('div',null,{class:'ya-job-footer'}),quality=j.kind==='download'?[j.config.format.toUpperCase(),!['wav','flac'].includes(j.config.format)?`${j.config.bitrate} kbps`:null].filter(Boolean).join(' · '):'Source information';
      footer.append(node('span',quality),button('Delete task',()=>deleteJob(j),{name:'trash',className:'ya-delete'}));body.append(footer);
    }
    card.append(head,body);return card;
  }
  function render() {
    jobs=jobs.filter(j=>j.state!=='deleted'&&!deletedIds.has(j.id));
    prunePlayers();
    const focused=document.activeElement?.closest('[data-job]')?.dataset.job,existing=new Map([...$('History').querySelectorAll('[data-job]')].map(el=>[el.dataset.job,el]));
    $('TaskCount').textContent=String(jobs.length);$('ActiveCount').textContent=String(jobs.filter(j=>activeStates.has(j.state)).length);$('ReadyCount').textContent=String(jobs.filter(j=>j.kind==='download'&&j.state==='done').length);
    document.querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter===filter)));
    const query=$('Search').value.trim().toLocaleLowerCase();
    const visible=jobs.filter(j=>(filter==='all'||filter==='active'&&activeStates.has(j.state)||filter==='ready'&&j.kind==='download'&&j.state==='done'||filter==='failed'&&j.state==='failed')&&(!query||[j.config.url,...(j.result?.items||[]).flatMap(item=>[item.title,item.artist,item.album])].filter(Boolean).join(' ').toLocaleLowerCase().includes(query)));
    const cards=visible.map(j=>{const signature=JSON.stringify([j.state,j.result,j.error]),previous=existing.get(j.id);if(previous?.dataset.signature===signature){updateProgress(previous,j);return previous;}const card=jobCard(j);card.dataset.signature=signature;return card;});
    if(!cards.length)cards.push(emptyState(!!jobs.length||filter!=='all'||!!query));
    for(let i=0;i<cards.length;i++)if($('History').children[i]!==cards[i])$('History').insertBefore(cards[i],$('History').children[i]||null);
    while($('History').children.length>cards.length)$('History').lastElementChild.remove();
    if(focused&&!document.activeElement?.closest('[data-job]'))($('History').querySelector(`[data-job="${focused}"] button`)||$('Refresh')).focus({preventScroll:true});
    $('More').hidden=!next;syncPlaylist();
  }
  async function refresh(older=false) {
    if(loading)return;loading=true;
    try {
      const data=await request(api+(older&&next?'?before='+encodeURIComponent(next):'')),incoming=data.jobs.filter(j=>j.state!=='deleted'&&!deletedIds.has(j.id));
      if(older){jobs=[...new Map([...jobs,...incoming].map(j=>[j.id,j])).values()];next=data.next;}
      else {
        const boundary=data.jobs.at(-1),ids=new Set(data.jobs.map(j=>j.id));
        const tail=data.next&&boundary?jobs.filter(j=>!ids.has(j.id)&&(new Date(j.created_at)<new Date(boundary.created_at)||new Date(j.created_at).valueOf()===new Date(boundary.created_at).valueOf()&&j.id<boundary.id)):[];
        const hadOlder=tail.length>0;jobs=[...incoming,...tail];if(!hadOlder)next=data.next;
      }
      $('Quota').textContent=`${(data.usage.bytes/1024**2).toFixed(1)} MiB stored`;render();
      if(Date.now()-lastPlaylistSync>15000&&!$('PlaylistEditor').open)await loadPlaylists();
    }finally{loading=false;}
  }
  $('Form').onsubmit=e=>{e.preventDefault();void action(()=>queue('download'))();};$('Inspect').onclick=action(()=>queue('inspect'));
  $('Format').onchange=()=>{const lossless=['wav','flac'].includes($('Format').value);$('Bitrate').disabled=lossless;$('Quality').textContent=lossless?'Lossless encoding uses the source’s available quality. Bitrate does not apply.':'Encoding quality is limited by the original source.';};
  $('Refresh').onclick=action(()=>refresh());$('More').onclick=action(()=>refresh(true));$('Search').oninput=render;
  document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{filter=b.dataset.filter;render();});
  async function status(){const s=await request(api+'/status');$('Worker').dataset.ready=String(s.worker_available);$('Worker').textContent=s.worker_available?'Worker ready':'Worker offline';$('Worker').title=s.worker_available?'Ready to process audio tasks':'Queued tasks will start when the worker reconnects.';}
  async function init() {
    try {
      const user=await request('/api/auth/me');signedIn=true;playlistStorageKey='photokia.youtubePlaylist:'+user.id;$('Fields').disabled=false;document.getElementById('heroLogout').hidden=false;
      document.getElementById('heroLogout').onclick=action(async()=>{await request('/api/auth/logout',json({}));location.href='/login.html';});
      projects=await request('/api/music-videos').catch(()=>[]);let preferred='';try{preferred=localStorage.getItem(playlistStorageKey)||'';}catch(_){}
      try{await loadPlaylists(preferred);}catch(error){lastPlaylistSync=Date.now();syncPlaylistMenu();message('Saved playlists could not be loaded. Your downloads are still available.',true);}
      await refresh();await status();
    }catch(e){message(e.message,true);$('Worker').textContent=signedIn?'Temporarily unavailable':'Sign in to start';if(!signedIn){const empty=node('div',null,{class:'ya-empty'});empty.append(icon('music'),node('h3','Sign in to view your downloads'),node('p','Your downloaded songs are private.'));$('History').replaceChildren(empty);$('Quota').textContent='Sign in to view your audio storage.';}}
  }
  setInterval(()=>{if(signedIn&&!document.hidden&&!busy&&!loading)void action(async()=>{await refresh();await status();})();},2000);
  void init();
})();
