const express=require('express');
const crypto=require('crypto');
const fs=require('fs/promises');
const path=require('path');
const {createYoutubeAudio}=require('../services/youtubeAudio');
const {uuid,formats,fail}=require('../utils/youtubeAudio');
const parse=v=>typeof v==='string'?JSON.parse(v):v;
function createYoutubeAudioRemoteRouter(deps={}) {
  const router=express.Router(),service=deps.service||createYoutubeAudio(),db=service.db;
  router.use((req,res,next)=>{
    const secret=deps.token||process.env.YOUTUBE_AUDIO_WORKER_TOKEN,provided=(req.get('authorization')||'').replace(/^Bearer /,'');
    if(!secret||secret.length<32||Buffer.byteLength(secret)!==Buffer.byteLength(provided)||!crypto.timingSafeEqual(Buffer.from(secret),Buffer.from(provided)))return res.sendStatus(401);
    res.set('Cache-Control','no-store');next();
  });
  const wrap=fn=>async(req,res,next)=>{try{await fn(req,res);}catch(e){next(e);}};
  const staging=(id,token)=>path.join(service.root,'.remote',id,token);
  async function leased(connection,id,token,lock=false) {
    if(!uuid(id)||!uuid(token))throw fail('Invalid worker lease.',409);
    const [[row]]=await connection.query(`SELECT j.* FROM youtube_audio_jobs j JOIN youtube_audio_worker_leases l ON l.job_id = j.id WHERE j.id = ? AND l.token = ? AND l.expires_at > NOW()${lock?' FOR UPDATE':''}`,[id,token]);
    if(!row||!['running','cancelling'].includes(row.state))throw fail('Worker lease is no longer active.',409);
    return row;
  }
  router.post('/claim',wrap(async(req,res)=>{
    const conn=await db.getConnection();let result=null;
    try {
      await conn.beginTransaction();
      await conn.query("UPDATE youtube_audio_jobs j JOIN youtube_audio_worker_leases l ON l.job_id = j.id SET j.state = IF(j.state = 'cancelling','cancelled','failed'), j.error = 'Polaris worker disconnected. Retry this task.', j.reserved_bytes = 0 WHERE j.state IN ('running','cancelling') AND l.expires_at <= NOW()");
      const [[row]]=await conn.query("SELECT * FROM youtube_audio_jobs WHERE state = 'queued' ORDER BY created_at,id LIMIT 1 FOR UPDATE");
      if(row){const token=crypto.randomUUID();await conn.query("UPDATE youtube_audio_jobs SET state = 'running' WHERE id = ? AND state = 'queued'",[row.id]);await conn.query('REPLACE INTO youtube_audio_worker_leases (job_id,token,expires_at) VALUES (?,?,DATE_ADD(NOW(),INTERVAL 120 SECOND))',[row.id,token]);result={id:row.id,token,config:parse(row.config_json)};}
      await conn.commit();
    }catch(e){await conn.rollback();throw e;}finally{conn.release();}
    await fs.mkdir(service.root,{recursive:true});await fs.writeFile(path.join(service.root,'.worker-heartbeat'),String(Date.now()));
    // Remove abandoned uploads without touching published audio or current attempts.
    const remote=path.join(service.root,'.remote');
    for(const entry of await fs.readdir(remote,{withFileTypes:true}).catch(()=>[])){
      if(!entry.isDirectory()||!uuid(entry.name))continue;
      const [active]=await db.query('SELECT job_id FROM youtube_audio_worker_leases WHERE job_id = ? AND expires_at > NOW()',[entry.name]);
      if(!active.length)await fs.rm(path.join(remote,entry.name),{recursive:true,force:true});
    }
    res.json({job:result});
  }));
  router.post('/:id/heartbeat',wrap(async(req,res)=>{
    const row=await leased(db,req.params.id,req.body.token);
    await db.query('UPDATE youtube_audio_worker_leases SET expires_at = DATE_ADD(NOW(),INTERVAL 120 SECOND) WHERE job_id = ? AND token = ?',[row.id,req.body.token]);
    const p=req.body.progress||{},progress={stage:String(p.stage||'processing').slice(0,30),percent:Number.isFinite(p.percent)?Math.max(0,Math.min(100,p.percent)):null};
    for(const k of ['index','total','bytes'])if(Number.isSafeInteger(p[k])&&p[k]>=0)progress[k]=p[k];
    await db.query("UPDATE youtube_audio_jobs SET progress_json = ? WHERE id = ? AND state = 'running'",[JSON.stringify(progress),row.id]);
    await fs.writeFile(path.join(service.root,'.worker-heartbeat'),String(Date.now()));res.json({state:row.state});
  }));
  router.put('/:id/files/:index',express.raw({type:'application/octet-stream',limit:'5mb'}),wrap(async(req,res)=>{
    const token=req.get('x-worker-lease'),row=await leased(db,req.params.id,token),c=parse(row.config_json);
    if(row.state!=='running')throw fail('Task cancelled.',409);
    const index=req.params.index,offset=Number(req.query.offset);
    if(!/^\d+$/.test(index)||!Number.isSafeInteger(Number(index))||!Number.isSafeInteger(offset)||offset<0||!Buffer.isBuffer(req.body)||!req.body.length||c.kind!=='download'||!formats.includes(c.format))throw fail('Invalid audio chunk.');
    const dir=staging(row.id,token);await fs.mkdir(dir,{recursive:true,mode:0o700});
    const file=path.join(dir,`${Number(index)}.${c.format}`),handle=await fs.open(file,'a+');
    try {const size=(await handle.stat()).size;if(size!==offset){if(size===offset+req.body.length)return res.json({bytes:size});throw fail('Audio chunk offset mismatch.',409);}await handle.writeFile(req.body);res.json({bytes:offset+req.body.length});}finally{await handle.close();}
  }));
  router.post('/:id/complete',wrap(async(req,res)=>{
    const conn=await db.getConnection();let published=false;
    try {
      await conn.beginTransaction();const row=await leased(conn,req.params.id,req.body.token,true),c=parse(row.config_json),items=req.body.items;
      if(row.state!=='running')throw fail('Task cancelled.',409);
      if(!Array.isArray(items)||!items.length)throw fail('Invalid audio result.');
      let bytes=0;
      if(c.kind==='download'){
        for(let i=0;i<items.length;i++){if(items[i].file!==`${i}.${c.format}`||!Number.isSafeInteger(items[i].bytes)||items[i].bytes<=0)throw fail('Invalid audio output.');const stat=await fs.lstat(path.join(staging(row.id,req.body.token),items[i].file));if(!stat.isFile()||stat.isSymbolicLink()||stat.size!==items[i].bytes)throw fail('Incomplete audio output.');bytes+=stat.size;}
        await fs.rm(service.directory(row.id),{recursive:true,force:true});await fs.rename(staging(row.id,req.body.token),service.directory(row.id));published=true;
      }
      await conn.query("UPDATE youtube_audio_jobs SET state = 'done', result_json = ?, stored_bytes = ?, reserved_bytes = 0, error = NULL, progress_json = ? WHERE id = ?",[JSON.stringify({items}),bytes,JSON.stringify({stage:'done',percent:100}),row.id]);
      await conn.query('DELETE FROM youtube_audio_worker_leases WHERE job_id = ? AND token = ?',[row.id,req.body.token]);await conn.commit();res.json({done:true});
    }catch(e){await conn.rollback();if(published)await fs.rm(service.directory(req.params.id),{recursive:true,force:true});throw e;}finally{conn.release();}
  }));
  router.post('/:id/fail',wrap(async(req,res)=>{
    const conn=await db.getConnection();
    try {await conn.beginTransaction();const row=await leased(conn,req.params.id,req.body.token,true);
      await conn.query("UPDATE youtube_audio_jobs SET state = IF(state = 'cancelling','cancelled','failed'), error = ?, stored_bytes = 0, reserved_bytes = 0 WHERE id = ?",[String(req.body.error||'Polaris audio processing failed.').slice(0,500),row.id]);
      await conn.query('DELETE FROM youtube_audio_worker_leases WHERE job_id = ? AND token = ?',[row.id,req.body.token]);await conn.commit();
      await fs.rm(staging(row.id,req.body.token),{recursive:true,force:true});res.json({stopped:true});
    }catch(e){await conn.rollback();throw e;}finally{conn.release();}
  }));
  router.use((e,req,res,next)=>{if(res.headersSent)return next(e);res.status(e.status||503).json({message:e.status?e.message:'Worker coordination temporarily unavailable.'});});
  return router;
}
module.exports={createYoutubeAudioRemoteRouter};
