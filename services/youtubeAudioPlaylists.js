const crypto=require('crypto');
const {fail,uuid,formats}=require('../utils/youtubeAudio');
const parse=v=>typeof v==='string'?JSON.parse(v):v;
const refKey=r=>`${r.job_id}:${r.index}`;
function validatePlaylist(body) {
  const name=typeof body.name==='string'?body.name.trim():'';
  if(!name||name.length>120||/[\x00-\x1f]/.test(name))throw fail('Give the playlist a name of up to 120 characters.');
  if(!Array.isArray(body.tracks))throw fail('Supply the ordered playlist tracks.');
  const tracks=body.tracks.map(r=>{if(!r||!uuid(r.job_id)||!Number.isSafeInteger(r.index)||r.index<0)throw fail('Choose valid downloaded tracks.');return {job_id:r.job_id.toLowerCase(),index:r.index};});
  if(new Set(tracks.map(refKey)).size!==tracks.length)throw fail('A track can appear only once in a playlist.');
  return {name,tracks};
}
function createYoutubeAudioPlaylists(audio) {
  const db=audio.db;
  const view=r=>({id:r.id,name:r.name,revision:r.revision,track_count:parse(r.tracks_json).length,updated_at:r.updated_at});
  async function owned(id,user,conn=db) {
    if(!uuid(id))throw fail('Playlist not found.',404);
    const [[p]]=await conn.query('SELECT * FROM youtube_audio_playlists WHERE id = ? AND user_id = ?',[id,user]);
    if(!p)throw fail('Playlist not found.',404);return p;
  }
  async function sourceJobs(refs,user,conn=db) {
    const ids=[...new Set(refs.map(r=>r.job_id))],jobs=[];
    for(let i=0;i<ids.length;i+=200){const chunk=ids.slice(i,i+200);const [rows]=await conn.query(`SELECT * FROM youtube_audio_jobs WHERE user_id = ? AND kind = 'download' AND state = 'done' AND id IN (${chunk.map(()=>'?').join(',')})`,[user,...chunk]);jobs.push(...rows);}
    return jobs;
  }
  function resolve(refs,jobs) {
    const byId=new Map(jobs.map(j=>[j.id,j]));
    return refs.filter(r=>{const j=byId.get(r.job_id),item=j&&parse(j.result_json)?.items?.[r.index];return item&&formats.some(ext=>item.file===`${r.index}.${ext}`);});
  }
  async function detail(id,user,conn=db) {
    const p=await owned(id,user,conn),refs=parse(p.tracks_json),jobs=await sourceJobs(refs,user,conn),tracks=resolve(refs,jobs);
    return {...view(p),tracks,track_count:tracks.length,unavailable_count:refs.length-tracks.length,jobs:jobs.map(audio.view)};
  }
  async function list(user) {
    const [rows]=await db.query('SELECT * FROM youtube_audio_playlists WHERE user_id = ? ORDER BY updated_at DESC,id DESC',[user]);
    const jobs=await sourceJobs(rows.flatMap(p=>parse(p.tracks_json)),user);
    return rows.map(p=>({...view(p),track_count:resolve(parse(p.tracks_json),jobs).length}));
  }
  async function library(user) {
    const [rows]=await db.query("SELECT * FROM youtube_audio_jobs WHERE user_id = ? AND kind = 'download' AND state = 'done' ORDER BY created_at DESC,id DESC",[user]);
    return {jobs:rows.map(audio.view)};
  }
  async function save(user,body,id=null) {
    const input=validatePlaylist(body);if(!id&&!uuid(body.request_key))throw fail('A unique playlist request ID is required.');
    if(id&&(!Number.isSafeInteger(body.revision)||body.revision<1))throw fail('A playlist revision is required.');
    const conn=await db.getConnection();
    try {
      await conn.beginTransaction();await conn.query('SELECT id FROM users WHERE id = ? FOR UPDATE',[user]);
      if(!id){const [[prior]]=await conn.query('SELECT * FROM youtube_audio_playlists WHERE user_id = ? AND request_key = ?',[user,body.request_key]);if(prior){if(prior.name!==input.name||JSON.stringify(parse(prior.tracks_json))!==JSON.stringify(input.tracks))throw fail('This request ID belongs to another playlist.',409);await conn.commit();return detail(prior.id,user);}}
      else {const current=await owned(id,user,conn);if(current.revision!==body.revision)throw fail('This playlist changed in another tab. Reload it before saving your edits.',409);}
      const jobs=await sourceJobs(input.tracks,user,conn);if(resolve(input.tracks,jobs).length!==input.tracks.length)throw fail('A selected track is no longer available. Remove it from the playlist and try again.');
      if(id)await conn.query('UPDATE youtube_audio_playlists SET name = ?, tracks_json = ?, revision = revision + 1 WHERE id = ? AND user_id = ?',[input.name,JSON.stringify(input.tracks),id,user]);
      else {id=crypto.randomUUID();await conn.query('INSERT INTO youtube_audio_playlists (id,user_id,request_key,name,tracks_json) VALUES (?,?,?,?,?)',[id,user,body.request_key,input.name,JSON.stringify(input.tracks)]);}
      await conn.commit();return detail(id,user);
    }catch(e){await conn.rollback();throw e;}finally{conn.release();}
  }
  async function remove(id,user,revision) {
    if(!Number.isSafeInteger(revision)||revision<1)throw fail('A playlist revision is required.');
    const conn=await db.getConnection();
    try{await conn.beginTransaction();await conn.query('SELECT id FROM users WHERE id = ? FOR UPDATE',[user]);const current=await owned(id,user,conn);if(current.revision!==revision)throw fail('This playlist changed. Reload it before deleting.',409);await conn.query('DELETE FROM youtube_audio_playlists WHERE id = ? AND user_id = ?',[id,user]);await conn.commit();}
    catch(e){await conn.rollback();throw e;}finally{conn.release();}
  }
  return {list,detail,library,save,remove};
}
module.exports={createYoutubeAudioPlaylists,validatePlaylist};
