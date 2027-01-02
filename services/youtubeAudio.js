const fs=require('fs/promises');
const path=require('path');
const crypto=require('crypto');
const {fail,config,uuid,formats,bitrates}=require('../utils/youtubeAudio');
const parse=v=>typeof v==='string'?JSON.parse(v):v;
function createYoutubeAudio(deps={}) {
  const db=deps.db||require('../db'),root=path.resolve(deps.root||process.env.YOUTUBE_AUDIO_STORAGE||'data/youtube-audio');
  const view=r=>({id:r.id,kind:r.kind,state:r.state,config:parse(r.config_json),result:parse(r.result_json),progress:parse(r.progress_json),error:r.error,created_at:r.created_at,stored_bytes:Number(r.stored_bytes)});
  async function job(id,user,connection=db) {
    if(!uuid(id))throw fail('Job not found.',404);
    const [[r]]=await connection.query('SELECT * FROM youtube_audio_jobs WHERE id = ? AND user_id = ?',[id,user]);
    if(!r)throw fail('Job not found.',404);return r;
  }
  async function enqueue(user,body) {
    const c=config(body);if(!uuid(body.request_key))throw fail('A unique request ID is required.');
    const conn=await db.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query('SELECT id FROM users WHERE id = ? FOR UPDATE',[user]);
      const [[prior]]=await conn.query('SELECT * FROM youtube_audio_jobs WHERE user_id = ? AND request_key = ?',[user,body.request_key]);
      if(prior){const old=parse(prior.config_json);if(['url','kind','format','bitrate'].some(k=>old[k]!==c[k]))throw fail('This request ID belongs to different audio settings.',409);await conn.commit();return view(prior);}
      const [[usage]]=await conn.query(`SELECT SUM(state IN ('queued','running','cancelling')) AS active,
        SUM(created_at > DATE_SUB(NOW(), INTERVAL 1 HOUR)) AS hourly FROM youtube_audio_jobs WHERE user_id = ?`,[user]);
      if(Number(usage.active)>=3||Number(usage.hourly)>=30)throw fail('Limit reached: 3 active jobs and 30 requests per hour.',429);
      const id=crypto.randomUUID();
      await conn.query('INSERT INTO youtube_audio_jobs (id,user_id,request_key,kind,config_json,reserved_bytes,consent_at) VALUES (?,?,?,?,?,?,NOW())',[id,user,body.request_key,c.kind,JSON.stringify(c),0]);
      await conn.commit();return view(await job(id,user));
    }catch(e){await conn.rollback();throw e;}finally{conn.release();}
  }
  async function list(user,before) {
    // UUID cursor is resolved to an owner-scoped timestamp to avoid exposing other accounts.
    let cursor;if(before)cursor=await job(before,user);
    const [rows]=await db.query(`SELECT * FROM youtube_audio_jobs WHERE user_id = ? AND state <> 'deleted' ${cursor?'AND (created_at < ? OR (created_at = ? AND id < ?))':''} ORDER BY created_at DESC,id DESC LIMIT 50`,cursor?[user,cursor.created_at,cursor.created_at,cursor.id]:[user]);
    const [[usage]]=await db.query('SELECT COALESCE(SUM(stored_bytes),0) AS bytes FROM youtube_audio_jobs WHERE user_id = ?',[user]);
    return {jobs:rows.map(view),next:rows.length===50?rows.at(-1).id:null,usage:{bytes:Number(usage.bytes),quota:null,retention_days:null},formats,bitrates};
  }
  async function cancel(id,user) {
    await job(id,user);
    await db.query("UPDATE youtube_audio_jobs SET reserved_bytes = IF(state = 'queued',0,reserved_bytes), state = IF(state = 'queued','cancelled','cancelling') WHERE id = ? AND user_id = ? AND state IN ('queued','running')",[id,user]);
    return view(await job(id,user));
  }
  async function retry(id,user,body) {
    if(body.consent!==true)throw fail('Confirm that you have permission to download this content.');
    const conn=await db.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query('SELECT id FROM users WHERE id = ? FOR UPDATE',[user]);
      const j=await job(id,user,conn);
      if(!['failed','cancelled'].includes(j.state))throw fail('Only failed or cancelled jobs can be retried.',409);
      const c=config({...parse(j.config_json),consent:body.consent});
      const [[usage]]=await conn.query("SELECT SUM(state IN ('queued','running','cancelling')) AS active FROM youtube_audio_jobs WHERE user_id = ?",[user]);
      if(Number(usage.active)>=3)throw fail('Limit reached: 3 active jobs.',429);
      await conn.query("UPDATE youtube_audio_jobs SET state = 'queued', config_json = ?, result_json = NULL, progress_json = NULL, error = NULL, reserved_bytes = 0, stored_bytes = 0, consent_at = NOW() WHERE id = ? AND user_id = ? AND state IN ('failed','cancelled')",[JSON.stringify(c),id,user]);
      await conn.commit();return view(await job(id,user));
    }catch(e){await conn.rollback();throw e;}finally{conn.release();}
  }
  function directory(id){if(!uuid(id))throw fail('Job not found.',404);return path.join(root,id);}
  async function file(id,user,index) {
    const j=await job(id,user),items=parse(j.result_json)?.items,n=Number(index);
    if(j.state!=='done'||!/^\d+$/.test(String(index))||!Number.isSafeInteger(n)||n<0||!items?.[n])throw fail('Audio not found.',404);
    const item=items[n];if(!formats.some(ext=>item.file===`${n}.${ext}`))throw fail('Audio not found.',404);
    const target=path.join(directory(id),item.file),real=await fs.realpath(target).catch(()=>{throw fail('Audio removed or unavailable.',404);});
    if(path.dirname(real)!==directory(id))throw fail('Audio not found.',404);
    return {path:real,item};
  }
  async function remove(id,user) {
    const conn=await db.getConnection();
    try{await conn.beginTransaction();await conn.query('SELECT id FROM users WHERE id = ? FOR UPDATE',[user]);const j=await job(id,user,conn);
      if(['queued','running','cancelling'].includes(j.state))throw fail('Cancel this job and wait for it to stop first.',409);
      await fs.rm(directory(id),{recursive:true,force:true});
      await conn.query("UPDATE youtube_audio_jobs SET state = 'deleted', stored_bytes = 0, result_json = NULL WHERE id = ? AND user_id = ?",[id,user]);await conn.commit();
    }catch(e){await conn.rollback();throw e;}finally{conn.release();}
  }
  return {db,root,view,job,enqueue,list,cancel,retry,file,remove,directory};
}
module.exports={createYoutubeAudio};
