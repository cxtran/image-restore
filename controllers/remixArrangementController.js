const crypto=require('crypto'),fs=require('fs/promises'),path=require('path'),FormData=require('form-data');
const coverVoices=require('../public/cover-voices');
const coverLyrics=require('../utils/coverLyrics');
const {createArrangementProgress,fileProgress}=require('../utils/arrangementProgress');
const {matchesSong}=require('../utils/remixSources');
const uuid=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
const parse=value=>typeof value==='string'?JSON.parse(value):value;
function createRemixArrangementController(deps={}){
  const db=deps.db||require('../db'),api=deps.client||require('axios').create({baseURL:process.env.COMFYUI_URL||'https://comfyui.photokia.com',timeout:15000});
  const voices=deps.voices||require('../services/voiceReferences').createVoiceReferences({db});
  const execute=deps.execute||require('util').promisify(require('child_process').execFile);
  const directory=path.resolve(deps.directory||'./data/remix-projects'),busy=new Map(),trackers=new Map(),stages=new Map();
  const fail=(status,message)=>Object.assign(new Error(message),{status});
  const wrap=fn=>async(req,res)=>{try{return await fn(req,res);}catch(error){if(!res.headersSent)res.status(error.status||503).json({message:error.status?error.message:'Arrangement creation is temporarily unavailable. Your uploaded tracks are unchanged.',...(error.active_arrangement?{active_arrangement:error.active_arrangement,active_project:error.active_project}:{})});}};
  async function project(id,user){if(!uuid(id))throw fail(404,'Project not found');const [[row]]=await db.query('SELECT * FROM audio_remix_projects WHERE id = ? AND user_id = ?',[id,user]);if(!row)throw fail(404,'Project not found');return {...row,config:parse(row.config_json)};}
  async function get(id,user){const [[row]]=await db.query('SELECT * FROM audio_remix_arrangements WHERE id = ? AND user_id = ?',[id,user]);if(!row)throw fail(404,'Arrangement not found');return row;}
  function stop(id){trackers.get(id)?.close();trackers.delete(id);stages.delete(id);}
  function track(id,graph){
    if(deps.client)return;
    if(trackers.has(id))return trackers.get(id);
    const url=new URL(api.defaults.baseURL);url.protocol=url.protocol==='https:'?'wss:':'ws:';url.pathname=url.pathname.replace(/\/$/,'')+'/ws';url.search=new URLSearchParams({clientId:id}).toString();
    const socket=new(require('ws'))(url,{handshakeTimeout:1500}),measured=createArrangementProgress(graph);
    const tracker={state:measured.state,close:()=>{clearTimeout(expiry);socket.terminate();}};
    const expiry=setTimeout(()=>tracker.close(),2*60*60*1000);expiry.unref?.();
    socket.on('error',()=>measured.event('connection_lost'));
    socket.on('close',()=>{clearTimeout(expiry);if(trackers.get(id)===tracker)trackers.delete(id);});
    socket.on('message',(bytes,binary)=>{if(binary)return;try{const message=JSON.parse(bytes);if(message.data?.prompt_id!==id)return;measured.event(message.type,message.data);}catch(_){}});
    trackers.set(id,tracker);return tracker;
  }
  function graphFor(row){const settings=parse(row.config_json);return require('../utils/remixArrangementWorkflow').buildArrangementWorkflow({...settings,...(settings.voice_reference_id?{referenceAudio:`studio-voice-${row.id}.wav`}:{}),...Object.fromEntries(['vocals','backing'].map(kind=>[kind+'Audio',`studio-arrange-${row.id}-${kind}.${settings.inputs[kind].extension}`]))},row.id);}
  async function savedAudioValid(target,extension,seconds){
    let handle;
    try{
      handle=await fs.open(target,'r');
      if((await handle.stat()).size<128)return false;
      const header=Buffer.alloc(4);await handle.read(header,0,4,0);
      const valid=extension==='flac'?header.toString('ascii')==='fLaC':header.toString('ascii',0,3)==='ID3'||header[0]===255&&(header[1]&224)===224;
      if(!valid)return false;
      const meta=JSON.parse((await execute(process.env.FFPROBE_BIN||'ffprobe',['-v','error','-protocol_whitelist','file,pipe','-show_entries','format=duration','-of','json',target],{windowsHide:true,timeout:15000,maxBuffer:1024*1024})).stdout);
      return Number.isFinite(Number(meta.format?.duration))&&Math.abs(Number(meta.format.duration)-seconds)<=.4;
    }catch(_){return false;}finally{await handle?.close();}
  }
  const output=(row,p)=>({id:row.id,created_at:row.created_at,submitted_at:row.submitted_at||null,checked_at:row.checked_at||null,phase:row.phase||(row.state==='pending'?'preparing':'unconfirmed'),request_key:row.request_key,state:row.state,source_slot:row.source_slot,source_name:row.source_name,error:row.error||'',status:row.status||(row.state==='done'?'Your new arrangement is ready':row.state==='failed'?'Arrangement failed':'Waiting for the AI server…'),progress:row.state==='done'?100:Number.isFinite(row.progress)?row.progress:null,progress_scope:row.state==='done'?'complete':row.progress_scope||'processing',progress_label:row.state==='done'?'Ready':row.progress_label||null,...(row.transfer?{transfer:row.transfer}:{}),source_matches_current:p.config.tracks?.source?.file===row.source_file,settings:(({inputs,seed,...settings})=>settings)(parse(row.config_json)),result:row.result_json?Object.fromEntries(Object.keys(parse(row.result_json)).map(kind=>[kind,{url:`/api/audio/remixes/${row.project_id}/arrangement/${row.id}/${kind}`}])):null});
  async function failed(row,message){await db.query("UPDATE audio_remix_arrangements SET state = 'failed', error = ? WHERE id = ? AND state IN ('pending','queued')",[message,row.id]);stop(row.id);return get(row.id,row.user_id);}
  async function refresh(row){
    if(!['pending','queued'].includes(row.state)){stop(row.id);return row;}
    if(row.state==='pending'){
      const [claim]=await db.query("UPDATE audio_remix_arrangements SET state = 'queued', submitted_at = CURRENT_TIMESTAMP WHERE id = ? AND state = 'pending'",[row.id]);if(!claim.affectedRows)return get(row.id,row.user_id);
      try{
        const p=await project(row.project_id,row.user_id),settings=parse(row.config_json);
        if(p.config.tracks?.source?.file!==row.source_file)return failed(row,'The source song changed. Start again from the current upload.');
        const files={};
        for(const kind of ['vocals','backing']){
          const source=settings.inputs[kind];if(!/^[a-f0-9-]{36}(?:\.audio|-(?:vocals|instrumental)\.mp3)$/.test(source.file))return failed(row,'Invalid saved stem. Separate the current song again.');
          const ext=['wav','mp3','m4a','ogg','flac'].includes(source.extension)?source.extension:'mp3',name=`studio-arrange-${row.id}-${kind}.${ext}`,form=new FormData();
          form.append('image',await fs.readFile(path.join(directory,row.project_id,source.file)),{filename:name,contentType:'application/octet-stream'});form.append('type','input');form.append('overwrite','false');
          const uploaded=(await api.post('/upload/image',form,{headers:form.getHeaders(),maxBodyLength:110*1024*1024,timeout:120000})).data;
          if(uploaded.name!==name||uploaded.subfolder||uploaded.type!=='input')return failed(row,'The AI server did not accept the audio upload.');
          files[kind+'Audio']=name;
        }
        if(settings.voice_reference_id)files.referenceAudio=await voices.sendToComfy(settings.voice_reference_id,row.user_id,row.id,api);
        const prompt=require('../utils/remixArrangementWorkflow').buildArrangementWorkflow({...settings,...files},row.id);track(row.id,prompt);
        try{const result=(await api.post('/prompt',{prompt,prompt_id:row.id,client_id:row.id})).data;if(result.prompt_id!==row.id)return failed(row,'The AI server did not keep this request ID.');}
        catch(error){if(error.response?.status>=400&&error.response.status<500&&![408,429].includes(error.response.status))return failed(row,'The AI server rejected this arrangement. Check the ACE-Step and arrangement nodes.');}
      }catch(_){return failed(row,'The saved stems could not be sent to the AI server. Your original song is unchanged.');}
      return get(row.id,row.user_id);
    }
    track(row.id,graphFor(row));
    const history=(await api.get('/history/'+row.id)).data[row.id];
    if(history?.status?.status_str==='error')return failed(row,'ACE-Step could not complete this arrangement. Check GPU memory and the arrangement nodes.');
    const lossless=[3,4,5,6,7,8,9].includes(parse(row.config_json).workflow_version);
    const expected=[['song','10','mp3','song'],['backing','11','mp3','backing'],...(lossless?[['song_flac','12','flac','song_lossless'],['backing_flac','13','flac','backing_lossless']]:[])];
    if(expected.every(([,node])=>history?.outputs?.[node]?.audio?.[0])){
      const result={};
      for(const [kind,node,extension,prefix] of expected){
        const updateStage=details=>stages.set(row.id,{...details,checked_at:new Date().toISOString()});
        const position={kind,index:Object.keys(result).length,count:expected.length};
        updateStage(fileProgress({...position,checking:true}));
        const item=history.outputs[node].audio[0];
        if(item.type!=='output'||typeof item.filename!=='string'||!item.filename.startsWith(prefix+'_')||!/^[a-zA-Z0-9_.-]+\.(mp3|flac)$/.test(item.filename)||!item.filename.endsWith('.'+extension)||item.subfolder!==`studio-arrange-${row.id}`)return failed(row,'The AI server returned invalid stem files.');
        const file=`${row.id}-${kind}.${extension}`,target=path.join(directory,row.project_id,file),temporary=target+'.partial';
        if(!await savedAudioValid(target,extension,parse(row.config_json).seconds)){
          updateStage(fileProgress(position));
          const bytes=Buffer.from((await api.get('/view',{params:item,responseType:'arraybuffer',timeout:120000,maxContentLength:(extension==='flac'?160:35)*1024*1024,
            onDownloadProgress:event=>updateStage(fileProgress({...position,loaded:event.loaded,total:event.total}))})).data);
          updateStage(fileProgress({...position,loaded:bytes.length,total:bytes.length,checking:true}));
          const valid=extension==='flac'?bytes.toString('ascii',0,4)==='fLaC':bytes.toString('ascii',0,3)==='ID3'||bytes[0]===255&&(bytes[1]&224)===224;
          if(bytes.length<128||!valid)return failed(row,'The AI server returned invalid audio.');
          await fs.mkdir(path.join(directory,row.project_id),{recursive:true});
          await fs.writeFile(temporary,bytes);await fs.rename(temporary,target);
          let meta;try{meta=JSON.parse((await execute(process.env.FFPROBE_BIN||'ffprobe',['-v','error','-protocol_whitelist','file,pipe','-show_entries','format=duration','-of','json',target],{windowsHide:true,timeout:15000,maxBuffer:1024*1024})).stdout);}catch(_){return failed(row,'Could not validate the saved audio. Check FFprobe on the app server.');}
          if(Math.abs(Number(meta.format?.duration)-parse(row.config_json).seconds)>.4||!Number.isFinite(Number(meta.format?.duration)))return failed(row,'The arrangement duration did not match your song. Missing audio was not filled in.');
        }
        result[kind]={file,name:`${kind.startsWith('song')?'New version':parse(row.config_json).mode==='voice-only'?'Retained instrumental':'New backing'}.${extension}`,extension};
      }
      await db.query("UPDATE audio_remix_arrangements SET state = 'done', result_json = ?, error = NULL WHERE id = ? AND state = 'queued'",[JSON.stringify(result),row.id]);
      await api.post('/history',{delete:[row.id]}).catch(()=>{});
      stop(row.id);return get(row.id,row.user_id);
    }
    if(history?.status?.completed)return failed(row,'Arrangement finished without both tracks. Check the arrangement nodes.');
    const queue=(await api.get('/queue')).data;
    if((queue.queue_running||[]).some(item=>item[1]===row.id)){
      const measured=track(row.id)?.state();
      return {...row,phase:'running',checked_at:new Date().toISOString(),progress:null,progress_scope:'processing',status:'AI server is processing audio; waiting for live step updates',...measured};
    }
    const position=(queue.queue_pending||[]).findIndex(item=>item[1]===row.id);if(position>=0)return {...row,phase:'queued',checked_at:new Date().toISOString(),status:`Queued · position ${position+1}`};
    if(Date.now()-new Date(row.submitted_at||row.created_at).getTime()>120000)return failed(row,'The AI server no longer has this request. It was not resubmitted automatically. Create again to start a new request.');
    return row;
  }
  function once(row){if(!busy.has(row.id))busy.set(row.id,refresh(row).finally(()=>busy.delete(row.id)));return busy.get(row.id);}
  async function peek(row){
    let timer;
    try{
      const updated=await Promise.race([once(row),new Promise(resolve=>{timer=setTimeout(()=>resolve(row),750);})]);
      return {...updated,...stages.get(row.id)};
    }finally{clearTimeout(timer);}
  }
  if(!deps.db){const timer=setInterval(async()=>{try{const[rows]=await db.query("SELECT * FROM audio_remix_arrangements WHERE state IN ('pending','queued') ORDER BY created_at LIMIT 20");await Promise.allSettled(rows.map(once));}catch(_){}},5000);timer.unref();}
  async function completed(req){
    const p=await project(req.params.id,req.user.id),row=await get(req.params.job,req.user.id),kind=req.params.kind;
    if(row.project_id!==p.id||row.state!=='done'||!['song','backing','song_flac','backing_flac'].includes(kind))throw fail(404,'Stem not found');
    const stem=parse(row.result_json)?.[kind],extension=kind.endsWith('_flac')?'flac':'mp3';if(!stem||stem.file!==`${row.id}-${kind}.${extension}`)throw fail(404,'Stem not found');
    return {p,row,kind,stem};
  }
  return {
    models:wrap(async(req,res)=>{const nodes=(await api.get('/object_info')).data;return res.json({models:require('../utils/aceStepModels').installedModels(nodes).map(({id,name,description,steps})=>({id,name,description,steps}))});}),
    file:wrap(async(req,res)=>{const {p,stem,kind}=await completed(req);res.set('Cache-Control','private, no-store');res.set('X-Content-Type-Options','nosniff');res.type(kind.endsWith('_flac')?'audio/flac':'audio/mpeg');if(req.query.download==='1')res.attachment(stem.name);return res.sendFile(path.join(directory,p.id,stem.file));}),
    status:wrap(async(req,res)=>{const p=await project(req.params.id,req.user.id);const[[row]]=await db.query("SELECT * FROM audio_remix_arrangements WHERE project_id = ? AND user_id = ? ORDER BY state IN ('pending','queued') DESC, created_at DESC LIMIT 1",[p.id,req.user.id]);if(!row)return res.json({arrangement:null});let updated=row;try{updated=await peek(row);}catch(_){}return res.json({arrangement:output(updated,p)});}),
    start:wrap(async(req,res)=>{
      const user=req.user.id,p=await project(req.params.id,user),key=req.body?.request_key;
      if(!uuid(key))throw fail(422,'Use a valid request ID.');
      const sourceSlot='source',source=p.config.tracks?.source;if(!source)throw fail(422,'Upload the original song first.');
      const mode=req.body.mode||'accompaniment';
      const model=require('../utils/aceStepModels').modelFor(req.body.model??p.config.arrangement?.model).id;
      if(!['cover','accompaniment','voice-only'].includes(mode))throw fail(422,'Choose voice only, arrangement only, or voice and arrangement.');
      const voiceOnly=mode==='voice-only', cover=mode!=='accompaniment';
      const voice_choice=cover?coverVoices.validate(req.body.voice_choice??p.config.arrangement?.voice_choice):'auto',voice_reference_id=coverVoices.referenceId(voice_choice);
      const language=cover?coverVoices.validateLanguage(req.body.language??p.config.arrangement?.language):'unknown';
      if(cover&&(language==='unknown'||!p.config.lyrics?.trim()))throw fail(422,'For a cover, select the original song language and use the reviewed text in Project lyrics. Extracted text is not used until you choose Use extracted lyrics.');
      if(voiceOnly&&voice_choice==='auto')throw fail(422,'For voice only, choose an AI voice style or a saved voice reference.');
      if(voice_reference_id)await voices.owned(voice_reference_id,user);
      const direction=require('../utils/remixBrief').remixBrief(p.config);
      const brief=voiceOnly?'Replace the vocal tone using the selected voice. Follow the source melody, phrasing and words. Retain the source timing.':direction.brief,change=voiceOnly?'subtle':req.body.change||'balanced',cleanup=voiceOnly?'preserve':req.body.cleanup??'preserve',vocal_db=req.body.vocal_db??0,backing_db=req.body.backing_db??0,seconds=Number(source.seconds);
      if(!brief||brief.length>(direction.fields.content!==undefined?6500:3000))throw fail(422,'Save an arrangement direction first.');
      if(!['preserve','remove-vocals'].includes(cleanup))throw fail(422,'Choose a supported backing cleanup option.');
      if(!['subtle','balanced','bold'].includes(change)||typeof vocal_db!=='number'||!Number.isFinite(vocal_db)||vocal_db< -18||vocal_db>6||typeof backing_db!=='number'||!Number.isFinite(backing_db)||backing_db< -24||backing_db>6||!Number.isFinite(seconds)||seconds<1||seconds>600)throw fail(422,'Choose supported arrangement settings and a song up to 10 minutes.');
      const lyricData={lyrics:coverLyrics.normalizeLyrics(p.config.lyrics),lyrics_timing:seconds<=60?'whole-clip':'estimated-lines'};
      if(cover&&seconds>60){
        const [transcripts]=await db.query("SELECT id,source_slot,source_file,result_json FROM audio_remix_transcriptions WHERE project_id = ? AND user_id = ? AND state = 'done' ORDER BY created_at DESC LIMIT 12",[p.id,user]);
        for(const transcript of transcripts){
          const track=p.config.tracks?.[transcript.source_slot];
          if(!matchesSong(track,source)||track.file!==transcript.source_file)continue;
          const result=parse(transcript.result_json);if(Number.isFinite(Number(result?.duration))&&Math.abs(Number(result.duration)-seconds)>.5)continue;if(result?.language&&result.language!=='unknown'&&result.language!==language)continue;
          const matched=coverLyrics.transcriptLyrics(lyricData.lyrics,result,seconds);if(!matched)continue;
          lyricData.lyrics_segments=matched.segments;lyricData.lyrics_timing=matched.timing;lyricData.lyrics_transcript_id=transcript.id;break;
        }
        if(!lyricData.lyrics_segments&&lyricData.lyrics.split('\n').filter(line=>line.trim()).length<Math.ceil(seconds/60))throw fail(422,'Use extracted lyrics from the current song, or put each sung phrase on its own line. A long single paragraph cannot be aligned reliably for a cover.');
      }
      const [[separated]]=await db.query("SELECT * FROM audio_remix_separations WHERE project_id = ? AND user_id = ? AND source_file = ? AND state = 'done' ORDER BY created_at DESC LIMIT 1",[p.id,user,source.file]);
      const stems=separated?.result_json?parse(separated.result_json):{},inputs={};
      for(const kind of ['vocals','backing']){
        if(mode==='cover'||voiceOnly&&kind==='vocals'){inputs[kind]={file:source.file,extension:source.extension||'mp3'};continue;}
        const uploaded=p.config.tracks?.[kind];
        const matchingTimeline=uploaded&&Number.isFinite(Number(uploaded.seconds))&&Math.abs(Number(uploaded.seconds)-seconds)<=.4;
        const useUploaded=matchingTimeline&&(!uploaded.source_file||uploaded.source_file===source.file);
        const stem=(useUploaded?uploaded:null)||stems[kind==='backing'?'instrumental':'vocals'];
        if(!stem&&uploaded)throw fail(422,`The saved ${kind==='vocals'?'vocal':'backing'} track does not match the current song. Open Separate vocals and separate this song again, then return to Create arrangement. Your saved tracks will stay unchanged.`);
        if(!stem||!/^[a-f0-9-]{36}(?:\.audio|-(?:vocals|instrumental)\.mp3)$/.test(stem.file))throw fail(422,'Separate vocals first, or upload full-length vocal and backing stems under Additional stems.');
        if(stem.source_file&&stem.source_file!==source.file)throw fail(409,'A saved stem belongs to an older source song. Separate the current song again.');
        inputs[kind]={file:stem.file,extension:stem.extension||'mp3'};
      }
      const settings={model,mode,voice_choice,language,...(voice_reference_id?{voice_reference_id}:{}),...(cover?lyricData:{}),brief,...direction.fields,change,cleanup,workflow_version:voiceOnly?9:8,vocal_db,backing_db,seconds,inputs};
      const same=row=>{const old=parse(row.config_json);return (old.model||'ace-step-1.5')===model&&(old.language||'unknown')===language&&(old.voice_choice||'auto')===voice_choice&&(old.mode||'accompaniment')===mode&&(!cover||old.lyrics===settings.lyrics)&&row.project_id===p.id&&row.source_file===source.file&&['brief','change','vocal_db','backing_db','seconds'].every(k=>old[k]===settings[k])&&(old.cleanup??'preserve')===cleanup&&['style_prompt','content','style_id','instrument_mode','instruments'].every(k=>JSON.stringify(old[k])===JSON.stringify(settings[k]))&&['vocals','backing'].every(k=>old.inputs?.[k]?.file===inputs[k].file&&old.inputs?.[k]?.extension===inputs[k].extension);};
      const [[prior]]=await db.query('SELECT * FROM audio_remix_arrangements WHERE user_id = ? AND request_key = ?',[user,key]);
      if(prior){if(!same(prior))throw fail(409,'This request ID belongs to another arrangement.');return res.json({arrangement:output(prior,p)});}
      // Reconcile queued jobs before enforcing the account-wide concurrency limit.
      const [unfinished]=await db.query("SELECT * FROM audio_remix_arrangements WHERE user_id = ? AND state IN ('pending','queued') ORDER BY created_at",[user]);
      const checked=new Map();
      for(const active of unfinished){
        if(active.state==='queued')try{checked.set(active.id,await peek(active));}catch(_){/* An outage cannot establish that a job is gone. */}
      }
      const nodes=(await api.get('/object_info')).data;
      const required=['PhotoStudioArrangementMetadata','PhotoStudioArrangementText','PhotoStudioFitAudio','PhotoStudioCrossfadeAudio','PhotoStudioArrangementMix','PhotoStudioArrangementMaster','SaveAudio','ReferenceTimbreAudio','VAEEncodeAudio'];if(cleanup==='remove-vocals'||cover)required.push('PhotoStudioSeparateVocals');if(cover)required.push('PhotoStudioCoverText');
      if(cover&&nodes.PhotoStudioCrossfadeAudio?.input?.required?.seconds?.[1]?.min!==0)throw fail(503,'Update the arrangement nodes on the AI server for lyric-timed covers.');
      if(cover&&!nodes.PhotoStudioCoverText?.input?.optional?.language&&!nodes.PhotoStudioCoverText?.input?.required?.language)throw fail(503,'Update PhotoStudioCoverText on the AI server to enable original-language guidance.');
      if(!require('../utils/aceStepModels').installedModels(nodes).some(m=>m.id===model))throw fail(503,'The selected cover engine is not installed on the AI server. Choose an available engine or finish installing its model and encoders.');
      if(!required.every(n=>nodes[n]))throw fail(503,cover?'Install the updated arrangement nodes (including PhotoStudioCoverText), vocal separation and ACE-Step 1.5 on the AI server to create covers.':'Install the arrangement editing nodes and ACE-Step 1.5 on the AI server.');
      const connection=await db.getConnection();const id=crypto.randomUUID();
      try{await connection.beginTransaction();await connection.query('SELECT id FROM users WHERE id = ? FOR UPDATE',[user]);const[[duplicate]]=await connection.query('SELECT * FROM audio_remix_arrangements WHERE user_id = ? AND request_key = ?',[user,key]);if(duplicate){await connection.commit();if(!same(duplicate))throw fail(409,'This request ID belongs to another arrangement.');return res.json({arrangement:output(duplicate,p)});}const[[active]]=await connection.query("SELECT * FROM audio_remix_arrangements WHERE user_id = ? AND state IN ('pending','queued') ORDER BY created_at ASC LIMIT 1",[user]);if(active){
        const ownerProject=active.project_id===p.id?p:await project(active.project_id,user);
        const snapshot=checked.get(active.id)||active;
        const modeName={'voice-only':'voice-only version',cover:'voice and arrangement version',accompaniment:'arrangement'}[parse(active.config_json).mode||'accompaniment'];
        throw Object.assign(fail(409,`Your ${modeName} is still processing in "${ownerProject.name||'your saved project'}". Its progress is available; no second job was started.`),{active_arrangement:output(snapshot,ownerProject),active_project:{id:ownerProject.id,name:ownerProject.name,workspace:ownerProject.config.workspace||'covers'}});
      }await connection.query("INSERT INTO audio_remix_arrangements (id,user_id,project_id,request_key,state,source_slot,source_file,source_name,config_json) VALUES (?,?,?,?,'pending',?,?,?,?)",[id,user,p.id,key,sourceSlot,source.file,source.name,JSON.stringify({...settings,seed:crypto.randomInt(1,1000000000)})]);await connection.commit();}catch(error){await connection.rollback();throw error;}finally{connection.release();}
      return res.status(202).json({arrangement:output(await once(await get(id,user)),p)});
    })
  };
}
module.exports={createRemixArrangementController};
