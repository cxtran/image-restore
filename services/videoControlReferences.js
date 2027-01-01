const fs=require('fs/promises'),path=require('path'),crypto=require('crypto');
const {createVideoMedia}=require('../utils/videoMedia');
const fail=(status,message)=>Object.assign(new Error(message),{status});
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
function createVideoControlReferences(options={}){
 const directory=path.resolve(options.directory||'./data/video-control-references'),media=options.media||createVideoMedia();
 function folder(user){if(!Number.isSafeInteger(Number(user))||Number(user)<1)throw fail(404,'Guide not found.');return path.join(directory,String(Number(user)));}
 function file(user,id,extension){if(!uuid(id))throw fail(404,'Guide not found.');return path.join(folder(user),id+extension);}
 async function get(user,id){
  const metadata=await fs.readFile(file(user,id,'.json'),'utf8').then(JSON.parse).catch(()=>null);
  if(!metadata)throw fail(404,'Motion guide not found. Upload it again.');
  const target=file(user,id,'.mp4');try{await fs.access(target);}catch(_){throw fail(404,'Motion guide not found. Upload it again.');}
  return {...metadata,file:target};
 }
 async function upload(user,input){
  if(!input?.buffer||input.buffer.length>50*1024*1024||!/\.(mp4|mov|webm)$/i.test(input.originalname||''))throw fail(400,'Choose MP4, MOV or WebM footage, up to 50 MB.');
  const parent=folder(user);await fs.mkdir(parent,{recursive:true});
  if((await fs.readdir(parent)).filter(name=>name.endsWith('.json')).length>=10)throw fail(400,'Remove an older guide before uploading another (10 saved guides maximum).');
  const id=crypto.randomUUID(),temporary=file(user,id,'.upload'),target=file(user,id,'.mp4');
  try{
   await fs.writeFile(temporary,input.buffer,{flag:'wx'});await media.ensureAvailable();
   const info=await media.inspect(temporary);
   if(!Number.isFinite(info.duration)||info.duration<=0||info.duration>60||!Number.isFinite(info.fps)||info.fps<=0||info.fps>120||Math.max(info.width,info.height)>4096)throw fail(400,'Choose a video up to 60 seconds and 4096 pixels per side.');
   const scale=Math.min(832/Math.max(info.width,info.height),Math.sqrt(832*480/(info.width*info.height))),[width,height]=[info.width,info.height].map(size=>Math.max(16,Math.round(size*scale/16)*16));
   await media.prepareControl(temporary,target,{width,height,fps:24,frames:121});
   const metadata={id,name:String(input.originalname).slice(0,160),seconds:5,created_at:new Date().toISOString()};
   await fs.writeFile(file(user,id,'.json'),JSON.stringify(metadata),{flag:'wx'});return metadata;
  }catch(error){await fs.unlink(target).catch(()=>{});throw error.status?error:fail(400,'This footage could not be read. Try a standard MP4, MOV or WebM video.');}
  finally{await fs.unlink(temporary).catch(()=>{});}
 }
 async function remove(user,id){await get(user,id);await fs.unlink(file(user,id,'.json'));await fs.unlink(file(user,id,'.mp4')).catch(()=>{});}
 async function list(user){const parent=folder(user),names=await fs.readdir(parent).catch(()=>[]);return (await Promise.all(names.filter(name=>name.endsWith('.json')).map(name=>get(user,name.slice(0,-5)).then(({file,...metadata})=>metadata).catch(()=>null)))).filter(Boolean).sort((a,b)=>b.created_at.localeCompare(a.created_at));}
 return {get,upload,remove,list};
}
module.exports={createVideoControlReferences};
