const fs=require('fs/promises'),path=require('path'),crypto=require('crypto');
const {promisify}=require('util');
const execute=promisify(require('child_process').execFile);
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
function createVoiceReferences(deps={}) {
  const run=deps.execute||execute;
  const db=deps.db||require('../db'),directory=path.resolve(deps.directory||'./data/voice-references');
  const file=id=>{if(!uuid(id))throw Object.assign(new Error('Voice reference not found'),{status:404});return path.join(directory,`${id}.wav`);};
  async function owned(id,user) {
    if(!uuid(id))throw Object.assign(new Error('Voice reference not found'),{status:404});
    const [[row]]=await db.query('SELECT * FROM audio_voice_references WHERE id = ? AND user_id = ?',[id,user]);
    if(!row)throw Object.assign(new Error('Voice reference not found'),{status:404});
    return {...row,file:file(id)};
  }
  const store={owned,
    async list(user){const [rows]=await db.query('SELECT id, name, seconds, created_at FROM audio_voice_references WHERE user_id = ? ORDER BY created_at DESC LIMIT 20',[user]);return rows.map(row=>({...row,url:`/api/audio/voices/${row.id}/file`}));},
    async upload(user,input,name){
      const head=input.subarray(0,12);
      if (!(head.toString('ascii',0,3)==='ID3'||(head[0]===255&&(head[1]&224)===224)||head.toString('ascii',0,4)==='OggS'||head.toString('ascii',0,4)==='fLaC'||(head.toString('ascii',0,4)==='RIFF'&&head.toString('ascii',8,12)==='WAVE')||head.toString('ascii',4,8)==='ftyp')) throw Object.assign(new Error('Use WAV, MP3, M4A, OGG or FLAC audio.'),{status:422});
      const [[count]]=await db.query('SELECT COUNT(*) AS count FROM audio_voice_references WHERE user_id = ?',[user]);
      if(Number(count.count)>=20)throw Object.assign(new Error('Remove a saved voice before adding another. Maximum 20 samples.'),{status:422});
      const id=crypto.randomUUID();await fs.mkdir(directory,{recursive:true});
      const source=path.join(directory,`${id}.incoming`),target=file(id);
      try{
        await fs.writeFile(source,input,{flag:'wx'});
        let meta;try{const result=await run(process.env.FFPROBE_BIN||'ffprobe',['-v','error','-protocol_whitelist','file,pipe','-show_entries','format=duration:stream=codec_type','-of','json',source],{windowsHide:true,timeout:15000,maxBuffer:1024*1024});meta=JSON.parse(result.stdout);}catch(_){throw Object.assign(new Error('Choose a readable audio recording.'),{status:422});}
        const seconds=Number(meta.format?.duration);
        if(!meta.streams?.some(stream=>stream.codec_type==='audio')||!Number.isFinite(seconds)||seconds<3||seconds>60)throw Object.assign(new Error('Use an audio sample between 3 and 60 seconds.'),{status:422});
        await run(process.env.FFMPEG_BIN||'ffmpeg',['-nostdin','-v','error','-protocol_whitelist','file,pipe','-i',source,'-map','0:a:0','-vn','-t','61','-ar','48000','-ac','2','-c:a','pcm_s16le','-y',target],{windowsHide:true,timeout:45000,maxBuffer:1024*1024});
        await db.query('INSERT INTO audio_voice_references (id,user_id,name,seconds) VALUES (?,?,?,?)',[id,user,name,seconds]);
        return {id,name,seconds,url:`/api/audio/voices/${id}/file`};
      }catch(error){await fs.unlink(target).catch(()=>{});throw error;}finally{await fs.unlink(source).catch(()=>{});}
    },
    async importClip(user,source,name,start,seconds){
      const invalid=message=>Object.assign(new Error(message),{status:422});
      if(typeof name!=='string'||!name.trim()||name.trim().length>80)throw invalid('Give the voice sample a name (up to 80 characters).');
      if(typeof start!=='number'||!Number.isFinite(start)||start<0||typeof seconds!=='number'||!Number.isFinite(seconds)||seconds<3||seconds>60||start+seconds>600)throw invalid('Choose a start time and a clip between 3 and 60 seconds within the song.');
      let meta;try{meta=JSON.parse((await run(process.env.FFPROBE_BIN||'ffprobe',['-v','error','-protocol_whitelist','file,pipe','-show_entries','format=duration:stream=codec_type','-of','json',source],{windowsHide:true,timeout:15000,maxBuffer:1024*1024})).stdout);}catch(_){throw invalid('The separated vocals could not be read. Separate this song again.');}
      const duration=Number(meta.format?.duration);
      if(!meta.streams?.some(stream=>stream.codec_type==='audio')||!Number.isFinite(duration)||start+seconds>duration+.01)throw invalid('The selected clip extends past the separated vocals. Choose an earlier start or shorter clip.');
      await fs.mkdir(directory,{recursive:true});const clip=path.join(directory,`${crypto.randomUUID()}.clip.wav`);
      try{
        await run(process.env.FFMPEG_BIN||'ffmpeg',['-nostdin','-v','error','-protocol_whitelist','file,pipe','-i',source,'-ss',String(start),'-t',String(seconds),'-map','0:a:0','-vn','-ar','48000','-ac','2','-c:a','pcm_s16le','-y',clip],{windowsHide:true,timeout:45000,maxBuffer:1024*1024});
        if((await fs.stat(clip)).size>25*1024*1024)throw invalid('The selected voice sample is too large. Choose a shorter clip.');
        return await store.upload(user,await fs.readFile(clip),name.trim());
      }finally{await fs.unlink(clip).catch(()=>{});}
    },
    async remove(id,user){
      const row=await owned(id,user);
      const [[busy]]=await db.query("SELECT COUNT(*) AS count FROM (SELECT id FROM audio_generations WHERE user_id = ? AND state IN ('pending','queued') AND JSON_UNQUOTE(JSON_EXTRACT(config_json,'$.voice_reference_id')) = ? UNION ALL SELECT id FROM audio_remix_arrangements WHERE user_id = ? AND state IN ('pending','queued') AND JSON_UNQUOTE(JSON_EXTRACT(config_json,'$.voice_reference_id')) = ?) AS active_voice_jobs",[user,id,user,id]);
      if(Number(busy.count))throw Object.assign(new Error('Wait until the song using this reference finishes.'),{status:409});
      await db.query('DELETE FROM audio_voice_references WHERE id = ? AND user_id = ?',[id,user]);
      await fs.unlink(row.file).catch(error=>{if(error.code!=='ENOENT')throw error;});
    },
    async sendToComfy(id,user,jobId,api){
      const row=await owned(id,user),FormData=require('form-data'),form=new FormData(),name=`studio-voice-${jobId}.wav`;
      form.append('image',await fs.readFile(row.file),{filename:name,contentType:'audio/wav'});form.append('type','input');form.append('overwrite','false');
      const result=(await api.post('/upload/image',form,{headers:form.getHeaders(),maxBodyLength:16*1024*1024,timeout:60000})).data;
      if(result.name!==name||(result.subfolder&&result.subfolder!=='')||result.type!=='input')throw new Error('Unexpected voice upload response');
      return name;
    }
  };
  return store;
}
module.exports={createVoiceReferences};
