const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),sharp=require('sharp');
exports.createLibraryPreviewController=({db=require('../db'),uploads=path.resolve(process.env.UPLOAD_DIR||'./uploads')}={})=>{
  const cache=new Map();let cacheBytes=0;
  return async(req,res)=>{
    const id=Number(req.params.id),version=req.query.version||'current';
    if(!Number.isSafeInteger(id)||id<1||(!['current','original'].includes(version)&&(!Number.isSafeInteger(Number(version))||Number(version)<1)))return res.status(400).json({message:'Invalid photo or version'});
    try{
      const [[photo]]=await db.query('SELECT original_path, current_path FROM images WHERE id = ? AND user_id = ?',[id,req.user.id]);
      if(!photo)return res.status(404).json({message:'Photo not found'});
      let source=version==='original'?photo.original_path:photo.current_path;
      if(!['current','original'].includes(version)){
        const [[saved]]=await db.query('SELECT file_path FROM image_versions WHERE image_id = ? AND version_num = ?',[id,Number(version)]);
        source=saved?.file_path||(Number(version)===1?photo.original_path:null);
      }
      if(!/^\/uploads\/[^/\\]+$/.test(source||''))return res.status(404).json({message:'Photo not found'});
      const root=await fs.realpath(uploads),file=await fs.realpath(path.join(root,path.basename(source)));
      if(path.dirname(file)!==root)return res.status(404).json({message:'Photo not found'});
      const stat=await fs.stat(file),key=`${file}:${stat.mtimeMs}:${stat.size}:contain960`,etag=`"${crypto.createHash('sha256').update(key).digest('hex')}"`;
      res.set('Cache-Control','private, max-age=300');res.set('ETag',etag);
      if(req.headers['if-none-match']===etag)return res.status(304).end();
      let buffer=cache.get(key);
      if(!buffer){
        buffer=await sharp(file,{limitInputPixels:100000000}).rotate().resize(960,960,{fit:'inside',withoutEnlargement:true}).webp({quality:82}).toBuffer();
        while(cache.size&&cacheBytes+buffer.length>32*1024*1024){const oldest=cache.keys().next().value;cacheBytes-=cache.get(oldest).length;cache.delete(oldest);}
        if(buffer.length<=32*1024*1024&&!cache.has(key)){cache.set(key,buffer);cacheBytes+=buffer.length;}
      }
      return res.type('image/webp').send(buffer);
    }catch(error){return res.status(error.code==='ENOENT'?404:500).json({message:'Unable to load photo preview'});}
  };
};
