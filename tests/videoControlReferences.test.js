const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {createVideoMedia,run}=require('../utils/videoMedia');
const {createVideoControlReferences}=require('../services/videoControlReferences');
test('motion guides are private, silent, bounded, reusable and removable',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'video-guides-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const input=path.join(directory,'source.mp4');
 await run('ffmpeg',['-v','error','-y','-f','lavfi','-i','color=c=navy:s=320x240:r=12:d=1','-vf','drawbox=x=40:y=40:w=40:h=40:color=white:t=fill','-an','-c:v','libx264','-pix_fmt','yuv420p',input]);
 const store=createVideoControlReferences({directory:path.join(directory,'private')}),bytes=await fs.readFile(input);
 await assert.rejects(store.upload(9,{originalname:'guide.exe',buffer:bytes}),/Choose MP4/);
 await assert.rejects(store.upload(9,{originalname:'broken.mp4',buffer:Buffer.from('invalid')}),/could not be read/);
 const metadata=await store.upload(9,{originalname:'reference.mp4',buffer:bytes});assert.equal(metadata.file,undefined);assert.equal(metadata.name,'reference.mp4');
 await assert.rejects(store.get(10,metadata.id),/not found/);await assert.rejects(store.get(9,'../file'),/not found/);
 const saved=await store.get(9,metadata.id);assert.equal((await store.list(9)).length,1);assert.deepEqual(await store.list(10),[]);
 const media=createVideoMedia(),guide=path.join(directory,'guide.mp4');await media.prepareControl(saved.file,guide,{width:704,height:416,fps:24,frames:49});
 const info=await media.inspect(guide);assert.equal(info.width,704);assert.equal(info.height,416);assert.equal(info.frames,49);assert.equal(info.fps,24);
 const streams=JSON.parse((await run('ffprobe',['-v','error','-show_entries','stream=codec_type','-of','json',guide])).toString());assert.deepEqual(streams.streams.map(s=>s.codec_type),['video']);
 await store.remove(9,metadata.id);await assert.rejects(store.get(9,metadata.id),/not found/);assert.deepEqual(await store.list(9),[]);
 assert.equal((await fs.readdir(path.join(directory,'private','9'))).some(name=>name.endsWith('.upload')),false);
});
