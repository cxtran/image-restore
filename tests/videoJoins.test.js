const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs/promises'),os=require('os'),path=require('path');
const sharp=require('sharp');
const {createVideoMedia,run}=require('../utils/videoMedia');
test('continuation anchors align crossfade motion across multiple section boundaries',async t=>{
  const media=createVideoMedia();try{await media.ensureAvailable();}catch(_){t.skip('FFmpeg/FFprobe unavailable');return;}
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'video-join-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const width=256,height=144,fps=16,frames=33,overlap=4;
  const ffmpeg=process.env.FFMPEG_BIN||'ffmpeg';
  async function clip(name,start){
    const raw=Buffer.alloc(width*height*3*frames);
    for(let n=0;n<frames;n++)for(let y=60;y<72;y++)for(let x=20+2*(start+n);x<32+2*(start+n);x++){
      const offset=((n*height+y)*width+x)*3;raw[offset]=255;raw[offset+1]=255;raw[offset+2]=255;
    }
    const source=path.join(directory,name+'.rgb'),target=path.join(directory,name+'.mp4');await fs.writeFile(source,raw);
    await run(ffmpeg,['-v','error','-nostdin','-y','-f','rawvideo','-pixel_format','rgb24','-video_size',`${width}x${height}`,'-framerate',String(fps),'-i',source,'-frames:v',String(frames),'-c:v','libx264','-crf','12','-pix_fmt','yuv420p',target]);return target;
  }
  const first=await clip('first',0),aligned=[first,await clip('aligned-2',28),await clip('aligned-3',56)],legacy=[first,await clip('legacy-2',32),await clip('legacy-3',64)];
  const anchor=await media.frameAt(first,frames-overlap-1),raw=await sharp(anchor).raw().toBuffer({resolveWithObject:true});
  assert.equal(raw.info.width,width);const channel=raw.info.channels;
  assert.ok(raw.data[(65*width+80)*channel]>200,'Overlap anchor uses frame 28 rather than the last frame 32');
  assert.ok(raw.data[(65*width+95)*channel]<30);
  await assert.rejects(()=>media.frameAt(first,frames));await assert.rejects(()=>media.frameAt(first,-1));
  const settings={width,height,fps,target_frames:88,transition_frames:overlap,segments:Array(3).fill({frames})};
  async function motion(files,name){
    const output=path.join(directory,name+'.mp4'),info=await media.assemble(files,settings,output);
    assert.equal(info.frames,88);assert.equal(info.fps,fps);assert.ok(Math.abs(info.duration-88/fps)<.01);
    const bytes=await run(ffmpeg,['-v','error','-nostdin','-i',output,'-f','rawvideo','-pix_fmt','gray','pipe:1']);
    const centers=[];
    for(let n=0;n<88;n++){
      let mass=0,moment=0;for(let y=0;y<height;y++)for(let x=0;x<width;x++){const weight=Math.max(0,bytes[(n*height+y)*width+x]-8);mass+=weight;moment+=x*weight;}
      assert.ok(mass>0);centers.push(moment/mass);
    }
    const joins=[29,57];let maximumError=0;
    for(const join of joins)for(let n=join-1;n<=join+overlap+1;n++)maximumError=Math.max(maximumError,Math.abs((centers[n]-centers[n-1])-2));
    return maximumError;
  }
  const correctedError=await motion(aligned,'aligned'),oldError=await motion(legacy,'legacy');
  assert.ok(correctedError<.6,`Aligned joins should retain constant motion; error ${correctedError}`);
  assert.ok(oldError>correctedError+1,`The old final-frame anchor should show the reproduced join jump; old ${oldError}, new ${correctedError}`);
  t.diagnostic(`Maximum boundary speed deviation: old ${oldError.toFixed(3)} px/frame; aligned ${correctedError.toFixed(3)} px/frame.`);
});
