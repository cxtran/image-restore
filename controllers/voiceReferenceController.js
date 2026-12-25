const multer=require('multer');
function createVoiceReferenceController(deps={}){
  const store=deps.store||require('../services/voiceReferences').createVoiceReferences();
  const wrap=fn=>async(req,res)=>{try{return await fn(req,res);}catch(error){if(!res.headersSent)res.status(error.status||503).json({message:error.status?error.message:'Voice reference service is unavailable.'});}};
  return {
    uploadMiddleware:multer({storage:multer.memoryStorage(),limits:{fileSize:25*1024*1024,files:1}}).single('voice'),
    list:wrap(async(req,res)=>res.json(await store.list(req.user.id))),
    upload:wrap(async(req,res)=>{
      if(!req.file)return res.status(400).json({message:'Choose an audio sample.'});
      if(req.body.consent!=='true')return res.status(422).json({message:'Confirm that this is your voice or you have permission to use it.'});
      const name=typeof req.body.name==='string'?req.body.name.trim():'';
      if(!name||name.length>80)return res.status(422).json({message:'Give the voice sample a name (up to 80 characters).'});
      return res.status(201).json(await store.upload(req.user.id,req.file.buffer,name));
    }),
    file:wrap(async(req,res)=>{const row=await store.owned(req.params.id,req.user.id);res.set('Cache-Control','private, no-store');res.set('X-Content-Type-Options','nosniff');res.type('audio/wav');return res.sendFile(row.file);}),
    remove:wrap(async(req,res)=>{await store.remove(req.params.id,req.user.id);return res.json({message:'Sample removed from your library. Existing songs are unchanged.'});})
  };
}
module.exports={createVoiceReferenceController};
