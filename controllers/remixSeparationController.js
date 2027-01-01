const crypto=require('crypto'),fs=require('fs/promises'),path=require('path'),FormData=require('form-data');
const uuid=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
const parse=value=>typeof value==='string'?JSON.parse(value):value;
const {models,modelFor,available}=require('../utils/separationModels');
function createRemixSeparationController(deps={}){
  const db=deps.db||require('../db'),api=deps.client||require('axios').create({baseURL:process.env.COMFYUI_URL||'https://comfyui.photokia.com',timeout:15000});
  const directory=path.resolve(deps.directory||'./data/remix-projects'),busy=new Map(),trackers=new Map();
  const voices=deps.voices||require('../services/voiceReferences').createVoiceReferences({db});
  const fail=(status,message)=>Object.assign(new Error(message),{status});
  const wrap=fn=>async(req,res)=>{try{return await fn(req,res);}catch(error){if(!res.headersSent)res.status(error.status||503).json({message:error.status?error.message:'Vocal separation is temporarily unavailable. Your uploaded tracks are unchanged.'});}};
  async function project(id,user){if(!uuid(id))throw fail(404,'Project not found');const [[row]]=await db.query('SELECT * FROM audio_remix_projects WHERE id = ? AND user_id = ?',[id,user]);if(!row)throw fail(404,'Project not found');return {...row,config:parse(row.config_json)};}
  async function get(id,user){const [[row]]=await db.query('SELECT * FROM audio_remix_separations WHERE id = ? AND user_id = ?',[id,user]);if(!row)throw fail(404,'Separation not found');return row;}
  function stop(id){trackers.get(id)?.close();trackers.delete(id);}
  function track(id){
    if(deps.client)return;
    if(trackers.has(id))return trackers.get(id);
    const url=new URL(api.defaults.baseURL);url.protocol=url.protocol==='https:'?'wss:':'ws:';url.pathname=url.pathname.replace(/\/$/,'')+'/ws';url.search=new URLSearchParams({clientId:id}).toString();
    const socket=new(require('ws'))(url,{handshakeTimeout:1500});let progress=0;const tracker={state:()=>progress,close:()=>{clearTimeout(expiry);socket.terminate();}};
    const expiry=setTimeout(()=>tracker.close(),2*60*60*1000);expiry.unref?.();socket.on('error',()=>{});socket.on('message',(bytes,binary)=>{if(binary)return;try{const message=JSON.parse(bytes);if(message.type==='progress'&&message.data?.prompt_id===id&&message.data.max>0)progress=Math.min(99,Math.round(message.data.value/message.data.max*100));}catch(_){}});trackers.set(id,tracker);return tracker;
  }
  const output=(row,p)=>({id:row.id,model:row.model||'demucs',model_label:modelFor(row.model)?.label||models[0].label,state:row.state,source_slot:row.source_slot,source_name:row.source_name,error:row.error||'',status:row.status||(row.state==='done'?'Vocals and instrumental ready':row.state==='failed'?'Separation failed':'Waiting for the AI server…'),progress:row.state==='done'?100:row.progress||0,source_matches_current:p.config.tracks?.[row.source_slot]?.file===row.source_file,result:row.result_json?Object.fromEntries(Object.keys(parse(row.result_json)).map(kind=>[kind,{url:`/api/audio/remixes/${row.project_id}/separation/${row.id}/${kind}`}])):null});
  async function failed(row,message){await db.query("UPDATE audio_remix_separations SET state = 'failed', error = ? WHERE id = ? AND state IN ('pending','queued')",[message,row.id]);stop(row.id);return get(row.id,row.user_id);}
  async function refresh(row){
    if(!['pending','queued'].includes(row.state)){stop(row.id);return row;}
    if(row.state==='pending'){
      const [claim]=await db.query("UPDATE audio_remix_separations SET state = 'queued', submitted_at = CURRENT_TIMESTAMP WHERE id = ? AND state = 'pending'",[row.id]);if(!claim.affectedRows)return get(row.id,row.user_id);
      try{
        const selected=modelFor(row.model);
        if(!selected)return failed(row,'The selected separation model is not supported.');
        const p=await project(row.project_id,row.user_id),source=p.config.tracks?.[row.source_slot];
        if(!source||source.file!==row.source_file||!/^[a-f0-9-]{36}\.audio$/.test(source.file))return failed(row,'The source track changed. Separate again from the new upload.');
        const ext=['wav','mp3','m4a','ogg','flac'].includes(source.extension)?source.extension:'mp3',name=`studio-separate-${row.id}.${ext}`,form=new FormData();
        form.append('image',await fs.readFile(path.join(directory,row.project_id,source.file)),{filename:name,contentType:'application/octet-stream'});form.append('type','input');form.append('overwrite','false');
        const uploaded=(await api.post('/upload/image',form,{headers:form.getHeaders(),maxBodyLength:110*1024*1024,timeout:120000})).data;
        if(uploaded.name!==name||uploaded.subfolder||uploaded.type!=='input')return failed(row,'The AI server did not accept this audio upload. Try separating again.');
        const prompt={'1':{class_type:'LoadAudio',inputs:{audio:name}},'2':{class_type:selected.node,inputs:{audio:['1',0]}},'3':{class_type:'SaveAudioMP3',inputs:{audio:['2',0],filename_prefix:`studio-separate-${row.id}/vocals`,quality:'320k'}},'4':{class_type:'SaveAudioMP3',inputs:{audio:['2',1],filename_prefix:`studio-separate-${row.id}/instrumental`,quality:'320k'}}};track(row.id);
        try{const result=(await api.post('/prompt',{prompt,prompt_id:row.id,client_id:row.id})).data;if(result.prompt_id!==row.id)return failed(row,'The AI server did not keep this request ID.');}
        catch(error){if(error.response?.status>=400&&error.response.status<500&&![408,429].includes(error.response.status))return failed(row,'The AI server rejected separation. Check the selected separation worker.');}
      }catch(_){return failed(row,'The source audio could not be sent to the AI server. Try separating again.');}
      return get(row.id,row.user_id);
    }
    const history=(await api.get('/history/'+row.id)).data[row.id];
    if(history?.status?.status_str==='error')return failed(row,'The selected model could not separate this recording. Check its separation runtime.');
    const vocal=history?.outputs?.['3']?.audio?.[0],backing=history?.outputs?.['4']?.audio?.[0];
    if(vocal&&backing){
      const result={};
      for(const [kind,item] of [['vocals',vocal],['instrumental',backing]]){
        if(item.type!=='output'||typeof item.filename!=='string'||!item.filename.startsWith(kind+'_')||!/^[a-zA-Z0-9_.-]+\.mp3$/.test(item.filename)||item.subfolder!==`studio-separate-${row.id}`)return failed(row,'The AI server returned invalid stem files.');
        const bytes=Buffer.from((await api.get('/view',{params:item,responseType:'arraybuffer',timeout:120000,maxContentLength:35*1024*1024})).data);
        if(bytes.length<128||!(bytes.toString('ascii',0,3)==='ID3'||bytes[0]===255&&(bytes[1]&224)===224))return failed(row,'The AI server returned invalid audio.');
        const file=`${row.id}-${kind}.mp3`;
        await fs.mkdir(path.join(directory,row.project_id),{recursive:true});
        const target=path.join(directory,row.project_id,file),temporary=target+'.partial';
        await fs.writeFile(temporary,bytes);await fs.rename(temporary,target);
        result[kind]={file,name:kind==='vocals'?'Isolated vocals.mp3':'Instrumental.mp3',extension:'mp3'};
      }
      await db.query("UPDATE audio_remix_separations SET state = 'done', result_json = ?, error = NULL WHERE id = ? AND state = 'queued'",[JSON.stringify(result),row.id]);
      await api.post('/history',{delete:[row.id]}).catch(()=>{});
      stop(row.id);return get(row.id,row.user_id);
    }
    if(history?.status?.completed)return failed(row,'Separation finished without both tracks. Check the Demucs node.');
    const queue=(await api.get('/queue')).data;
    if((queue.queue_running||[]).some(item=>item[1]===row.id)){const progress=track(row.id)?.state()||0;return {...row,progress,status:progress?`Separating audio · ${progress}%`:'Separating vocals and instrumental…'};}
    const position=(queue.queue_pending||[]).findIndex(item=>item[1]===row.id);if(position>=0)return {...row,status:`Queued · position ${position+1}`};
    if(Date.now()-new Date(row.submitted_at||row.created_at).getTime()>120000)return failed(row,'The AI server no longer has this request. It was not resubmitted automatically. Separate again to start a new request.');
    return row;
  }
  function once(row){if(!busy.has(row.id))busy.set(row.id,refresh(row).finally(()=>busy.delete(row.id)));return busy.get(row.id);}
  if(!deps.db){const timer=setInterval(async()=>{try{const[rows]=await db.query("SELECT * FROM audio_remix_separations WHERE state IN ('pending','queued') ORDER BY created_at LIMIT 20");await Promise.allSettled(rows.map(once));}catch(_){}},5000);timer.unref();}
  async function completed(req){
    if(!uuid(req.params.job))throw fail(404,'Stem not found');
    const p=await project(req.params.id,req.user.id),row=await get(req.params.job,req.user.id),kind=req.params.kind;
    if(row.project_id!==p.id||row.state!=='done'||!['vocals','instrumental'].includes(kind))throw fail(404,'Stem not found');
    const stem=parse(row.result_json)?.[kind];if(!stem||stem.file!==`${row.id}-${kind}.mp3`)throw fail(404,'Stem not found');
    return {p,row,kind,stem};
  }
  return {
    models:wrap(async(req,res)=>{
      let nodes={};try{nodes=(await api.get('/object_info')).data;}catch(_){}
      return res.json({models:models.map(model=>({id:model.id,label:model.label,available:available(model,nodes),reason:available(model,nodes)?'':'Not installed or unavailable on the AI server.'}))});
    }),
    saveReference:wrap(async(req,res)=>{
      const {p,row,stem}=await completed({...req,params:{...req.params,kind:'vocals'}});
      if(p.config.tracks?.source?.file!==row.source_file)throw fail(409,'The original song changed. Separate the current song before saving its voice reference.');
      if(req.body?.consent!==true)throw fail(422,'Confirm that this is your voice or you have permission to use it as a reference.');
      const name=typeof req.body.name==='string'?req.body.name.trim():'';
      if(!name||name.length>80)throw fail(422,'Give the voice sample a name (up to 80 characters).');
      const sample=await voices.importClip(req.user.id,path.join(directory,p.id,stem.file),name,req.body.start,req.body.seconds);
      return res.status(201).json(sample);
    }),
    file:wrap(async(req,res)=>{const {p,stem}=await completed(req);res.set('Cache-Control','private, no-store');res.set('X-Content-Type-Options','nosniff');res.type('audio/mpeg');if(req.query.download==='1')res.attachment(stem.name);return res.sendFile(path.join(directory,p.id,stem.file));}),
    use:wrap(async(req,res)=>{
      const {p,row,kind,stem}=await completed(req);
      if(p.config.tracks?.source?.file!==row.source_file)throw fail(409,'The original song changed. Separate the current song first.');
      const [[active]]=await db.query("SELECT (SELECT COUNT(*) FROM audio_remix_arrangements WHERE project_id = ? AND state IN ('pending','queued')) + (SELECT COUNT(*) FROM audio_remix_karaokes WHERE project_id = ? AND state IN ('pending','running','cancelling')) + COUNT(*) AS count FROM audio_remix_transcriptions WHERE project_id = ? AND state IN ('pending','queued')",[p.id,p.id,p.id]);
      if(Number(active.count))throw fail(409,'Wait for lyrics extraction to finish before changing tracks.');
      const slot=kind==='vocals'?'vocals':'backing';
      if(p.config.tracks?.[slot]&&req.body?.replace!==true)throw fail(409,'Confirm replacing the existing project track.');
      const file=crypto.randomUUID()+'.audio';await fs.copyFile(path.join(directory,p.id,stem.file),path.join(directory,p.id,file));
      try{const track={file,name:stem.name,extension:'mp3',source_file:row.source_file,seconds:p.config.tracks.source.seconds,url:`/api/audio/remixes/${p.id}/tracks/${slot}`};await db.query("UPDATE audio_remix_projects SET config_json = JSON_SET(config_json, ?, JSON_EXTRACT(?, '$')) WHERE id = ? AND user_id = ?",[`$.tracks.${slot}`,JSON.stringify(track),p.id,req.user.id]);}catch(error){await fs.unlink(path.join(directory,p.id,file)).catch(()=>{});throw error;}
      const old=p.config.tracks?.[slot];if(old?.file&&/^[a-f0-9-]{36}\.audio$/.test(old.file))await fs.unlink(path.join(directory,p.id,old.file)).catch(()=>{});
      const updated=await project(p.id,req.user.id);return res.json({id:updated.id,...updated.config});
    }),
    status:wrap(async(req,res)=>{const p=await project(req.params.id,req.user.id);const[[row]]=await db.query('SELECT * FROM audio_remix_separations WHERE project_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 1',[p.id,req.user.id]);if(!row)return res.json({separation:null});let updated=row;try{updated=await once(row);}catch(_){}return res.json({separation:output(updated,p)});}),
    start:wrap(async(req,res)=>{
      const user=req.user.id,p=await project(req.params.id,user),key=req.body?.request_key,model=req.body?.model??'demucs';
      const selected=modelFor(model);if(!selected)throw fail(422,'Choose a supported separation model.');
      if(!uuid(key))throw fail(422,'Use a valid request ID.');
      const sourceSlot='source',source=p.config.tracks?.source;if(!source)throw fail(422,'Upload the original song first.');
      const [[prior]]=await db.query('SELECT * FROM audio_remix_separations WHERE user_id = ? AND request_key = ?',[user,key]);
      if(prior){if(prior.project_id!==p.id||prior.source_file!==source.file||(prior.model||'demucs')!==model)throw fail(409,'This request ID belongs to another separation.');return res.json({separation:output(prior,p)});}
      if(!available(selected,(await api.get('/object_info/'+selected.node)).data))throw fail(503,`${selected.label} is not installed or unavailable on the AI server. Choose another model or install its worker.`);
      const connection=await db.getConnection();const id=crypto.randomUUID();
      try{await connection.beginTransaction();await connection.query('SELECT id FROM users WHERE id = ? FOR UPDATE',[user]);const[[duplicate]]=await connection.query('SELECT * FROM audio_remix_separations WHERE user_id = ? AND request_key = ?',[user,key]);if(duplicate){await connection.commit();if(duplicate.project_id!==p.id||duplicate.source_file!==source.file||(duplicate.model||'demucs')!==model)throw fail(409,'This request ID belongs to another separation.');return res.json({separation:output(duplicate,p)});}const[[count]]=await connection.query("SELECT COUNT(*) AS count FROM audio_remix_separations WHERE user_id = ? AND state IN ('pending','queued')",[user]);if(Number(count.count))throw fail(429,'Wait for your current vocal separation to finish.');await connection.query("INSERT INTO audio_remix_separations (id,user_id,project_id,request_key,state,source_slot,source_file,source_name,model) VALUES (?,?,?,?,'pending',?,?,?,?)",[id,user,p.id,key,sourceSlot,source.file,source.name,model]);await connection.commit();}catch(error){await connection.rollback();throw error;}finally{connection.release();}
      return res.status(202).json({separation:output(await once(await get(id,user)),p)});
    })
  };
}
module.exports={createRemixSeparationController};
