const {matchesSong}=require('../utils/remixSources');
const {transcriptionModels}=require('../utils/transcriptionModels');
const crypto=require('crypto'),fs=require('fs/promises'),path=require('path'),FormData=require('form-data');
const uuid=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
const parse=value=>typeof value==='string'?JSON.parse(value):value;
function createRemixTranscriptionController(deps={}){
  const db=deps.db||require('../db'),api=deps.client||require('axios').create({baseURL:process.env.COMFYUI_URL||'https://comfyui.photokia.com',timeout:15000});
  const directory=path.resolve(deps.directory||'./data/remix-projects'),busy=new Map(),trackers=new Map();
  const fail=(status,message)=>Object.assign(new Error(message),{status});
  const wrap=fn=>async(req,res)=>{try{return await fn(req,res);}catch(error){if(!res.headersSent)res.status(error.status||503).json({message:error.status?error.message:'Lyrics transcription is temporarily unavailable. Your existing lyrics are unchanged.'});}};
  async function project(id,user){if(!uuid(id))throw fail(404,'Project not found');const [[row]]=await db.query('SELECT * FROM audio_remix_projects WHERE id = ? AND user_id = ?',[id,user]);if(!row)throw fail(404,'Project not found');return {...row,config:parse(row.config_json)};}
  async function get(id,user){const [[row]]=await db.query('SELECT * FROM audio_remix_transcriptions WHERE id = ? AND user_id = ?',[id,user]);if(!row)throw fail(404,'Transcription not found');return row;}
  function stop(id){trackers.get(id)?.close();trackers.delete(id);}
  function track(id){
    if(deps.client)return;
    if(trackers.has(id))return trackers.get(id);
    const url=new URL(api.defaults.baseURL);url.protocol=url.protocol==='https:'?'wss:':'ws:';url.pathname=url.pathname.replace(/\/$/,'')+'/ws';url.search=new URLSearchParams({clientId:id}).toString();
    const socket=new(require('ws'))(url,{handshakeTimeout:1500});let progress=0;const tracker={state:()=>progress,close:()=>{clearTimeout(expiry);socket.terminate();}};
    const expiry=setTimeout(()=>tracker.close(),2*60*60*1000);expiry.unref?.();socket.on('error',()=>{});socket.on('message',(bytes,binary)=>{if(binary)return;try{const message=JSON.parse(bytes);if(message.type==='progress'&&message.data?.prompt_id===id&&message.data.max>0)progress=Math.min(99,Math.round(message.data.value/message.data.max*100));}catch(_){}});trackers.set(id,tracker);return tracker;
  }
  const output=(row,p)=>({id:row.id,state:row.state,source_slot:row.source_slot,source_name:row.source_name,language:row.language,model:row.model||'whisper-medium',error:row.error||'',status:row.status||(row.state==='done'?'Transcript ready for review':row.state==='failed'?'Transcription failed':'Waiting for the AI server…'),progress:row.state==='done'?100:row.progress||0,source_matches_current:p.config.tracks?.[row.source_slot]?.file===row.source_file&&matchesSong(p.config.tracks?.[row.source_slot],p.config.tracks?.source),result:row.result_json?parse(row.result_json):null});
  async function failed(row,message){await db.query("UPDATE audio_remix_transcriptions SET state = 'failed', error = ? WHERE id = ? AND state IN ('pending','queued')",[message,row.id]);stop(row.id);return get(row.id,row.user_id);}
  async function refresh(row){
    if(!['pending','queued'].includes(row.state)){stop(row.id);return row;}
    if(row.state==='pending'){
      const [claim]=await db.query("UPDATE audio_remix_transcriptions SET state = 'queued', submitted_at = CURRENT_TIMESTAMP WHERE id = ? AND state = 'pending'",[row.id]);if(!claim.affectedRows)return get(row.id,row.user_id);
      try{
        const p=await project(row.project_id,row.user_id),source=p.config.tracks?.[row.source_slot];
        if(!source||source.file!==row.source_file||!/^[a-f0-9-]{36}\.audio$/.test(source.file))return failed(row,'The source track changed. Extract again from the new upload.');
        const ext=['wav','mp3','m4a','ogg','flac'].includes(source.extension)?source.extension:'mp3',name=`studio-transcribe-${row.id}.${ext}`,form=new FormData();
        form.append('image',await fs.readFile(path.join(directory,row.project_id,source.file)),{filename:name,contentType:'application/octet-stream'});form.append('type','input');form.append('overwrite','false');
        const uploaded=(await api.post('/upload/image',form,{headers:form.getHeaders(),maxBodyLength:110*1024*1024,timeout:120000})).data;
        if(uploaded.name!==name||uploaded.subfolder||uploaded.type!=='input')return failed(row,'The AI server did not accept this audio upload. Try extracting again.');
        const prompt={'1':{class_type:'LoadAudio',inputs:{audio:name}},'2':{class_type:'PhotoStudioTranscribeLyrics',inputs:{audio:['1',0],language:row.language,...(row.model&&row.model!=='whisper-medium'?{model:row.model}:{})}},'3':{class_type:'PreviewAny',inputs:{source:['2',0]}}};track(row.id);
        try{const result=(await api.post('/prompt',{prompt,prompt_id:row.id,client_id:row.id})).data;if(result.prompt_id!==row.id)return failed(row,'The AI server did not keep this request ID.');}
        catch(error){if(error.response?.status>=400&&error.response.status<500&&![408,429].includes(error.response.status))return failed(row,'The AI server rejected transcription. Check the installed transcription node.');}
      }catch(_){return failed(row,'The source audio could not be sent to the AI server. Try extracting again.');}
      return get(row.id,row.user_id);
    }
    const history=(await api.get('/history/'+row.id)).data[row.id];
    if(history?.status?.status_str==='error')return failed(row,'The selected model could not transcribe this recording. Try an isolated vocal track, or check the transcription runtime.');
    const text=history?.outputs?.['3']?.text?.[0];
    if(typeof text==='string'){
      let result;try{result=JSON.parse(text);}catch(_){return failed(row,'The AI server returned an unreadable transcript.');}
      if(typeof result.lyrics!=='string'||result.lyrics.length>30000||!Array.isArray(result.segments)||result.segments.length>1200||!result.segments.every(s=>s&&typeof s.text==='string'&&Number.isFinite(s.start)&&Number.isFinite(s.end)&&s.start>=0&&s.end>=s.start))return failed(row,'The AI server returned an invalid transcript.');
      if(!result.lyrics.trim())return failed(row,'No clear vocals were detected. Try uploading an isolated vocal track.');
      // Do not write into the owner's editable lyrics automatically.
      const cleaned={model:row.model||'whisper-medium',timing:result.timing==='chunk'?'chunk':'segment',lyrics:result.lyrics,language:String(result.language||row.language).slice(0,12),duration:Number(result.duration)||0,segments:result.segments.map(s=>({start:Number(s.start)||0,end:Number(s.end)||0,text:String(s.text||'').slice(0,2000),review:s.review===true}))};
      await db.query("UPDATE audio_remix_transcriptions SET state = 'done', result_json = ?, error = NULL WHERE id = ? AND state = 'queued'",[JSON.stringify(cleaned),row.id]);
      await api.post('/history',{delete:[row.id]}).catch(()=>{});
      stop(row.id);return get(row.id,row.user_id);
    }
    if(history?.status?.completed)return failed(row,'Transcription finished without text. Try a clearer vocal recording.');
    const queue=(await api.get('/queue')).data;
    if((queue.queue_running||[]).some(item=>item[1]===row.id)){const progress=track(row.id)?.state()||0;return {...row,progress,status:progress?`Transcribing vocals · ${progress}%`:'Loading the selected model / transcribing vocals…'};}
    const position=(queue.queue_pending||[]).findIndex(item=>item[1]===row.id);if(position>=0)return {...row,status:`Queued · position ${position+1}`};
    if(Date.now()-new Date(row.submitted_at||row.created_at).getTime()>120000)return failed(row,'The AI server no longer has this request. It was not resubmitted automatically. Extract again to start a new request.');
    return row;
  }
  function once(row){if(!busy.has(row.id))busy.set(row.id,refresh(row).finally(()=>busy.delete(row.id)));return busy.get(row.id);}
  if(!deps.db){const timer=setInterval(async()=>{try{const[rows]=await db.query("SELECT * FROM audio_remix_transcriptions WHERE state IN ('pending','queued') ORDER BY created_at LIMIT 20");await Promise.allSettled(rows.map(once));}catch(_){}},5000);timer.unref();}
  return {
    status:wrap(async(req,res)=>{const p=await project(req.params.id,req.user.id);const[[row]]=await db.query('SELECT * FROM audio_remix_transcriptions WHERE project_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 1',[p.id,req.user.id]);if(!row)return res.json({transcription:null});let updated=row;try{updated=await once(row);}catch(_){}return res.json({transcription:output(updated,p)});}),
    start:wrap(async(req,res)=>{
      const user=req.user.id,p=await project(req.params.id,user),slot=req.body?.source_slot||'auto',key=req.body?.request_key,model=req.body?.model||'whisper-medium';let language=req.body?.language||'auto';
      const selected=transcriptionModels.find(item=>item.id===model);if(!selected||selected.languages&&!selected.languages.includes(language))throw fail(422,'Choose a supported model and language. VietLyrics is for Vietnamese.');if(model==='vietlyrics-large-v2'&&language==='auto')language='vi';
      if(!uuid(key)||!['auto','vi','en','es','fr','de','it','pt','ja','ko','zh','hi','ar'].includes(language)||!['auto','source','vocals'].includes(slot))throw fail(422,'Choose a source, supported language and valid request ID.');
      const sourceSlot=slot==='auto'?(matchesSong(p.config.tracks?.vocals,p.config.tracks?.source)?'vocals':'source'):slot,source=p.config.tracks?.[sourceSlot];if(!source)throw fail(422,'Upload the original song or a vocal stem first.');if(!matchesSong(source,p.config.tracks?.source))throw fail(422,'This vocal stem does not match the current song. Separate the current song again or choose Original song.');
      const [[prior]]=await db.query('SELECT * FROM audio_remix_transcriptions WHERE user_id = ? AND request_key = ?',[user,key]);
      if(prior){if(prior.project_id!==p.id||prior.source_file!==source.file||prior.language!==language||(prior.model||'whisper-medium')!==model)throw fail(409,'This request ID belongs to another transcription.');return res.json({transcription:output(prior,p)});}
      const node=(await api.get('/object_info/PhotoStudioTranscribeLyrics')).data.PhotoStudioTranscribeLyrics;if(!node)throw fail(503,'The transcription node is not installed on the AI server.');const available=node.input?.optional?.model?.[0];if(model!=='whisper-medium'&&(!Array.isArray(available)||!available.includes(model)))throw fail(503,'The selected model is not ready on the AI server. Check its model files and transcription node.');
      const connection=await db.getConnection();const id=crypto.randomUUID();
      try{await connection.beginTransaction();await connection.query('SELECT id FROM users WHERE id = ? FOR UPDATE',[user]);const[[duplicate]]=await connection.query('SELECT * FROM audio_remix_transcriptions WHERE user_id = ? AND request_key = ?',[user,key]);if(duplicate){await connection.commit();if(duplicate.project_id!==p.id||duplicate.source_file!==source.file||duplicate.language!==language||(duplicate.model||'whisper-medium')!==model)throw fail(409,'This request ID belongs to another transcription.');return res.json({transcription:output(duplicate,p)});}const[[count]]=await connection.query("SELECT COUNT(*) AS count FROM audio_remix_transcriptions WHERE user_id = ? AND state IN ('pending','queued')",[user]);if(Number(count.count))throw fail(429,'Wait for your current lyrics extraction to finish.');await connection.query("INSERT INTO audio_remix_transcriptions (id,user_id,project_id,request_key,state,source_slot,source_file,source_name,language,model) VALUES (?,?,?,?,'pending',?,?,?,?,?)",[id,user,p.id,key,sourceSlot,source.file,source.name,language,model]);await connection.commit();}catch(error){await connection.rollback();throw error;}finally{connection.release();}
      return res.status(202).json({transcription:output(await once(await get(id,user)),p)});
    })
  };
}
module.exports={createRemixTranscriptionController};
