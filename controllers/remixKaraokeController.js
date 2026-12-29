const crypto=require('crypto'),fs=require('fs/promises'),path=require('path'),multer=require('multer'),sharp=require('sharp');
const {GenerationCancelled,throwIfCancelled,createComfyCancellation}=require('../utils/generationCancellation');
const {productionRecipe}=require('../utils/karaokeProduction');
const {matchesSong}=require('../utils/remixSources');
const {karaokeSettings,splitTimedCues}=require('../utils/karaoke'),{transcriptLyrics}=require('../utils/coverLyrics');
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value),parse=value=>typeof value==='string'?JSON.parse(value):value;
const storedFile=value=>typeof value==='string'&&/^[a-f0-9-]{36}(?:\.audio|-(?:vocals|instrumental)\.mp3)$/.test(value);
function createRemixKaraokeController(deps={}){
  const api=deps.client||require('axios').create({baseURL:process.env.COMFYUI_URL||'https://comfyui.photokia.com',timeout:30000});
  const db=deps.db||require('../db'),root=path.resolve(deps.directory||'./data/remix-projects'),renderer=deps.renderer||require('../services/karaokeRenderer').createKaraokeRenderer(),active=new Map(),runs=new Map(),cancelling=new Map(),comfyCancel=deps.canceller||createComfyCancellation(deps.client);
  const fail=(status,message)=>Object.assign(new Error(message),{status});
  const wrap=fn=>async(req,res)=>{try{return await fn(req,res);}catch(error){if(!res.headersSent)res.status(error.status||503).json({message:error.status?error.message:'Karaoke video export is temporarily unavailable.'});}};
  async function project(id,user){if(!uuid(id))throw fail(404,'Project not found');const [[row]]=await db.query('SELECT * FROM audio_remix_projects WHERE id = ? AND user_id = ?',[id,user]);if(!row)throw fail(404,'Project not found');return {...row,config:parse(row.config_json)};}
  async function get(id,user){const [[row]]=await db.query('SELECT *, (lease_until < NOW()) AS lease_expired FROM audio_remix_karaokes WHERE id = ? AND user_id = ?',[id,user]);if(!row)throw fail(404,'Karaoke export not found');return row;}
  async function output(row,p){let detail=null;try{const value=JSON.parse(await fs.readFile(path.join(root,p.id,'karaoke',row.id,'progress.json'),'utf8'));if(value.run_token===row.run_token)detail=value.detail;}catch(_){}return {production:parse(row.result_json)?.production||null,progress_detail:detail,id:row.id,state:row.state,request_key:row.request_key,progress:row.progress||0,error:row.error||'',alignment:parse(row.result_json)?.alignment||null,source_matches_current:p.config.tracks?.source?.file===row.source_file,settings:(({inputs,...settings})=>({...settings,reference_version:inputs?.reference||null,video_version:inputs?.video||null}))({...parse(row.config_json),...(parse(row.result_json)?.effective_settings||{})}),result:row.state==='done'?Object.fromEntries(Object.keys(parse(row.result_json)?.files||{}).map(kind=>[kind,{url:`/api/audio/remixes/${p.id}/karaoke/${row.id}/${kind}`}])):null};}
  async function materials(p,user){
    const source=p.config.tracks?.source;if(!source)return {source:null,backing:null,transcripts:[]};
    const [[separation]]=await db.query("SELECT * FROM audio_remix_separations WHERE project_id = ? AND user_id = ? AND source_file = ? AND state = 'done' ORDER BY created_at DESC LIMIT 1",[p.id,user,source.file]);
    const uploaded=p.config.tracks?.backing,matching=matchesSong(uploaded,source);
    const backing=(matching?uploaded:null)||parse(separation?.result_json)?.instrumental||null;
    const [rows]=await db.query("SELECT id,source_slot,source_file,model,result_json FROM audio_remix_transcriptions WHERE project_id = ? AND user_id = ? AND state = 'done' ORDER BY created_at DESC LIMIT 20",[p.id,user]);
    const transcripts=[];
    for(const row of rows){const track=p.config.tracks?.[row.source_slot],result=parse(row.result_json);if(!matchesSong(track,source)||track.file!==row.source_file||!result?.segments?.length||Number.isFinite(Number(result.duration))&&Math.abs(Number(result.duration)-Number(source.seconds))>.5)continue;
      const original=result.segments.filter(s=>typeof s.text==='string'&&s.text.trim()).map(s=>({start:Number(s.start),end:Number(s.end),text:s.text.normalize('NFC')}));
      const reviewed=p.config.lyrics?.trim()?transcriptLyrics(p.config.lyrics,result,Number(source.seconds)):null;
      const sourceCues=reviewed?.segments||original,cues=splitTimedCues(sourceCues);
      let validTiming=true;try{karaokeSettings({cues},Number(source.seconds));}catch(_){validTiming=false;}
      transcripts.push({line_timing_estimated:cues.length!==sourceCues.length,valid_timing:validTiming,id:row.id,model:row.model||'whisper-medium',language:result.language,timing:result.timing==='chunk'?'chunk':'segment',reviewed:!!reviewed,cues});
    }
    transcripts.sort((a,b)=>Number(b.valid_timing)-Number(a.valid_timing)||Number(b.reviewed)-Number(a.reviewed)||Number(a.timing==='chunk')-Number(b.timing==='chunk'));
    const vocals=matchesSong(p.config.tracks?.vocals,source)?p.config.tracks.vocals:parse(separation?.result_json)?.vocals;
    return {source,backing:storedFile(backing?.file)?backing:null,vocals:storedFile(vocals?.file)?vocals:null,transcripts};
  }
  const jobDirectory=row=>path.join(root,row.project_id,'karaoke',row.id);
  async function atomic(file,value){await fs.mkdir(path.dirname(file),{recursive:true});const temp=file+'.'+crypto.randomUUID()+'.tmp';await fs.writeFile(temp,JSON.stringify(value));await fs.rename(temp,file);}
  async function stored(file){try{return JSON.parse(await fs.readFile(file,'utf8'));}catch(error){if(error.code==='ENOENT')return null;throw error;}}
  async function settleCancellation(row){
    if(cancelling.has(row.id))return cancelling.get(row.id);
    const task=(async()=>{row=await get(row.id,row.user_id);if(row.state!=='cancelling')return;
      const directory=jobDirectory(row);await atomic(path.join(directory,'cancel.json'),{run_token:row.run_token});runs.get(row.id)?.controller.abort(new GenerationCancelled());
      const prompt=await stored(path.join(directory,'active-prompt.json'));
      if(prompt?.id){if(!await comfyCancel.cancel(prompt.id))return;
        const file=path.resolve(prompt.cacheFile||'');if(file.startsWith(path.join(root,row.project_id)+path.sep)&&file.endsWith('.task.json')){const record=await stored(file);if(record?.id===prompt.id&&!record.result)await atomic(file,{...record,cancelled:true});}}
      const stopped=await stored(path.join(directory,'worker-stopped.json'));
      if(runs.has(row.id)||row.run_token&&stopped?.run_token!==row.run_token&&!Number(row.lease_expired))return;
      await db.query("UPDATE audio_remix_karaokes SET state = 'cancelled', lease_until = NULL, error = NULL WHERE id = ? AND user_id = ? AND state = 'cancelling'",[row.id,row.user_id]);
    })().finally(()=>cancelling.delete(row.id));cancelling.set(row.id,task);return task;
  }
  async function processJob(row){
    const token=crypto.randomUUID(),[claim]=await db.query("UPDATE audio_remix_karaokes SET state = 'running', run_token = ?, lease_until = DATE_ADD(NOW(), INTERVAL 90 SECOND), error = NULL WHERE id = ? AND (state = 'pending' OR (state = 'running' AND lease_until < NOW()))",[token,row.id]);if(!claim.affectedRows)return;
    const controller=new AbortController();runs.set(row.id,{controller,token});let checking=false;const cancelCheck=setInterval(async()=>{if(checking)return;checking=true;try{if(await stored(path.join(jobDirectory(row),'cancel.json'))){controller.abort(new GenerationCancelled());return;}const current=await get(row.id,row.user_id);if(current.state!=='running'||current.run_token!==token)controller.abort(new GenerationCancelled());}catch(_){}finally{checking=false;}},1000);cancelCheck.unref?.();
    const heartbeat=setInterval(()=>db.query("UPDATE audio_remix_karaokes SET lease_until = DATE_ADD(NOW(), INTERVAL 90 SECOND) WHERE id = ? AND run_token = ? AND state = 'running'",[row.id,token]).catch(()=>{}),20000);heartbeat.unref?.();
    try{
      throwIfCancelled(controller.signal);const p=await project(row.project_id,row.user_id),settings=parse(row.config_json);if(p.config.tracks?.source?.file!==row.source_file)throw new Error('The source song changed. Create a new karaoke export.');
      const inputs={};for(const kind of ['source','backing','vocals','reference','video']){if((['vocals','reference','video'].includes(kind)||kind==='backing'&&settings.creation_mode==='automatic')&&!settings.inputs?.[kind])continue;if(!(kind==='video'?/^[a-f0-9-]{36}\.background\.video$/.test(settings.inputs?.[kind]):kind==='reference'?/^[a-f0-9-]{36}\.reference\.jpg$/.test(settings.inputs?.[kind]):storedFile(settings.inputs?.[kind])))throw new Error('Invalid saved audio input.');const file=await fs.realpath(path.join(root,p.id,settings.inputs[kind]));if(!file.startsWith(path.join(root,p.id)+path.sep))throw new Error('Invalid audio location.');inputs[kind]=file;}
      const directory=path.join(root,p.id,'karaoke',row.id,token);let last=Number(row.progress)||0,lastTime=0,lastPhase='',writes=Promise.resolve();const startedAt=new Date().toISOString();
      const files=await renderer.render(settings,inputs,directory,(value,detail={})=>{throwIfCancelled(controller.signal);const now=Date.now(),phase=detail.phase||'',next=Math.max(last,Math.min(99,Math.round(value)));if(now-lastTime<1000&&phase===lastPhase&&value<100)return;last=next;lastTime=now;lastPhase=phase;
        const safe={phase,label:String(detail.label||'Generating karaoke video').slice(0,160),stage_percent:Number.isFinite(detail.stage_percent)?Math.max(0,Math.min(100,detail.stage_percent)):null,estimated:detail.estimated!==false,scene:detail.scene||null,scene_count:detail.scene_count||null,queue_position:detail.queue_position||null,model:detail.model||null,elapsed_seconds:Number.isFinite(detail.elapsed_seconds)?Math.max(0,detail.elapsed_seconds):null,step:Number.isFinite(detail.step)?detail.step:null,steps:Number.isFinite(detail.steps)?detail.steps:null,eta_seconds:Number.isFinite(detail.eta_seconds)?Math.max(0,detail.eta_seconds):null,started_at:startedAt,updated_at:new Date().toISOString()};
        writes=writes.then(async()=>{const file=path.join(root,p.id,'karaoke',row.id,'progress.json'),temp=file+'.'+token+'.tmp';await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(temp,JSON.stringify({run_token:token,detail:safe}),'utf8');await fs.rename(temp,file);await db.query("UPDATE audio_remix_karaokes SET progress = ? WHERE id = ? AND run_token = ? AND state = 'running'",[next,row.id,token]);}).catch(()=>{});
      },{signal:controller.signal,onPrompt:async prompt=>{throwIfCancelled(controller.signal);await atomic(path.join(jobDirectory(row),'active-prompt.json'),{...prompt,run_token:token});throwIfCancelled(controller.signal);}});await writes;throwIfCancelled(controller.signal);
      let production=null;try{production=JSON.parse(await fs.readFile(path.join(directory,'production.json'),'utf8'));}catch(_){}
      let effectiveSettings=null;try{effectiveSettings=JSON.parse(await fs.readFile(path.join(directory,'effective-settings.json'),'utf8'));}catch(_){}
      let alignment=null;try{const timing=JSON.parse(await fs.readFile(path.join(directory,'word-timing.json'),'utf8'));alignment={method:timing.method,review_words:Number(timing.review_words)||0,review_lines:timing.review_lines||[],opening_alignment:timing.opening_alignment||null};}catch(_){}
      await db.query("UPDATE audio_remix_karaokes SET state = 'done', progress = 100, result_json = ?, lease_until = NULL WHERE id = ? AND run_token = ? AND state = 'running'",[JSON.stringify({directory:token,files,alignment,production,...(effectiveSettings?{effective_settings:effectiveSettings}:{})}),row.id,token]);
    }catch(error){await db.query("UPDATE audio_remix_karaokes SET state = 'failed', error = ?, lease_until = NULL WHERE id = ? AND run_token = ? AND state = 'running'",[String(error.message).slice(0,700),row.id,token]);}finally{clearInterval(heartbeat);clearInterval(cancelCheck);await atomic(path.join(jobDirectory(row),'worker-stopped.json'),{run_token:token}).catch(()=>{});if(runs.get(row.id)?.token===token)runs.delete(row.id);if(controller.signal.aborted)void settleCancellation(row).catch(()=>{});}
  }
  function kick(row){if(!active.has(row.id)){const task=processJob(row).catch(()=>{}).finally(()=>active.delete(row.id));active.set(row.id,task);}}
  if(!deps.db){const timer=setInterval(async()=>{try{const [stopping]=await db.query("SELECT * FROM audio_remix_karaokes WHERE state = 'cancelling' ORDER BY created_at LIMIT 10");for(const row of stopping)void settleCancellation(row).catch(()=>{});if(active.size)return;const [rows]=await db.query("SELECT * FROM audio_remix_karaokes WHERE state = 'pending' OR (state = 'running' AND lease_until < NOW()) ORDER BY created_at LIMIT 1");if(rows[0])kick(rows[0]);}catch(_){}},3000);timer.unref?.();}
  return {
    videoUploadMiddleware:(req,res,next)=>multer({storage:multer.diskStorage({destination:(_req,_file,done)=>{const directory=path.join(root,'.incoming');fs.mkdir(directory,{recursive:true}).then(()=>done(null,directory),done);},filename:(_req,_file,done)=>done(null,crypto.randomUUID()+'.upload')}),limits:{fileSize:200*1024*1024,files:1}}).single('video')(req,res,error=>error?res.status(error.code==='LIMIT_FILE_SIZE'?413:422).json({message:'Choose one video up to 200 MB.'}):next()),
    videoUpload:wrap(async(req,res)=>{
      let moved=false,destination=null,committed=false;try{
        const p=await project(req.params.id,req.user.id);if(!req.file?.path)throw fail(422,'Choose a background video.');
        let meta;try{meta=await renderer.probe(req.file.path,{uploaded:true});}catch(_){throw fail(422,'Choose a readable MP4, MOV or WebM video.');}
        const video=meta.streams?.find(stream=>stream.codec_type==='video'),seconds=Number(meta.format?.duration);
        if(!video||![video.width,video.height,seconds].every(Number.isFinite)||video.width<128||video.height<72||video.width*video.height>17000000||seconds<1||seconds>600||!['h264','hevc','vp8','vp9','av1','mpeg4','prores'].includes(video.codec_name))throw fail(422,'Use a supported video between 1 second and 10 minutes, up to 4K.');
        const id=crypto.randomUUID(),file=id+'.background.video';await fs.mkdir(path.join(root,p.id),{recursive:true});destination=path.join(root,p.id,file);await fs.rename(req.file.path,destination);moved=true;
        const saved={id,file,seconds,width:video.width,height:video.height};
        await db.query("UPDATE audio_remix_projects SET config_json = JSON_SET(config_json, '$.karaoke_background_video', JSON_EXTRACT(?, '$')) WHERE id = ? AND user_id = ?",[JSON.stringify(saved),p.id,req.user.id]);
        committed=true;res.status(201).json({background_video:{id,seconds,width:video.width,height:video.height}});
      }finally{if(req.file?.path&&!moved)await fs.unlink(req.file.path).catch(()=>{});if(moved&&!committed&&destination)await fs.unlink(destination).catch(()=>{});}
    }),
    referenceUploadMiddleware:(req,res,next)=>multer({storage:multer.memoryStorage(),limits:{fileSize:8*1024*1024,files:1}}).single('image')(req,res,error=>error?res.status(error.code==='LIMIT_FILE_SIZE'?413:422).json({message:'Choose one JPEG, PNG or WebP image up to 8 MB.'}):next()),
    referenceUpload:wrap(async(req,res)=>{
      const p=await project(req.params.id,req.user.id);if(!req.file?.buffer)throw fail(422,'Choose a character reference image.');
      let bytes;try{const image=sharp(req.file.buffer,{limitInputPixels:40000000,animated:false}),meta=await image.metadata();if(!['jpeg','png','webp'].includes(meta.format)||meta.pages>1)throw Error('format');bytes=await image.rotate().resize({width:1536,height:1536,fit:'inside',withoutEnlargement:true}).jpeg({quality:92}).toBuffer();}catch(_){throw fail(422,'Choose a valid JPEG, PNG or WebP image up to 40 megapixels.');}
      const id=crypto.randomUUID(),file=id+'.reference.jpg';await fs.mkdir(path.join(root,p.id),{recursive:true});await fs.writeFile(path.join(root,p.id,file),bytes,{flag:'wx'});
      try{await db.query("UPDATE audio_remix_projects SET config_json = JSON_SET(config_json, '$.karaoke_character_reference', JSON_EXTRACT(?, '$')) WHERE id = ? AND user_id = ?",[JSON.stringify({id,file}),p.id,req.user.id]);}catch(error){await fs.unlink(path.join(root,p.id,file));throw error;}
      return res.status(201).json({character_reference:{id,url:`/api/audio/remixes/${p.id}/karaoke/reference/${id}`}});
    }),
    referenceRemove:wrap(async(req,res)=>{const p=await project(req.params.id,req.user.id);await db.query("UPDATE audio_remix_projects SET config_json = JSON_REMOVE(config_json, '$.karaoke_character_reference') WHERE id = ? AND user_id = ?",[p.id,req.user.id]);return res.json({character_reference:null});}),
    referenceFile:wrap(async(req,res)=>{const p=await project(req.params.id,req.user.id),id=req.params.reference;if(!uuid(id))throw fail(404,'Reference image not found');const file=path.join(root,p.id,id+'.reference.jpg');try{await fs.access(file);}catch(_){throw fail(404,'Reference image not found');}res.set('Cache-Control','private, no-store');res.set('X-Content-Type-Options','nosniff');res.type('image/jpeg');return res.sendFile(file);}),
    prepare:wrap(async(req,res)=>{const p=await project(req.params.id,req.user.id),data=await materials(p,req.user.id);return res.json({source_ready:!!data.source,backing_ready:!!data.backing,seconds:Number(data.source?.seconds)||0,transcripts:data.transcripts,background_video:p.config.karaoke_background_video?(({id,seconds,width,height})=>({id,seconds,width,height}))(p.config.karaoke_background_video):null,character_reference:p.config.karaoke_character_reference?{id:p.config.karaoke_character_reference.id,url:`/api/audio/remixes/${p.id}/karaoke/reference/${p.config.karaoke_character_reference.id}`} :null});}),
    cancel:wrap(async(req,res)=>{const p=await project(req.params.id,req.user.id);let row=await get(req.params.job,req.user.id);if(row.project_id!==p.id)throw fail(404,'Karaoke job not found');
      if(['pending','running'].includes(row.state))await db.query("UPDATE audio_remix_karaokes SET state = 'cancelling' WHERE id = ? AND user_id = ? AND state IN ('pending','running')",[row.id,req.user.id]);
      row=await get(row.id,req.user.id);if(row.state==='cancelling'){await atomic(path.join(jobDirectory(row),'cancel.json'),{run_token:row.run_token});runs.get(row.id)?.controller.abort(new GenerationCancelled());void settleCancellation(row).catch(()=>{});}
      return res.status(row.state==='cancelling'?202:200).json({karaoke:await output(row,p)});
    }),
    status:wrap(async(req,res)=>{const p=await project(req.params.id,req.user.id),[rows]=await db.query('SELECT * FROM audio_remix_karaokes WHERE project_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 30',[p.id,req.user.id]),row=rows[0],stages={};
      const recipe=row?productionRecipe(parse(row.config_json)):null;
      for(const entry of rows)if(entry.state==='done'&&entry.source_file===p.config.tracks?.source?.file&&productionRecipe(parse(entry.config_json))===recipe){const stage=parse(entry.config_json).production_stage||'export';if(!stages[stage])stages[stage]=await output(entry,p);}
      const final=rows.find(entry=>entry.state==='done'&&(parse(entry.config_json).production_stage||'export')==='export'&&entry.source_file===p.config.tracks?.source?.file);
      return res.json({karaoke:row?await output(row,p):null,stages,completed_export:final?await output(final,p):null});}),
    start:wrap(async(req,res)=>{
      const user=req.user.id,p=await project(req.params.id,user),original=req.body||{},key=original.request_key;let body={...original};if(!uuid(key))throw fail(422,'Use a valid request ID.');
      const data=await materials(p,user);if(!data.source)throw fail(422,'Upload the original song first.');if(!data.backing&&body.creation_mode!=='automatic')throw fail(422,'Separate vocals first to create an instrumental backing, or upload a matching full-length backing stem.');
      if(!storedFile(data.source.file))throw fail(422,'Invalid saved source audio.');
      const automatic=body.creation_mode==='automatic';
      if(automatic||[body.scene_style,body.scene_model,body.scene_video_model].includes('auto')){
        const nodes=(await api.get('/object_info')).data;
        body=require('../utils/karaokeAutomatic').resolveAutomaticOptions({video_style:'dynamic',scene_motion:'animated',scene_model:'auto',scene_video_model:'auto',scene_style:'auto',...body},nodes,[p.name,p.config.lyrics,body.cues?.map(cue=>cue.text).join(' ')].filter(Boolean).join(' '));
        if(automatic){
          if(!data.backing&&!nodes.PhotoStudioSeparateVocals)throw fail(503,'Vocal separation is not installed on the AI server.');
          body.cues=body.cues?.length?body.cues:data.transcripts.find(transcript=>transcript.valid_timing)?.cues||[];
          if(!body.cues.length&&!nodes.PhotoStudioTranscribeLyrics)throw fail(503,'Lyrics extraction is not installed on the AI server.');
          body.production_version=1;body.production_stage='export';
          const language=body.language||p.config.arrangement?.language;
          const choices=nodes.PhotoStudioTranscribeLyrics?.input?.optional?.model?.[0]||[];
          body.automatic_asr=language==='vi'&&choices.includes('vietlyrics-large-v2')?'vietlyrics-large-v2':'whisper-medium';
        }
      }
      const reference=p.config.karaoke_character_reference;
      if(body.reference_character!==undefined&&typeof body.reference_character!=='boolean')throw fail(422,'Choose whether to use the character reference.');
      if(body.reference_character===true&&(!uuid(reference?.id)||reference.file!==reference.id+'.reference.jpg'))throw fail(422,'Upload a character reference image first.');
      if(body.reference_character===true&&((body.scene_model||'klein')!=='klein'||body.character_background==='none'||body.video_style&&body.video_style!=='dynamic'))throw fail(422,'Character references require AI scenes, the Klein model and a cast with people.');
      const settings={...(automatic?{automatic_asr:body.automatic_asr,automatic_selection:body.automatic_selection,automatic_source_extension:data.source.extension||'mp3'}:{}),reference_character:body.reference_character===true,...karaokeSettings({...body,language:body.language||p.config.arrangement?.language||data.transcripts[0]?.language||'vi'},Number(data.source.seconds)),inputs:{...(body.video_style==='uploaded'&&p.config.karaoke_background_video?{video:p.config.karaoke_background_video.file}:{}),...(body.reference_character===true?{reference:reference.file}:{}),source:data.source.file,...(data.backing?{backing:data.backing.file}:{}),...(data.vocals?{vocals:data.vocals.file}:{})}};
      if(settings.video_style==='uploaded'&&!/^[a-f0-9-]{36}\.background\.video$/.test(settings.inputs.video||''))throw fail(422,'Upload a background video first.');
      if(['storyboard','sample'].includes(settings.production_stage)&&settings.video_style!=='dynamic')throw fail(422,'Storyboards and animation samples require AI scenes.');
      if(settings.production_stage==='sample'&&settings.scene_motion!=='animated')throw fail(422,'Choose animated scenes for the sample.');
      if(settings.production_version===1&&!automatic){
        const receipt=async(stage)=>{const key=stage+'_job';if(!settings[key]||!settings[stage+'_approved'])throw fail(422,'Review and approve the '+stage+' first.');const prior=await get(settings[key],user);if(prior.project_id!==p.id||prior.source_file!==data.source.file||prior.state!=='done'||parse(prior.config_json).production_stage!==stage||productionRecipe(parse(prior.config_json))!==productionRecipe(settings))throw fail(409,'The '+stage+' approval does not match these settings. Generate it again.');};
        if(settings.production_stage==='export')await receipt('preview');
        else if(settings.video_style==='dynamic'&&['sample','preview'].includes(settings.production_stage)){await receipt('storyboard');if(settings.production_stage==='preview'&&settings.scene_motion==='animated')await receipt('sample');}
      }
      const same=row=>row.project_id===p.id&&row.source_file===data.source.file&&JSON.stringify(parse(row.config_json))===JSON.stringify(settings);
      const [[prior]]=await db.query('SELECT * FROM audio_remix_karaokes WHERE user_id = ? AND request_key = ?',[user,key]);if(prior){if(!same(prior))throw fail(409,'This request ID belongs to another karaoke export.');return res.json({karaoke:await output(prior,p)});}
      const connection=await db.getConnection(),id=crypto.randomUUID();
      try{await connection.beginTransaction();await connection.query('SELECT id FROM users WHERE id = ? FOR UPDATE',[user]);await connection.query('SELECT id FROM audio_remix_projects WHERE id = ? FOR UPDATE',[p.id]);
        const [[duplicate]]=await connection.query('SELECT * FROM audio_remix_karaokes WHERE user_id = ? AND request_key = ?',[user,key]);if(duplicate){await connection.commit();if(!same(duplicate))throw fail(409,'This request ID belongs to another karaoke export.');return res.json({karaoke:await output(duplicate,p)});}
        const [[count]]=await connection.query("SELECT COUNT(*) AS count FROM audio_remix_karaokes WHERE user_id = ? AND state IN ('pending','running','cancelling')",[user]);if(Number(count.count))throw fail(429,'Wait for your current karaoke export to finish.');
        const latest=await project(p.id,user);if(latest.config.tracks?.source?.file!==data.source.file||JSON.stringify(latest.config.tracks?.backing)!==JSON.stringify(p.config.tracks?.backing))throw fail(409,'The audio changed while preparing this export. Refresh and try again.');
        await connection.query("INSERT INTO audio_remix_karaokes (id,user_id,project_id,request_key,state,source_file,config_json) VALUES (?,?,?,?,'pending',?,?)",[id,user,p.id,key,data.source.file,JSON.stringify(settings)]);await connection.commit();
      }catch(error){await connection.rollback();throw error;}finally{connection.release();}
      const row=await get(id,user);if(deps.runImmediately)kick(row);return res.status(202).json({karaoke:await output(row,p)});
    }),
    file:wrap(async(req,res)=>{const p=await project(req.params.id,req.user.id),row=await get(req.params.job,req.user.id),kind=req.params.kind,names={production:'production.json',sample:'sample.mp4',off:'vocals-off.mp4',on:'vocals-on.mp4',switchable:'switchable.mp4',lyrics:'lyrics.srt',timing:'word-timing.json',storyboard:'storyboard.json',brief:'song-brief.json',playback:'scene-playback.json',cover:'cover.jpg'},result=parse(row.result_json);
      for(let index=0;index<8;index++)names['scene_'+index]='scene-'+index+'.jpg';
      if(row.project_id!==p.id||row.state!=='done'||!Object.hasOwn(names,kind)||!uuid(result?.directory)||result.files?.[kind]!==names[kind])throw fail(404,'Karaoke file not found');
      res.set('Cache-Control','private, no-store');res.set('X-Content-Type-Options','nosniff');res.type(kind==='cover'||/^scene_[0-7]$/.test(kind)?'image/jpeg':kind==='lyrics'?'application/x-subrip; charset=utf-8':['production','timing','storyboard','brief','playback'].includes(kind)?'application/json; charset=utf-8':'video/mp4');if(req.query.download==='1')res.attachment(names[kind]);return res.sendFile(path.join(root,p.id,'karaoke',row.id,result.directory,names[kind]));
    }),
    processJob,settleCancellation
  };
}
module.exports={createRemixKaraokeController};
