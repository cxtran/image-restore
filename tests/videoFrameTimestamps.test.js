const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {createVideoMedia,run}=require('../utils/videoMedia');
// Reproduce a valid 57-frame MP4 whose last packet is eight timebase ticks
// shorter. The retained ComfyUI section had exactly this timing discrepancy.
function shortenFinalSample(data){
 const containers=new Set(['moov','trak','mdia','minf','stbl']);
 const chunks=[];
 for(let offset=0;offset<data.length;){
  const size=data.readUInt32BE(offset),type=data.toString('ascii',offset+4,offset+8);assert.ok(size>=8&&offset+size<=data.length);
  let box=Buffer.from(data.subarray(offset,offset+size));
  if(containers.has(type)){const payload=shortenFinalSample(box.subarray(8));box=Buffer.concat([box.subarray(0,8),payload]);box.writeUInt32BE(box.length,0);}
  if(type==='stts'){
   assert.equal(box.readUInt32BE(12),1);assert.equal(box.readUInt32BE(16),57);
   const duration=box.readUInt32BE(20),next=Buffer.alloc(32);box.copy(next,0,0,16);next.writeUInt32BE(32,0);next.writeUInt32BE(2,12);next.writeUInt32BE(56,16);next.writeUInt32BE(duration,20);next.writeUInt32BE(1,24);next.writeUInt32BE(duration-8,28);box=next;
  }
  if(type==='mdhd'){assert.equal(box[8],0);box.writeUInt32BE(box.readUInt32BE(24)-8,24);}
  chunks.push(box);offset+=size;
 }
 return Buffer.concat(chunks);
}
test('short final-packet metadata does not discard valid frames before three-section export',async t=>{
 const media=createVideoMedia();try{await media.ensureAvailable();}catch(_){t.skip('FFmpeg unavailable');return;}
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'video-timestamps-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const normal=path.join(directory,'normal.mp4'),short=path.join(directory,'short-packet.mp4');
 await run(process.env.FFMPEG_BIN||'ffmpeg',['-v','error','-nostdin','-y','-f','lavfi','-i','testsrc2=size=704x400:rate=16','-frames:v','57','-c:v','libx264','-bf','0','-pix_fmt','yuv420p','-video_track_timescale','16384',normal]);
 const bytes=await fs.readFile(normal);assert.ok(bytes.indexOf(Buffer.from('moov'))>bytes.indexOf(Buffer.from('mdat')),'Changing the final metadata box must leave media chunk offsets intact');await fs.writeFile(short,shortenFinalSample(bytes));
 const details=JSON.parse((await run(process.env.FFPROBE_BIN||'ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=duration,nb_frames','-of','json',short])).toString()).streams[0];
 assert.equal(Number(details.nb_frames),57);assert.ok(Math.abs(Number(details.duration)-3.562012)<.00001);
 for(const output_fps of [16,24]){
  const actual=await media.assemble([normal,short,normal],{width:704,height:396,assembly_width:704,assembly_height:396,fps:16,output_fps,target_frames:160,transition_frames:4,segments:[{frames:57},{frames:57},{frames:57}]},path.join(directory,`final-${output_fps}.mp4`));
  assert.equal(actual.frames,10*output_fps);assert.equal(actual.fps,output_fps);assert.equal(actual.width,704);assert.equal(actual.height,396);assert.ok(Math.abs(actual.duration-10)<.001);
 }
});
