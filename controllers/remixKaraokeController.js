const crypto=require('crypto'),fs=require('fs/promises'),path=require('path'),multer=require('multer'),sharp=require('sharp');
const {matchesSong}=require('../utils/remixSources');
const {karaokeSettings,splitTimedCues}=require('../utils/karaoke'),{transcriptLyrics}=require('../utils/coverLyrics');
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value),parse=value=>typeof value==='string'?JSON.parse(value):value;
const storedFile=value=>typeof value==='string'&&/^[a-f0-9-]{36}(?:\.audio|-(?:vocals|instrumental)\.mp3)$/.test(value);
function createRemixKaraokeController(deps={}){
  const db=deps.db||require('../db'),root=path.resolve(deps.directory||'./data/remix-projects'),renderer=deps.renderer||require('../services/karaokeRenderer').createKaraokeRenderer(),active=new Map();
  const fail=(status,message)=>Object.assign(new Error(message),{status});
  const wrap=fn=>async(req,res)=>{try{return await fn(req,res);}catch(error){if(!res.headersSent)res.status(error.status||503).json({message:error.status?error.message:'Karaoke video export is temporarily unavailable.'});}};
  async function project(id,user){if(!uuid(id))throw fail(404,'Project not found');const [[row]]=await db.query('SELECT * FROM audio_remix_projects WHERE id = ? AND user_id = ?',[id,user]);if(!row)throw fail(404,'Project not found');return {...row,config:parse(row.config_json)};}
  async function get(id,user){const [[row]]=await db.query('SELECT * FROM audio_remix_karaokes WHERE id = ? AND user_id = ?',[id,user]);if(!row)throw fail(404,'Karaoke export not found');return row;}
  async function output(row,p){let detail=null;try{const value=JSON.parse(await fs.readFile(path.join(root,p.id,'karaoke',row.id,'progress.json'),'utf8'));if(value.run_token===row.run_token)detail=value.detail;}catch(_){}return {progress_detail:detail,id:row.id,state:row.state,request_key:row.request_key,progress:row.progress||0,error:row.error||'',alignment:parse(row.result_json)?.alignment||null,source_matches_current:p.config.tracks?.source?.file===row.source_file,settings:(({inputs,...settings})=>settings)(parse(row.config_json)),result:row.state==='done'?Object.fromEntries(Object.keys(parse(row.result_json)?.files||{}).map(kind=>[kind,{url:`/api/audio/remixes/${p.id}/karaoke/${row.id}/${kind}`}])):null};}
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
    const vocals=parse(separation?.result_json)?.vocals;
    return {source,backing:storedFile(backing?.file)?backing:null,vocals:storedFile(vocals?.file)?vocals:null,transcripts};
  }
  async function processJob(row){
    const token=crypto.randomUUID(),[claim]=await db.query("UPDATE audio_remix_karaokes SET state = 'running', run_token = ?, lease_until = DATE_ADD(NOW(), INTERVAL 90 SECOND), error = NULL WHERE id = ? AND (state = 'pending' OR (state = 'running' AND lease_until < NOW()))",[token,row.id]);if(!claim.affectedRows)return;
    const heartbeat=setInterval(()=>db.query("UPDATE audio_remix_karaokes SET lease_until = DATE_ADD(NOW(), INTERVAL 90 SECOND) WHERE id = ? AND run_token = ? AND state = 'running'",[row.id,token]).catch(()=>{}),20000);heartbeat.unref?.();
    try{
      const p=await project(row.project_id,row.user_id),settings=parse(row.config_json);if(p.config.tracks?.source?.file!==row.source_file)throw new Error('The source song changed. Create a new karaoke export.');
      const inputs={};for(const kind of ['source','backing','vocals','reference']){if(['vocals','reference'].includes(kind)&&!settings.inputs?.[kind])continue;if(!(kind==='reference'?/^[a-f0-9-]{36}\.reference\.jpg$/.test(settings.inputs?.[kind]):storedFile(settings.inputs?.[kind])))throw new Error('Invalid saved audio input.');const file=await fs.realpath(path.join(root,p.id,settings.inputs[kind]));if(!file.startsWith(path.join(root,p.id)+path.sep))throw new Error('Invalid audio location.');inputs[kind]=file;}
      const directory=path.join(root,p.id,'karaoke',row.id,token);let last=Number(row.progress)||0,lastTime=0,lastPhase='',writes=Promise.resolve();const startedAt=new Date().toISOString();
      const files=await renderer.render(settings,inputs,directory,(value,detail={})=>{const now=Date.now(),phase=detail.phase||'',next=Math.max(last,Math.min(99,Math.round(value)));if(now-lastTime<1000&&phase===lastPhase&&value<100)return;last=next;lastTime=now;lastPhase=phase;
        const safe={phase,label:String(detail.label||'Generating karaoke video').slice(0,160),stage_percent:Number.isFinite(detail.stage_percent)?Math.max(0,Math.min(100,detail.stage_percent)):null,estimated:detail.estimated!==false,scene:detail.scene||null,scene_count:detail.scene_count||null,queue_position:detail.queue_position||null,model:detail.model||null,started_at:startedAt,updated_at:new Date().toISOString()};
        writes=writes.then(async()=>{const file=path.join(root,p.id,'karaoke',row.id,'progress.json'),temp=file+'.'+token+'.tmp';await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(temp,JSON.stringify({run_token:token,detail:safe}),'utf8');await fs.rename(temp,file);await db.query("UPDATE audio_remix_karaokes SET progress = ? WHERE id = ? AND run_token = ? AND state = 'running'",[next,row.id,token]);}).catch(()=>{});
      });await writes;
      let alignment=null;try{const timing=JSON.parse(await fs.readFile(path.join(directory,'word-timing.json'),'utf8'));alignment={method:timing.method,review_words:Number(timing.review_words)||0,review_lines:timing.review_lines||[],opening_alignment:timing.opening_alignment||null};}catch(_){}
      await db.query("UPDATE audio_remix_karaokes SET state = 'done', progress = 100, result_json = ?, lease_until = NULL WHERE id = ? AND run_token = ? AND state = 'running'",[JSON.stringify({directory:token,files,alignment}),row.id,token]);
    }catch(error){await db.query("UPDATE audio_remix_karaokes SET state = 'failed', error = ?, lease_until = NULL WHERE id = ? AND run_token = ? AND state = 'running'",[String(error.message).slice(0,700),row.id,token]);}finally{clearInterval(heartbeat);}
  }
  function kick(row){if(!active.has(row.id)){const task=processJob(row).catch(()=>{}).finally(()=>active.delete(row.id));active.set(row.id,task);}}
  if(!deps.db){const timer=setInterval(async()=>{if(active.size)return;try{const [rows]=await db.query("SELECT * FROM audio_remix_karaokes WHERE state = 'pending' OR (state = 'running' AND lease_until < NOW()) ORDER BY created_at LIMIT 1");if(rows[0])kick(rows[0]);}catch(_){}},3000);timer.unref?.();}
  return {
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
    prepare:wrap(async(req,res)=>{const p=await project(req.params.id,req.user.id),data=await materials(p,req.user.id);return res.json({source_ready:!!data.source,backing_ready:!!data.backing,seconds:Number(data.source?.seconds)||0,transcripts:data.transcripts,character_reference:p.config.karaoke_character_reference?{id:p.config.karaoke_character_reference.id,url:`/api/audio/remixes/${p.id}/karaoke/reference/${p.config.karaoke_character_reference.id}`} :null});}),
    status:wrap(async(req,res)=>{const p=await project(req.params.id,req.user.id),[[row]]=await db.query('SELECT * FROM audio_remix_karaokes WHERE project_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 1',[p.id,req.user.id]);return res.json({karaoke:row?await output(row,p):null});}),
    start:wrap(async(req,res)=>{
      const user=req.user.id,p=await project(req.params.id,user),body=req.body||{},key=body.request_key;if(!uuid(key))throw fail(422,'Use a valid request ID.');
      const data=await materials(p,user);if(!data.source)throw fail(422,'Upload the original song first.');if(!data.backing)throw fail(422,'Separate vocals first to create an instrumental backing, or upload a matching full-length backing stem.');
      if(!storedFile(data.source.file))throw fail(422,'Invalid saved source audio.');
      const reference=p.config.karaoke_character_reference;
      if(body.reference_character!==undefined&&typeof body.reference_character!=='boolean')throw fail(422,'Choose whether to use the character reference.');
      if(body.reference_character===true&&(!uuid(reference?.id)||reference.file!==reference.id+'.reference.jpg'))throw fail(422,'Upload a character reference image first.');
      if(body.reference_character===true&&((body.scene_model||'klein')!=='klein'||body.character_background==='none'||body.video_style&&body.video_style!=='dynamic'))throw fail(422,'Character references require AI scenes, the Klein model and a cast with people.');
      const settings={reference_character:body.reference_character===true,...karaokeSettings({...body,language:body.language||p.config.arrangement?.language||data.transcripts[0]?.language||'vi'},Number(data.source.seconds)),inputs:{...(body.reference_character===true?{reference:reference.file}:{}),source:data.source.file,backing:data.backing.file,...(data.vocals?{vocals:data.vocals.file}:{})}};
      const same=row=>row.project_id===p.id&&row.source_file===data.source.file&&JSON.stringify(parse(row.config_json))===JSON.stringify(settings);
      const [[prior]]=await db.query('SELECT * FROM audio_remix_karaokes WHERE user_id = ? AND request_key = ?',[user,key]);if(prior){if(!same(prior))throw fail(409,'This request ID belongs to another karaoke export.');return res.json({karaoke:await output(prior,p)});}
      const connection=await db.getConnection(),id=crypto.randomUUID();
      try{await connection.beginTransaction();await connection.query('SELECT id FROM users WHERE id = ? FOR UPDATE',[user]);await connection.query('SELECT id FROM audio_remix_projects WHERE id = ? FOR UPDATE',[p.id]);
        const [[duplicate]]=await connection.query('SELECT * FROM audio_remix_karaokes WHERE user_id = ? AND request_key = ?',[user,key]);if(duplicate){await connection.commit();if(!same(duplicate))throw fail(409,'This request ID belongs to another karaoke export.');return res.json({karaoke:await output(duplicate,p)});}
        const [[count]]=await connection.query("SELECT COUNT(*) AS count FROM audio_remix_karaokes WHERE user_id = ? AND state IN ('pending','running')",[user]);if(Number(count.count))throw fail(429,'Wait for your current karaoke export to finish.');
        const latest=await project(p.id,user);if(latest.config.tracks?.source?.file!==data.source.file||JSON.stringify(latest.config.tracks?.backing)!==JSON.stringify(p.config.tracks?.backing))throw fail(409,'The audio changed while preparing this export. Refresh and try again.');
        await connection.query("INSERT INTO audio_remix_karaokes (id,user_id,project_id,request_key,state,source_file,config_json) VALUES (?,?,?,?,'pending',?,?)",[id,user,p.id,key,data.source.file,JSON.stringify(settings)]);await connection.commit();
      }catch(error){await connection.rollback();throw error;}finally{connection.release();}
      const row=await get(id,user);if(deps.runImmediately)kick(row);return res.status(202).json({karaoke:await output(row,p)});
    }),
    file:wrap(async(req,res)=>{const p=await project(req.params.id,req.user.id),row=await get(req.params.job,req.user.id),kind=req.params.kind,names={off:'vocals-off.mp4',on:'vocals-on.mp4',switchable:'switchable.mp4',lyrics:'lyrics.srt',timing:'word-timing.json',storyboard:'storyboard.json',brief:'song-brief.json',playback:'scene-playback.json',cover:'cover.jpg'},result=parse(row.result_json);
      if(row.project_id!==p.id||row.state!=='done'||!Object.hasOwn(names,kind)||!uuid(result?.directory)||result.files?.[kind]!==names[kind])throw fail(404,'Karaoke file not found');
      res.set('Cache-Control','private, no-store');res.set('X-Content-Type-Options','nosniff');res.type(kind==='cover'?'image/jpeg':kind==='lyrics'?'application/x-subrip; charset=utf-8':['timing','storyboard','brief','playback'].includes(kind)?'application/json; charset=utf-8':'video/mp4');if(req.query.download==='1')res.attachment(names[kind]);return res.sendFile(path.join(root,p.id,'karaoke',row.id,result.directory,names[kind]));
    }),
    processJob
  };
}
module.exports={createRemixKaraokeController};
