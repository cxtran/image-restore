const crypto=require('crypto');
const fs=require('fs/promises');
const path=require('path');
const sharp=require('sharp');
const {pipeline}=require('stream/promises');
const {Transform}=require('stream');
const {createWriteStream}=require('fs');
const {uuid,fail,emptyProject,validateProject,planStoryboard,parseDirectorResult,choice}=require('../utils/musicVideoProject');
const {generationSettings,buildMusicVideoWorkflow,validateGraph,capabilities}=require('../utils/musicVideoWorkflow');
const {createMusicVideoMedia}=require('./musicVideoMedia');
const {createComfyCancellation}=require('../utils/generationCancellation');
const parse=value=>typeof value==='string'?JSON.parse(value):value;
const error=(status,message)=>Object.assign(new Error(message),{status});
function createMusicVideoStudio(deps={}) {
  const db=deps.db||require('../db'),root=path.resolve(deps.root||process.env.MUSIC_VIDEO_STORAGE||'./data/music-videos');
  const api=deps.client||require('axios').create({baseURL:process.env.COMFYUI_URL||'https://comfyui.photokia.com',timeout:30000});
  const media=deps.media||createMusicVideoMedia(),cancel=deps.cancel||createComfyCancellation(api);
  let inventory,expires=0,busy=false,timer;
  const trackers=new Map();
  function track(row,graph) {
    if(!trackers.has(row.id)) {
      const tracker=deps.trackProgress?deps.trackProgress(row.id):deps.client?null:require('../utils/comfyuiProgress').trackProgress(api.defaults.baseURL,row.id,undefined,{ttlMs:24*60*60*1000,kind:row.kind==='scene'?'video':'image'});
      if(tracker)trackers.set(row.id,tracker);
    }
    if(graph)trackers.get(row.id)?.setWorkflow?.(graph);return trackers.get(row.id);
  }
  function stopTracking(id){trackers.get(id)?.close();trackers.delete(id);}
  const assetPath=a=>{if(!uuid(a.project_id)||!uuid(a.id)||!['wav','mp3','m4a','aac','flac','opus','png','mp4','webm'].includes(a.extension))throw error(404,'Media not found.');return path.join(root,a.project_id,`${a.id}.${a.extension}`);};
  async function project(id,user,connection=db) {
    if(!uuid(id))throw error(404,'Project not found.');
    const [[row]]=await connection.query('SELECT * FROM music_video_projects WHERE id = ? AND user_id = ?',[id,user]);
    if(!row)throw error(404,'Project not found.');return {...row,config:parse(row.config_json)};
  }
  async function asset(id,p,user) {
    if(!uuid(id))throw error(404,'Asset not found.');
    const [[a]]=await db.query('SELECT * FROM music_video_assets WHERE id = ? AND project_id = ? AND user_id = ?',[id,p,user]);
    if(!a)throw error(404,'Asset not found.');return {...a,metadata:parse(a.metadata_json)};
  }
  async function job(id,p,user) {
    if(!uuid(id))throw error(404,'Job not found.');
    const [[j]]=await db.query('SELECT * FROM music_video_jobs WHERE id = ? AND project_id = ? AND user_id = ?',[id,p,user]);
    if(!j)throw error(404,'Job not found.');return {...j,config:parse(j.config_json),result:parse(j.result_json)};
  }
  const assetView=a=>({id:a.id,kind:a.kind,name:a.name,extension:a.extension,metadata:a.metadata||parse(a.metadata_json),url:`/api/music-videos/${a.project_id}/assets/${a.id}`});
  const jobView=j=>({id:j.id,kind:j.kind,scene_id:j.scene_id,state:j.state,error:j.error,created_at:j.created_at,
    config:j.config||parse(j.config_json),result:j.result||parse(j.result_json),progress:parse(j.progress_json)||null});
  async function detail(id,user) {
    const p=await project(id,user),[assets]=await db.query('SELECT * FROM music_video_assets WHERE project_id = ? AND user_id = ? ORDER BY created_at',[id,user]);
    const [jobs]=await db.query('SELECT * FROM music_video_jobs WHERE project_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 500',[id,user]);
    return {id:p.id,revision:p.revision,archived:!!p.archived,updated_at:p.updated_at,config:p.config,assets:assets.map(assetView),jobs:jobs.map(jobView)};
  }
  async function create(user,name) {
    const p=emptyProject(name),id=crypto.randomUUID();
    const [[count]]=await db.query('SELECT COUNT(*) AS count FROM music_video_projects WHERE user_id = ?',[user]);
    if(count.count>=50)throw fail('Maximum 50 projects. Archive or export your work before removing a project.');
    await db.query('INSERT INTO music_video_projects (id,user_id,name,config_json) VALUES (?,?,?,?)',[id,user,p.name,JSON.stringify(p)]);
    return detail(id,user);
  }
  async function validateReferences(p,id,user) {
    for(const slot of ['soundtrack','vocals','instrumental'])if(p[slot]&&(await asset(p[slot],id,user)).kind!=='audio')throw fail('Choose an audio asset.');
    for(const c of p.characters) for(const ref of c.references) if((await asset(ref,id,user)).kind!=='image')throw fail('Choose an image reference.');
    for(const s of p.scenes) {
      if(s.reference&&(await asset(s.reference,id,user)).kind!=='image')throw fail('Choose an image reference.');
      if(s.selected_job){const j=await job(s.selected_job,id,user);if(j.state!=='done'||j.kind!=='scene')throw fail('Choose a finished scene clip.');}
    }
    for(const c of p.timeline) {const j=await job(c.job,id,user);if(j.state!=='done'||j.kind!=='scene'||c.in+c.duration>j.result.duration+.05)throw fail('A timeline clip exceeds its generated media.');}
  }
  async function save(id,user,input,revision,archived) {
    if(!input||typeof input!=='object')throw fail('Project configuration is required.');
    const current=await project(id,user),duration=input.soundtrack?(await asset(input.soundtrack,id,user)).metadata.duration:600;
    const p=validateProject(input,duration);await validateReferences(p,id,user);
    if(!Number.isSafeInteger(revision)||revision<1)throw fail('A project revision is required.');
    const [result]=await db.query('UPDATE music_video_projects SET name = ?, config_json = ?, archived = ?, revision = revision + 1 WHERE id = ? AND user_id = ? AND revision = ?',
      [p.name,JSON.stringify(p),archived===undefined?current.archived:archived===true,id,user,revision]);
    if(!result.affectedRows)throw error(409,'This project changed in another tab. Your local edits are preserved; reload or save them as a recovery file.');
    return detail(id,user);
  }
  const outputId=(jobId,slot)=>{const h=crypto.createHash('sha256').update(jobId+':'+slot).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20,32)}`;};
  async function addAsset(p,user,kind,name,extension,bytes,metadata,knownId) {
    if(knownId){const [[existing]]=await db.query('SELECT * FROM music_video_assets WHERE id = ? AND project_id = ? AND user_id = ?',[knownId,p,user]);if(existing){await fs.access(assetPath(existing));return {...existing,metadata:parse(existing.metadata_json)};}}
    const [[count]]=await db.query('SELECT COUNT(*) AS count FROM music_video_assets WHERE project_id = ? AND user_id = ?',[p,user]);
    if(count.count>=500)throw fail('This project has reached its 500-asset storage limit.');
    const a={id:knownId||crypto.randomUUID(),project_id:p,user_id:user,kind,name:String(name).replace(/[\x00-\x1f]/g,'').slice(0,180),extension,metadata};
    const file=assetPath(a);await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700});
    const temporary=file+'.'+crypto.randomUUID()+'.tmp';
    try {if(typeof bytes==='string'){await fs.copyFile(bytes,temporary,require('fs').constants.COPYFILE_EXCL);await fs.chmod(temporary,0o600);}else await fs.writeFile(temporary,bytes,{flag:'wx',mode:0o600});await fs.rename(temporary,file);await db.query('INSERT INTO music_video_assets (id,project_id,user_id,kind,name,extension,metadata_json) VALUES (?,?,?,?,?,?,?)',[a.id,p,user,kind,a.name,extension,JSON.stringify(metadata)]);}
    finally{await fs.unlink(temporary).catch(()=>{});}
    return a;
  }
  async function upload(id,user,file,consent) {
    await project(id,user);if(consent!=='true'||!file)throw fail('Confirm permission to use the song, photo and identifiable likeness.');
    const [[count]]=await db.query('SELECT COUNT(*) AS count FROM music_video_assets WHERE project_id = ? AND user_id = ?',[id,user]);
    if(count.count>=500)throw fail('This project has reached its 500-asset limit.');
    const extension=path.extname(file.originalname).slice(1).toLowerCase();
    if(['png','jpg','jpeg','webp'].includes(extension)) {
      let bytes;try{bytes=await sharp(file.buffer,{limitInputPixels:40000000}).rotate().resize({width:2048,height:2048,fit:'inside',withoutEnlargement:true}).png().toBuffer();}catch(_){throw fail('Use a valid JPEG, PNG or WebP image under 40 megapixels.');}
      const m=await sharp(bytes).metadata();return assetView(await addAsset(id,user,'image',file.originalname,'png',bytes,{width:m.width,height:m.height,consent_at:new Date().toISOString()}));
    }
    if(!['mp3','wav','flac','m4a','aac','opus'].includes(extension))throw fail('Use MP3, WAV, FLAC, M4A, AAC, OPUS, JPEG, PNG or WebP.');
    const h=file.buffer.subarray(0,12),magic=h.toString('ascii');
    if(!(magic.startsWith('OggS')||magic.startsWith('ID3')||h[0]===255&&(h[1]&224)===224||magic.startsWith('fLaC')||magic.startsWith('RIFF')&&magic.slice(8,12)==='WAVE'||magic.slice(4,8)==='ftyp'))throw fail('The file content is not a supported audio format.');
    const work=path.join(root,id,'temp');await fs.mkdir(work,{recursive:true,mode:0o700});const temp=path.join(work,crypto.randomUUID()+'.'+extension);
    try {await fs.writeFile(temp,file.buffer,{flag:'wx',mode:0o600});const metadata=await media.audio(temp);return assetView(await addAsset(id,user,'audio',file.originalname,extension,file.buffer,{...metadata,consent_at:new Date().toISOString()}));}
    finally{await fs.unlink(temp).catch(()=>{});}
  }
  async function nodes() {
    if(inventory&&Date.now()<expires)return inventory;
    inventory=(await api.get('/object_info')).data;expires=Date.now()+60000;return inventory;
  }
  async function status() {
    let modes,worker={available:false},processing=false,formats=[];
    try {const info=await nodes();modes=capabilities(info);const stats=(await api.get('/system_stats')).data;
      worker={available:true,gpus:(stats.devices||[]).map(d=>({name:d.name.replace(/^cuda:\d+\s*/,''),vram_total:d.vram_total,vram_free:d.vram_free})),ram_total:stats.system?.ram_total};}
    catch(_){modes=['singing','cinematic','scenery','draft','character','separation'].map(type=>({type,available:false,missing:['The AI worker is unavailable.']}));}
    try {processing=await media.available();formats=media.formats?await media.formats():['h264'];}catch(_){}
    return {worker,modes,ffmpeg:processing,formats,transcription_models:inventory?.PhotoStudioTranscribeLyrics?.input?.optional?.model?.[0]||[],limits:{max_song_seconds:600,max_scene_seconds:5,max_generation_pixels:832*480},workflow_version:1};
  }
  async function enqueue(id,user,body) {
    const p=await project(id,user);if(p.archived)throw fail('Unarchive this project before generating.');
    if(body.consent!==true)throw fail('Confirm permission to use the song, photographs and likenesses.');
    if(!uuid(body.request_key))throw fail('A unique request ID is required.');
    const [[prior]]=await db.query('SELECT * FROM music_video_jobs WHERE user_id = ? AND request_key = ?',[user,body.request_key]);
    if(prior){if(prior.project_id!==id||prior.kind!==(body.kind||'scene')||prior.scene_id!==(body.scene_id||null))throw error(409,'This request ID belongs to another production task.');return jobView(prior);}
    let kind=body.kind||'scene',config={},sceneId=null;
    if(kind==='scene') {
      const s=p.config.scenes.find(s=>s.id===body.scene_id);if(!s)throw fail('Save the scene before generating.');
      config=generationSettings(s,body.settings);sceneId=s.id;
      if(!config.prompt)throw fail('Describe the scene before generating.');
      const c=p.config.characters.find(c=>c.id===s.character);
      config.reference=s.reference||c?.references?.[0]||null;
      if(c) {config.prompt=[config.prompt,c.prompt,c.description,c.clothing,c.identity].filter(Boolean).join('. ');config.negative_prompt=[config.negative_prompt,c.negative].filter(Boolean).join(', ');}
      if(['singing','cinematic'].includes(s.type)&&!config.reference)throw fail('Add a character photograph or scene reference first.');
      if(s.type==='scenery')config.reference=null;
      if(config.reference&&(await asset(config.reference,id,user)).kind!=='image')throw fail('Choose a character image.');
      if(s.type==='singing') {
        config.audio=body.audio==='original'?p.config.soundtrack:p.config.vocals||p.config.soundtrack;
        const audio=await asset(config.audio,id,user);if(audio.kind!=='audio'||s.end>audio.metadata.duration+.025)throw fail('The audio must cover the complete singing scene.');
        if(audio.metadata.source_asset&&audio.metadata.source_asset!==p.config.soundtrack)throw fail('This vocal stem belongs to a previous soundtrack. Separate the current song or choose Original soundtrack.');
      }
    } else if(kind==='separation') {
      const a=await asset(p.config.soundtrack,id,user);if(a.kind!=='audio')throw fail('Choose a soundtrack first.');
      config={type:'separation',audio:a.id,duration:a.metadata.duration};
    } else if(kind==='transcription') {
      const a=await asset(p.config.vocals||p.config.soundtrack,id,user);if(a.kind!=='audio')throw fail('Choose the original song or a vocal stem first.');
      if(a.metadata.source_asset&&a.metadata.source_asset!==p.config.soundtrack)throw fail('This vocal stem belongs to a previous soundtrack. Clear the vocal selection or separate the current song.');
      config={type:kind,audio:a.id,duration:a.metadata.duration,language:choice(body.language||'auto',['auto','vi','en']),model:choice(body.model||'whisper-medium',['whisper-medium','vietlyrics-large-v2','qwen3-asr-1.7b'])};
      if(config.model==='vietlyrics-large-v2'&&config.language==='en')throw fail('Choose Vietnamese or automatic language detection for VietLyrics.');
    } else if(kind==='planner') {
      const a=await asset(p.config.soundtrack,id,user),scenes=planStoryboard(p.config,a.metadata.duration,body.mode||'phrases');
      if(scenes.length>120)throw fail('The AI director supports up to 120 shots per request. Use the timing-based planner or longer lyric phrases for this song.');
      config={type:kind,scenes,mode:body.mode||'phrases',prompt:JSON.stringify({direction:p.config.direction,characters:p.config.characters.map(c=>({name:c.name,appearance:c.description,clothing:c.clothing})),lyrics:p.config.lyrics,
        scenes:scenes.map((s,i)=>({index:i+1,start:s.start,end:s.end,type:s.type})),schema:{scenes:[{index:1,prompt:'motion and performance prompt, up to 100 words',image_prompt:'reference image prompt',camera:'camera movement',lighting:'lighting',emotion:'emotion',location:'environment'}]}})};
    } else if(kind==='character') {
      if(typeof body.prompt!=='string'||!body.prompt.trim()||body.prompt.length>2000)throw fail('Describe the character in up to 2,000 characters.');
      config={type:'character',prompt:body.prompt,seed:crypto.randomInt(2147483647)};
    } else if(kind==='export') {
      if(!p.config.soundtrack||!p.config.timeline.length)throw fail('Add the original soundtrack and timeline clips before export.');
      if(p.config.timeline.length>100)throw fail('Export up to 100 clips per composition.');
      if(!['h264','h265','webm'].includes(body.format||'h264'))throw fail('Choose a supported export codec.');
      if(media.formats&&!(await media.formats()).includes(body.format||'h264'))throw error(503,'This export codec is unavailable in the installed FFmpeg build.');
      await validateReferences(p.config,id,user);await media.available();
      config={type:'export',project:structuredClone(p.config),format:body.format||'h264',revision:p.revision};
    } else throw fail('Unsupported production task.');
    if(kind!=='export') {
        const graph=buildMusicVideoWorkflow(config,'validation',{image:config.reference?'check.png':undefined,audio:'check.wav'}),missing=validateGraph(graph,await nodes());
      if(missing.length)throw error(503,'This workflow is unavailable. Check the studio capability report.');
    }
    // Serialize user quotas using the existing MySQL row lock pattern.
    const connection=await db.getConnection();let jobId=crypto.randomUUID();
    try {await connection.beginTransaction();await connection.query('SELECT id FROM users WHERE id = ? FOR UPDATE',[user]);
      const [[count]]=await connection.query("SELECT COUNT(*) AS count FROM music_video_jobs WHERE user_id = ? AND state IN ('pending','submitting','queued','running','cancelling')",[user]);
      if(count.count>=4)throw fail('Finish or cancel an active job before adding another. Maximum four active jobs.');
      await connection.query('INSERT INTO music_video_jobs (id,project_id,user_id,request_key,kind,scene_id,config_json) VALUES (?,?,?,?,?,?,?)',[jobId,id,user,body.request_key,kind,sceneId,JSON.stringify(config)]);
      await connection.commit();
    } catch(e){await connection.rollback();if(e.code==='ER_DUP_ENTRY'){const [[row]]=await db.query('SELECT * FROM music_video_jobs WHERE user_id = ? AND request_key = ?',[user,body.request_key]);if(row?.project_id===id)return jobView(row);}throw e;}
    finally{connection.release();}
    return jobView(await job(jobId,id,user));
  }
  async function uploadToComfy(a) {
    const form=new(require('form-data'))();form.append('image',await fs.readFile(assetPath(a)),{filename:`music-video-${a.id}.${a.extension}`});form.append('overwrite','false');
    const value=(await api.post('/upload/image',form,{headers:form.getHeaders(),maxBodyLength:150*1024*1024,timeout:120000})).data;
    if(typeof value.name!=='string'||!value.name||/[\\/\0]/.test(value.name)||value.subfolder)throw new Error('Invalid AI upload response');return value.name;
  }
  async function download(output,extension,work) {
    if(typeof output?.filename!=='string'||!/^[\w.-]+$/.test(output.filename)||!output.filename.toLowerCase().endsWith('.'+extension)||output.type&&output.type!=='output'||/[\0]|(^|[\\/])\.\.([\\/]|$)/.test(output.subfolder||''))throw new Error('Invalid worker output');
    const file=path.join(work,crypto.randomUUID()+'.'+extension),response=await api.get('/view',{params:{...output,type:'output'},responseType:'stream',timeout:300000});
    let total=0;try {await pipeline(response.data,new Transform({transform(chunk,_enc,cb){total+=chunk.length;cb(total>1024*1024*1024?new Error('Output exceeds 1 GB limit'):null,chunk);}}),createWriteStream(file,{flags:'wx',mode:0o600}));return file;}
    catch(e){await fs.unlink(file).catch(()=>{});throw e;}
  }
  async function completed(row,history,work) {
    const c=parse(row.config_json),outputs=history.outputs||{};let result;
    if(row.kind==='transcription'||row.kind==='planner') {
      const raw=(outputs['19']?.text||[]).join('\n');
      if(row.kind==='planner') result={scenes:parseDirectorResult(raw,c.scenes),method:'AI director proposal. Review every scene before generating.'};
      else {let transcript;try{transcript=JSON.parse(raw);}catch(_){throw fail('The transcription returned unreadable data. Existing lyrics are unchanged.');}
        if(!Array.isArray(transcript.segments)||!transcript.segments.length||transcript.segments.length>1200||transcript.segments.some(l=>!Number.isFinite(l.start)||!Number.isFinite(l.end)||l.start<0||l.end<=l.start||l.end>c.duration+.05||typeof l.text!=='string'||!l.text.trim()||l.text.length>1000))throw fail('No valid timed vocals were returned. Review the recording or try a vocal stem.');
        result={lyrics:transcript.segments.map(l=>({start:l.start,end:Math.min(c.duration,l.end),text:l.text.normalize('NFC'),review:l.review===true})),model:c.model,language:transcript.language,source_asset:c.audio,review_required:true};
      }
    } else if(row.kind==='separation') {
      result={};for(const [slot,node] of [['vocals','3'],['instrumental','19']]) {
        const out=outputs[node]?.audio?.[0];if(!out)throw new Error('Missing separated track');
        const ext=path.extname(out.filename).slice(1).toLowerCase();if(!['flac','wav'].includes(ext))throw new Error('Expected lossless audio');
        const source=await download(out,ext,work),fitted=path.join(work,slot+'.wav');await media.fitAudio(source,fitted,c.duration);
        const a=await addAsset(row.project_id,row.user_id,'audio',slot+'.wav','wav',fitted,{...await media.audio(fitted),source_asset:c.audio},outputId(row.id,slot));result[slot]=assetView(a);
      }
    } else if(row.kind==='character') {
      const source=await download(outputs['19']?.images?.[0],'png',work),bytes=await sharp(source,{limitInputPixels:40000000}).png().toBuffer(),m=await sharp(bytes).metadata();
      result={asset:assetView(await addAsset(row.project_id,row.user_id,'image','AI character','png',bytes,{width:m.width,height:m.height},outputId(row.id,'character')))};
    } else {
      const out=[...(outputs['19']?.images||[]),...(outputs['19']?.videos||[]),...(outputs['19']?.gifs||[])].find(x=>/\.mp4$/i.test(x.filename||''));
      const source=await download(out,'mp4',work),meta=await media.inspect(source),v=meta.streams?.find(s=>s.codec_type==='video');
      if(!v||!Number.isFinite(meta.duration)||meta.duration<c.seconds-1/c.fps||v.width!==c.width||v.height!==c.height)throw new Error('Generated video does not match the requested timing or dimensions');
      const a=await addAsset(row.project_id,row.user_id,'video','Scene clip','mp4',source,{duration:meta.duration,width:v.width,height:v.height,fps:c.fps},outputId(row.id,'scene'));
      result={asset:assetView(a),duration:meta.duration,source_start:c.start,requested_seconds:c.seconds};
    }
    await db.query("UPDATE music_video_jobs SET state = 'done', result_json = ?, error = NULL WHERE id = ? AND state IN ('queued','submitting')",[JSON.stringify(result),row.id]);
  }
  async function processJob(row) {
    const c=parse(row.config_json),work=path.join(root,row.project_id,'temp',row.id);await fs.mkdir(work,{recursive:true,mode:0o700});
    try {
      if(row.state==='cancelling') {if(row.kind==='export'||await cancel.cancel(row.id)){await db.query("UPDATE music_video_jobs SET state = 'cancelled' WHERE id = ? AND state = 'cancelling'",[row.id]);stopTracking(row.id);}return;}
      if(row.kind==='export') {
        // A process interruption leaves a recoverable failure, never a second hidden encoder.
        if(row.state==='running'){await db.query("UPDATE music_video_jobs SET state = 'failed', error = 'Export interrupted. Retry to render again; project assets are retained.' WHERE id = ? AND state = 'running'",[row.id]);return;}
        const [claim]=await db.query("UPDATE music_video_jobs SET state = 'running' WHERE id = ? AND state = 'pending'",[row.id]);if(!claim.affectedRows)return;
        const p=c.project,clips=[];
        for(const clip of [...p.timeline].sort((a,b)=>(a.track==='overlay')-(b.track==='overlay')||a.start-b.start)) {
          const j=await job(clip.job,row.project_id,row.user_id),a=await asset(j.result.asset.id,row.project_id,row.user_id);clips.push({...clip,file:assetPath(a)});
        }
        const a=await asset(p.soundtrack,row.project_id,row.user_id),extension=c.format==='webm'?'webm':'mp4',output=path.join(work,'export.'+extension),abort=new AbortController();
        const heartbeat=setInterval(()=>job(row.id,row.project_id,row.user_id).then(j=>{if(j.state==='cancelling')abort.abort();}).catch(()=>{}),1000);heartbeat.unref();
        try {const meta=await media.compose({project:p,clips,audio:assetPath(a),output,format:c.format,work,signal:abort.signal});
          const result={asset:assetView(await addAsset(row.project_id,row.user_id,'export',p.name+'.'+extension,extension,output,meta,outputId(row.id,'export'))),...meta};
          await db.query("UPDATE music_video_jobs SET state = 'done', result_json = ? WHERE id = ? AND state = 'running'",[JSON.stringify(result),row.id]);}
        finally{clearInterval(heartbeat);}return;
      }
      if(row.state==='pending') {
        const q=(await api.get('/queue')).data;if(q.queue_running?.length||q.queue_pending?.length)return;
        const inputs={};if(c.reference)inputs.image=await uploadToComfy(await asset(c.reference,row.project_id,row.user_id));if(c.audio)inputs.audio=await uploadToComfy(await asset(c.audio,row.project_id,row.user_id));
        const graph=buildMusicVideoWorkflow(c,row.id,inputs);if(validateGraph(graph,await nodes()).length)throw error(422,'The installed workflow changed. Refresh capabilities before retrying.');
        await track(row,graph)?.ready;
        const [claim]=await db.query("UPDATE music_video_jobs SET state = 'submitting', submitted_at = CURRENT_TIMESTAMP WHERE id = ? AND state = 'pending'",[row.id]);if(!claim.affectedRows){stopTracking(row.id);return;}
        try {const response=(await api.post('/prompt',{prompt:graph,prompt_id:row.id,client_id:row.id})).data;
          if(response.prompt_id!==row.id)throw error(422,'The worker did not retain this job ID.');
          await db.query("UPDATE music_video_jobs SET state = 'queued' WHERE id = ? AND state = 'submitting'",[row.id]);
        }catch(e){if(e.status||e.response?.status>=400&&e.response.status<500&&![408,429].includes(e.response.status))throw error(422,'The worker rejected this workflow. Check model dependencies.');}
        return;
      }
      const history=(await api.get('/history/'+row.id)).data[row.id];
      if(history?.status?.status_str==='error')throw error(422,'The AI worker could not generate this scene. Review its diagnostics and retry with a smaller setting.');
      if(history?.status?.completed){await completed(row,history,work);stopTracking(row.id);return;}
      const q=(await api.get('/queue')).data;
      const running=(q.queue_running||[]).find(x=>x[1]===row.id),position=(q.queue_pending||[]).findIndex(x=>x[1]===row.id);
      if(running||position>=0) {
        const live=running?track(row,running[2])?.state():null;
        const progress=running?live||{status:'Worker processing · waiting for step updates',progress:null}:{status:`Queued · position ${position+1}`,queue_position:position+1,progress:null};
        await db.query('UPDATE music_video_jobs SET progress_json = ? WHERE id = ?',[JSON.stringify(progress),row.id]);return;
      }
      if(Date.now()-new Date(row.submitted_at).getTime()>120000)throw error(422,'The worker no longer has this job. It was not automatically resubmitted. Retry explicitly.');
    } catch(e) {
      if(e.status||e.code==='GENERATION_CANCELLED'||row.kind==='export') {
        stopTracking(row.id);
        console.error('Music video job failed',row.id,e.message);
        await db.query("UPDATE music_video_jobs SET state = CASE WHEN state = 'cancelling' THEN 'cancelled' ELSE 'failed' END, error = ? WHERE id = ? AND state NOT IN ('done','cancelled')",[e.status?e.message:e.code==='GENERATION_CANCELLED'?'Cancelled.':'Media processing failed. Check the server diagnostic log.',row.id]);
      } else if(e.isAxiosError || ['ECONNRESET','ETIMEDOUT','ECONNREFUSED'].includes(e.code)) console.error('Music video worker connection failure',row.id,e.code);
      else {
        stopTracking(row.id);
        console.error('Music video processing failure',row.id,e.message);
        await db.query("UPDATE music_video_jobs SET state = CASE WHEN state = 'cancelling' THEN 'cancelled' ELSE 'failed' END, error = 'Worker output validation failed. Check server diagnostics before retrying.' WHERE id = ? AND state NOT IN ('done','cancelled')",[row.id]);
      }
    } finally {await fs.rm(work,{recursive:true,force:true}).catch(()=>{});}
  }
  async function tick() {
    if(busy)return;busy=true;let connection,locked=false;
    try {
      connection=await db.getConnection();const [[lock]]=await connection.query('SELECT GET_LOCK(?, 0) AS acquired',['music-video-dispatch']);locked=Number(lock.acquired)===1;if(!locked)return;
      const [rows]=await db.query("SELECT * FROM music_video_jobs WHERE state IN ('pending','submitting','queued','running','cancelling') ORDER BY CASE WHEN state = 'pending' THEN 1 ELSE 0 END, created_at LIMIT 20");
      // ComfyUI remains the sole GPU execution queue. At most one new GPU prompt per tick.
      for(const row of rows) {await processJob(row);if(row.state==='pending')break;}
    } catch(e){console.error('Music video dispatcher unavailable:',e.code||e.name);}
    finally{if(locked)await connection.query('SELECT RELEASE_LOCK(?)',['music-video-dispatch']).catch(()=>{});connection?.release();busy=false;}
  }
  async function cancelJob(id,user,jobId) {
    await project(id,user);const j=await job(jobId,id,user);if(['done','failed','cancelled'].includes(j.state))return jobView(j);
    await db.query("UPDATE music_video_jobs SET state = CASE WHEN state = 'pending' THEN 'cancelled' ELSE 'cancelling' END WHERE id = ? AND project_id = ? AND user_id = ? AND state IN ('pending','queued','submitting','running')",[jobId,id,user]);return jobView(await job(jobId,id,user));
  }
  async function remove(id,user) {
    await project(id,user);const connection=await db.getConnection();
    try {await connection.beginTransaction();await connection.query('SELECT id FROM users WHERE id = ? FOR UPDATE',[user]);
      const [[active]]=await connection.query("SELECT COUNT(*) AS count FROM music_video_jobs WHERE project_id = ? AND user_id = ? AND state IN ('pending','submitting','queued','running','cancelling')",[id,user]);
      if(active.count)throw error(409,'Cancel or finish active jobs before deleting the project.');
      await connection.query('DELETE FROM music_video_projects WHERE id = ? AND user_id = ?',[id,user]);await connection.commit();
    }catch(e){await connection.rollback();throw e;}finally{connection.release();}
    await fs.rm(path.join(root,id),{recursive:true,force:true});
  }
  async function duplicate(id,user) {
    const original=await detail(id,user),copy=await create(user,original.config.name.slice(0,110)+' copy'),mapping=new Map();
    try {
      for(const view of original.assets) {
        const a=await asset(view.id,id,user),newAsset=await addAsset(copy.id,user,a.kind,a.name,a.extension,assetPath(a),a.metadata);mapping.set(a.id,newAsset.id);
      }
      for(const j of original.jobs.filter(j=>j.state==='done'&&j.kind==='scene'))mapping.set(j.id,crypto.randomUUID());
      const rewrite=value=>Array.isArray(value)?value.map(rewrite):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,rewrite(v)])):typeof value==='string'&&mapping.has(value)?mapping.get(value):value;
      for(const view of original.assets)await db.query('UPDATE music_video_assets SET metadata_json = ? WHERE id = ? AND project_id = ? AND user_id = ?',
        [JSON.stringify(rewrite(view.metadata)),mapping.get(view.id),copy.id,user]);
      for(const j of original.jobs.filter(j=>j.state==='done'&&j.kind==='scene')) {
        const result=rewrite(j.result);result.asset=assetView(await asset(result.asset.id,copy.id,user));
        await db.query("INSERT INTO music_video_jobs (id,project_id,user_id,request_key,kind,scene_id,state,config_json,result_json) VALUES (?,?,?,?,?,?,'done',?,?)",
          [mapping.get(j.id),copy.id,user,crypto.randomUUID(),j.kind,j.scene_id,JSON.stringify(rewrite(j.config)),JSON.stringify(result)]);
      }
      return save(copy.id,user,rewrite(original.config),copy.revision,false);
    } catch(e){await remove(copy.id,user).catch(()=>{});throw e;}
  }
  return {db,root,project,asset,job,detail,create,save,upload,assetPath,status,enqueue,cancelJob,remove,tick,
    duplicate,
    start(){if(!timer){timer=setInterval(tick,5000);timer.unref();void tick();}},stop(){clearInterval(timer);timer=null;for(const id of trackers.keys())stopTracking(id);}};
}
module.exports={createMusicVideoStudio,parse};
