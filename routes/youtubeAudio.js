const express=require('express');
const fs=require('fs/promises');
const path=require('path');
const {createYoutubeAudio}=require('../services/youtubeAudio');
const {fail}=require('../utils/youtubeAudio');
function createYoutubeAudioRouter(deps={}) {
  const router=express.Router(),service=deps.service||createYoutubeAudio(),imports=new Set();
  const playlists=deps.playlists||require('../services/youtubeAudioPlaylists').createYoutubeAudioPlaylists(service);
  router.use(deps.auth||require('../middlewares/authMiddleware').verifyToken);
  router.use((req,res,next)=>{
    res.set('Cache-Control','private, no-store');res.set('X-Content-Type-Options','nosniff');
    if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.headers.origin){
      let allowed=false;try{allowed=new URL(req.headers.origin).host===req.get('host')||req.headers.origin===process.env.PUBLIC_APP_URL;}catch(_){}
      if(!allowed)return res.status(403).json({message:'Start audio changes from this site.'});
    }
    next();
  });
  const wrap=fn=>async(req,res,next)=>{try{await fn(req,res);}catch(e){next(e);}};
  router.get('/playlists',wrap(async(req,res)=>res.json(await playlists.list(req.user.id))));
  router.get('/playlists/tracks',wrap(async(req,res)=>res.json(await playlists.library(req.user.id))));
  router.post('/playlists',wrap(async(req,res)=>res.status(201).json(await playlists.save(req.user.id,req.body))));
  router.get('/playlists/:playlist',wrap(async(req,res)=>res.json(await playlists.detail(req.params.playlist,req.user.id))));
  router.put('/playlists/:playlist',wrap(async(req,res)=>res.json(await playlists.save(req.user.id,req.body,req.params.playlist))));
  router.delete('/playlists/:playlist',wrap(async(req,res)=>{await playlists.remove(req.params.playlist,req.user.id,req.body.revision);res.json({deleted:true});}));
  router.get('/',wrap(async(req,res)=>res.json(await service.list(req.user.id,req.query.before))));
  router.get('/status',wrap(async(req,res)=>{
    const stat=await fs.stat(path.join(service.root,'.worker-heartbeat')).catch(()=>null);
    res.json({worker_available:!!stat&&Date.now()-stat.mtimeMs<30000,retention_days:null,max_items:null,max_seconds:null,max_file_bytes:null,storage_quota_bytes:null});
  }));
  router.post('/',wrap(async(req,res)=>res.status(202).json(await service.enqueue(req.user.id,req.body))));
  router.get('/:id',wrap(async(req,res)=>res.json(service.view(await service.job(req.params.id,req.user.id)))));
  router.post('/:id/cancel',wrap(async(req,res)=>res.json(await service.cancel(req.params.id,req.user.id))));
  router.post('/:id/retry',wrap(async(req,res)=>res.status(202).json(await service.retry(req.params.id,req.user.id,req.body))));
  router.delete('/:id',wrap(async(req,res)=>{await service.remove(req.params.id,req.user.id);res.json({deleted:true});}));
  router.get('/:id/files/:index',wrap(async(req,res)=>{
    const file=await service.file(req.params.id,req.user.id,req.params.index);
    const extension=path.extname(file.path).slice(1);
    res.type({mp3:'audio/mpeg',wav:'audio/wav',flac:'audio/flac',m4a:'audio/mp4',opus:'audio/ogg'}[extension]);
    if(req.query.download==='1')res.attachment((file.item.title||'audio').replace(/[^\p{L}\p{N} ._-]/gu,'').slice(0,120)+'.'+extension);
    res.sendFile(file.path);
  }));
  router.post('/:id/import',wrap(async(req,res)=>{
    if(req.body.consent!==true)throw fail('Confirm permission to use this audio in Music Video Studio.');
    if(!deps.studio)throw fail('Music Video Studio is unavailable.',503);
    if(imports.has(req.user.id))throw fail('Wait for your current audio import to finish.',429);
    imports.add(req.user.id);
    try {
      await deps.studio.project(req.body.project_id,req.user.id);
      const file=await service.file(req.params.id,req.user.id,req.body.index);
      if((await fs.stat(file.path)).size>100*1024*1024)throw fail('Studio imports support up to 100 MB. Download a compressed version.',413);
      const asset=await deps.studio.upload(req.body.project_id,req.user.id,{originalname:'YouTube audio'+path.extname(file.path),buffer:await fs.readFile(file.path)},'true');
      res.status(201).json({asset,url:`/music-video.html#${req.body.project_id}`});
    }finally{imports.delete(req.user.id);}
  }));
  router.use((e,req,res,next)=>{if(res.headersSent)return next(e);if(!e.status)console.error('YouTube audio request failed:',e.code||e.name);res.status(e.status||503).json({message:e.status?e.message:'Audio downloads are temporarily unavailable.'});});
  return router;
}
module.exports={createYoutubeAudioRouter};
