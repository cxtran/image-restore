const express=require('express');
const multer=require('multer');
const fs=require('fs/promises');
const {createMusicVideoStudio}=require('../services/musicVideoStudio');
const {planStoryboard,parseLyrics,fail}=require('../utils/musicVideoProject');
function createMusicVideoRouter(deps={}) {
  const router=express.Router(),studio=deps.studio||createMusicVideoStudio(deps);
  router.use(deps.auth||require('../middlewares/authMiddleware').verifyToken);
  const uploads=new Set();
  router.use((req,res,next)=>{
    if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.headers.origin) {
      let allowed=false;try{allowed=new URL(req.headers.origin).host===req.get('host')||req.headers.origin===process.env.PUBLIC_APP_URL;}catch(_){}
      if(!allowed)return res.status(403).json({message:'Start studio changes from this site.'});
    }
    next();
  });
  router.use((req,res,next)=>{res.set('Cache-Control','private, no-store');res.set('X-Content-Type-Options','nosniff');next();});
  const wrap=fn=>async(req,res,next)=>{try{await fn(req,res,next);}catch(e){next(e);}};
  const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:100*1024*1024,files:1,fields:3,fieldSize:2000}}).single('asset');
  router.get('/capabilities',wrap(async(req,res)=>res.json(await studio.status())));
  router.get('/',wrap(async(req,res)=>{const [rows]=await studio.db.query('SELECT id,name,revision,archived,updated_at FROM music_video_projects WHERE user_id = ? ORDER BY updated_at DESC LIMIT 50',[req.user.id]);res.json(rows);}));
  router.post('/',wrap(async(req,res)=>res.status(201).json(await studio.create(req.user.id,req.body.name||'Untitled music video'))));
  router.get('/:id',wrap(async(req,res)=>res.json(await studio.detail(req.params.id,req.user.id))));
  router.put('/:id',wrap(async(req,res)=>res.json(await studio.save(req.params.id,req.user.id,req.body.config,req.body.revision,req.body.archived))));
  router.post('/:id/duplicate',wrap(async(req,res)=>res.status(201).json(await studio.duplicate(req.params.id,req.user.id))));
  router.delete('/:id',wrap(async(req,res)=>{if(req.body.confirm!==true)throw fail('Confirm permanent project deletion.');await studio.remove(req.params.id,req.user.id);res.json({deleted:true});}));
  // Check ownership before accepting a potentially large upload into memory.
  router.post('/:id/assets',wrap(async(req,res,next)=>{
    await studio.project(req.params.id,req.user.id);
    if(uploads.has(req.user.id))return res.status(429).json({message:'Wait for your current media upload to finish.'});
    uploads.add(req.user.id);
    upload(req,res,async e=>{if(e){uploads.delete(req.user.id);return next(e);}try{res.status(201).json(await studio.upload(req.params.id,req.user.id,req.file,req.body.consent));}catch(e){next(e);}finally{uploads.delete(req.user.id);}});
  }));
  router.get('/:id/assets/:asset',wrap(async(req,res)=>{
    await studio.project(req.params.id,req.user.id);const a=await studio.asset(req.params.asset,req.params.id,req.user.id);
    const file=studio.assetPath(a),real=await fs.realpath(file),path=require('path');
    if(path.dirname(real)!==path.dirname(file))throw Object.assign(new Error('Media not found.'),{status:404});
    res.type(a.extension==='aac'?'audio/aac':a.extension);
    if(req.query.download==='1')res.attachment(a.id+'.'+a.extension);res.sendFile(real);
  }));
  router.post('/:id/storyboard',wrap(async(req,res)=>{
    const p=await studio.project(req.params.id,req.user.id);if(!p.config.soundtrack)throw fail('Upload and select the soundtrack first.');
    const a=await studio.asset(p.config.soundtrack,p.id,req.user.id);
    res.json({scenes:planStoryboard(p.config,a.metadata.duration,req.body.mode),method:'Timing-based proposal. Review scene prompts and emotional direction before generating.'});
  }));
  router.post('/:id/lyrics',wrap(async(req,res)=>{
    const p=await studio.project(req.params.id,req.user.id),a=await studio.asset(p.config.soundtrack,p.id,req.user.id);
    if(typeof req.body.text!=='string')throw fail('Supply synchronized lyrics.');
    res.json({lyrics:parseLyrics(req.body.text,a.metadata.duration,req.body.format)});
  }));
  router.post('/:id/jobs',wrap(async(req,res)=>res.status(202).json(await studio.enqueue(req.params.id,req.user.id,req.body))));
  router.post('/:id/jobs/:job/cancel',wrap(async(req,res)=>res.json(await studio.cancelJob(req.params.id,req.user.id,req.params.job))));
  router.post('/:id/jobs/:job/retry',wrap(async(req,res)=>{
    const j=await studio.job(req.params.job,req.params.id,req.user.id);if(!['failed','cancelled'].includes(j.state))throw fail('Only failed or cancelled tasks can be retried.');
    res.status(202).json(await studio.enqueue(req.params.id,req.user.id,{...req.body,kind:j.kind,scene_id:j.scene_id,prompt:j.config.prompt,format:j.config.format,settings:j.config,language:j.config.language,model:j.config.model,mode:j.config.mode}));
  }));
  router.get('/:id/package',wrap(async(req,res)=>{
    const detail=await studio.detail(req.params.id,req.user.id);if(detail.assets.length>99)throw fail('Download assets individually; packages support up to 99 assets.');
    const files=[{name:'project.json',bytes:Buffer.from(JSON.stringify({version:1,...detail},null,2))}];let size=files[0].bytes.length;
    for(const v of detail.assets){const a=await studio.asset(v.id,req.params.id,req.user.id),file=studio.assetPath(a);size+=(await fs.stat(file)).size;if(size>128*1024*1024)throw Object.assign(new Error('Project exceeds the 128 MB package limit. Download large assets individually.'),{status:413});files.push({name:a.id+'.'+a.extension,bytes:await fs.readFile(file)});}
    res.attachment('music-video-project.zip').send(require('../utils/zipArchive').zipArchive(files));
  }));
  router.use((e,req,res,next)=>{
    if(res.headersSent)return next(e);
    if(!e.status && !(e instanceof multer.MulterError))console.error('Music video request failed:',e.code||e.name);
    res.status(e instanceof multer.MulterError?413:e.status||503).json({message:e instanceof multer.MulterError?'Upload one file up to 100 MB.':e.status?e.message:'Music Video Studio is temporarily unavailable. Your saved work is retained.'});
  });
  router.studio=studio;return router;
}
module.exports={createMusicVideoRouter};
