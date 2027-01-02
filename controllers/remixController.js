const fs=require('fs/promises'),path=require('path'),crypto=require('crypto'),multer=require('multer');
const {promisify}=require('util'),execute=promisify(require('child_process').execFile);
const coverVoices=require('../public/cover-voices');
const uuid=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
function createRemixController(deps={}){
  const db=deps.db||require('../db'),root=path.resolve(deps.directory||'./data/remix-projects'),run=deps.execute||execute;
  const voices=deps.voices||require('../services/voiceReferences').createVoiceReferences({db});
  const fail=(status,message)=>Object.assign(new Error(message),{status});
  const config=row=>typeof row.config_json==='string'?JSON.parse(row.config_json):row.config_json;
  const output=row=>({id:row.id,name:row.name,...config(row),workspace:config(row).workspace||'covers',created_at:row.created_at,updated_at:row.updated_at});
  function workspace(value){if(value===undefined)return 'covers';if(!['covers','karaoke'].includes(value))throw fail(422,'Choose covers or karaoke workspace.');return value;}
  const wrap=fn=>async(req,res)=>{try{return await fn(req,res);}catch(error){if(!res.headersSent)res.status(error.status||503).json({message:error.status?error.message:'Remix workspace is temporarily unavailable.'});}};
  async function owned(id,user){if(!uuid(id))throw fail(404,'Project not found');const [[row]]=await db.query('SELECT * FROM audio_remix_projects WHERE id = ? AND user_id = ?',[id,user]);if(!row)throw fail(404,'Project not found');return row;}
  function settings(body={}){
    const direction=require('../utils/remixBrief').remixBrief(body);
    const name=typeof body.name==='string'?body.name.trim():'',brief=direction.brief,lyrics=typeof body.lyrics==='string'?body.lyrics:'';
    if(!name||name.length>120||brief.length>(direction.fields.content!==undefined?6500:3000)||lyrics.length>30000)throw fail(422,'Use a project name up to 120 characters, content/direction up to 3,000, style up to 2,000, and lyrics up to 30,000.');
    const arrangement=body.arrangement||{change:'balanced',vocal_db:0,backing_db:0};
    const model=require('../utils/aceStepModels').modelFor(arrangement.model).id;
    const voice_choice=coverVoices.validate(arrangement.voice_choice),language=coverVoices.validateLanguage(arrangement.language);
    const mode=arrangement.mode||'accompaniment';
    if(!['cover','accompaniment','voice-only'].includes(mode))throw fail(422,'Choose voice only, arrangement only, or voice and arrangement.');
    const cleanup=arrangement.cleanup??'preserve';
    if(!['preserve','remove-vocals'].includes(cleanup))throw fail(422,'Choose a supported backing cleanup option.');
    if(!['subtle','balanced','bold'].includes(arrangement.change)||!Number.isFinite(arrangement.vocal_db)||arrangement.vocal_db< -18||arrangement.vocal_db>6||!Number.isFinite(arrangement.backing_db)||arrangement.backing_db< -24||arrangement.backing_db>6)throw fail(422,'Choose supported arrangement settings.');
    return {name,brief,...direction.fields,lyrics,preserve_melody:true,preserve_lyrics:true,arrangement:{model,mode,voice_choice,language,change:arrangement.change,cleanup,cleanup_version:2,mix_version:2,vocal_db:arrangement.vocal_db,backing_db:arrangement.backing_db}};
  }
  async function validateReference(s,user){const id=coverVoices.referenceId(s.arrangement.voice_choice);if(s.arrangement.mode!=='accompaniment'&&id)await voices.owned(id,user);}
  const imports=new Set();
  const controller={
    uploadMiddleware:multer({storage:multer.memoryStorage(),limits:{fileSize:100*1024*1024,files:1}}).single('audio'),
    importDownloaded:wrap(async(req,res)=>{
      await owned(req.params.id,req.user.id);
      if(req.body.consent!==true)throw fail(422,'Confirm ownership or permission to adapt this audio.');
      if(imports.has(req.user.id))throw fail(429,'Wait for your current song import to finish.');
      imports.add(req.user.id);
      try {
        const audio=deps.downloadedAudio||require('../services/youtubeAudio').createYoutubeAudio();
        const source=await audio.file(req.body.job_id,req.user.id,req.body.index);
        if((await fs.stat(source.path)).size>100*1024*1024)throw fail(413,'Cover source audio must be 100 MB or smaller. Choose a compressed version.');
        req.params.slot='source';req.file={originalname:(source.item.title||'Downloaded song').slice(0,140)+path.extname(source.path),buffer:await fs.readFile(source.path)};req.body={consent:'true'};
        return await controller.upload(req,res);
      }finally{imports.delete(req.user.id);}
    }),
    list:wrap(async(req,res)=>{const scope=workspace(req.query?.workspace);const [rows]=await db.query("SELECT * FROM audio_remix_projects WHERE user_id = ? AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(config_json, '$.workspace')), 'covers') = ? ORDER BY updated_at DESC LIMIT 50",[req.user.id,scope]);return res.json(rows.map(output));}),
    create:wrap(async(req,res)=>{const s=settings(req.body),scope=workspace(req.body?.workspace),id=crypto.randomUUID();await validateReference(s,req.user.id);const [[count]]=await db.query('SELECT COUNT(*) AS count FROM audio_remix_projects WHERE user_id = ?',[req.user.id]);if(Number(count.count)>=50)throw fail(422,'Remove a project before adding another. Maximum 50 projects.');await db.query('INSERT INTO audio_remix_projects (id,user_id,name,config_json) VALUES (?,?,?,?)',[id,req.user.id,s.name,JSON.stringify({...s,workspace:scope,tracks:{}})]);return res.status(201).json(output(await owned(id,req.user.id)));}),
    update:wrap(async(req,res)=>{const row=await owned(req.params.id,req.user.id),s=settings(req.body);if(req.body.workspace!==undefined&&workspace(req.body.workspace)!==(config(row).workspace||'covers'))throw fail(409,'This project belongs to another workspace.');await validateReference(s,req.user.id);await db.query("UPDATE audio_remix_projects SET name = ?, config_json = JSON_MERGE_PATCH(config_json, JSON_EXTRACT(?, '$')) WHERE id = ? AND user_id = ?",[s.name,JSON.stringify(s),row.id,req.user.id]);return res.json(output(await owned(row.id,req.user.id)));}),
    upload:wrap(async(req,res)=>{
      const row=await owned(req.params.id,req.user.id),slot=req.params.slot;
      const [[active]]=await db.query("SELECT (SELECT COUNT(*) FROM audio_remix_arrangements WHERE project_id = ? AND state IN ('pending','queued')) + (SELECT COUNT(*) FROM audio_remix_separations WHERE project_id = ? AND state IN ('pending','queued')) + (SELECT COUNT(*) FROM audio_remix_karaokes WHERE project_id = ? AND state IN ('pending','running','cancelling')) + COUNT(*) AS count FROM audio_remix_transcriptions WHERE project_id = ? AND state IN ('pending','queued')",[row.id,row.id,row.id,row.id]);
      if(Number(active.count))throw fail(409,'Wait for audio processing to finish before replacing a track.');
      if(!['source','vocals','melody','backing'].includes(slot))throw fail(422,'Choose source, vocals, melody or backing.');
      if(req.body.consent!=='true'||!req.file)throw fail(422,'Choose your own audio or confirm permission to adapt it.');
      const bytes=req.file.buffer,h=bytes.subarray(0,12);
      if(!(h.toString('ascii',0,3)==='ID3'||(h[0]===255&&(h[1]&224)===224)||['OggS','fLaC'].includes(h.toString('ascii',0,4))||(h.toString('ascii',0,4)==='RIFF'&&h.toString('ascii',8,12)==='WAVE')||h.toString('ascii',4,8)==='ftyp'))throw fail(422,'Use WAV, MP3, M4A, OGG or FLAC audio.');
      const directory=path.join(root,row.id);await fs.mkdir(directory,{recursive:true});const name=crypto.randomUUID()+'.audio',file=path.join(directory,name);
      try{
        await fs.writeFile(file,bytes,{flag:'wx'});
        let meta;try{const r=await run(process.env.FFPROBE_BIN||'ffprobe',['-v','error','-protocol_whitelist','file,pipe','-show_entries','format=duration:stream=codec_type:stream_disposition=attached_pic','-of','json',file],{windowsHide:true,timeout:15000,maxBuffer:1024*1024});meta=JSON.parse(r.stdout);}catch(_){throw fail(422,'Could not read this audio file.');}
        const seconds=Number(meta.format?.duration);if(!Number.isFinite(seconds)||seconds<1||seconds>600||!meta.streams?.some(s=>s.codec_type==='audio')||meta.streams.some(s=>s.codec_type==='video'&&!s.disposition?.attached_pic))throw fail(422,'Upload audio only, between 1 second and 10 minutes.');
        // Re-read after decoding so concurrent brief edits are retained.
        const latest=config(await owned(row.id,req.user.id)),old=latest.tracks?.[slot];
        const extension=h.toString('ascii',0,4)==='RIFF'?'wav':h.toString('ascii',0,4)==='OggS'?'ogg':h.toString('ascii',0,4)==='fLaC'?'flac':h.toString('ascii',4,8)==='ftyp'?'m4a':'mp3';
        const track={...(slot!=='source'&&latest.tracks?.source?{source_file:latest.tracks.source.file}:{}),file:name,name:req.file.originalname.slice(0,160),seconds,extension,url:`/api/audio/remixes/${row.id}/tracks/${slot}?v=${name}`};
        await db.query("UPDATE audio_remix_projects SET config_json = JSON_SET(config_json, ?, JSON_EXTRACT(?, '$')) WHERE id = ? AND user_id = ?",[`$.tracks.${slot}`,JSON.stringify(track),row.id,req.user.id]);
        if(old?.file&&/^[a-f0-9-]{36}\.audio$/.test(old.file))await fs.unlink(path.join(directory,old.file)).catch(()=>{});
        return res.status(201).json(output(await owned(row.id,req.user.id)));
      }catch(error){await fs.unlink(file).catch(()=>{});throw error;}
    }),
    file:wrap(async(req,res)=>{const row=await owned(req.params.id,req.user.id),track=config(row).tracks?.[req.params.slot];if(!track||!/^[a-f0-9-]{36}\.audio$/.test(track.file))throw fail(404,'Track not found');res.set('Cache-Control','private, no-store');res.set('X-Content-Type-Options','nosniff');res.type({wav:'audio/wav',mp3:'audio/mpeg',m4a:'audio/mp4',ogg:'audio/ogg',flac:'audio/flac'}[track.extension]||'application/octet-stream');return res.sendFile(path.join(root,row.id,track.file));}),
    remove:wrap(async(req,res)=>{const row=await owned(req.params.id,req.user.id);const[[active]]=await db.query("SELECT (SELECT COUNT(*) FROM audio_remix_arrangements WHERE project_id = ? AND state IN ('pending','queued')) + (SELECT COUNT(*) FROM audio_remix_separations WHERE project_id = ? AND state IN ('pending','queued')) + (SELECT COUNT(*) FROM audio_remix_karaokes WHERE project_id = ? AND state IN ('pending','running','cancelling')) + COUNT(*) AS count FROM audio_remix_transcriptions WHERE project_id = ? AND state IN ('pending','queued')",[row.id,row.id,row.id,row.id]);if(Number(active.count))throw fail(409,'Wait for audio processing to finish before deleting this project.');await db.query('DELETE FROM audio_remix_projects WHERE id = ? AND user_id = ?',[row.id,req.user.id]);await fs.rm(path.join(root,row.id),{recursive:true,force:true});return res.json({message:'Project removed. Your source outside this project is unchanged.'});})
  };
  return controller;
}
module.exports={createRemixController};
