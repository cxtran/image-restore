const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs/promises'),os=require('os'),path=require('path');
const parameters=require('../public/video-parameters');
const {createVideoMedia,run}=require('../utils/videoMedia');
test('explicit prompt values override form defaults independently without contradictory visual instructions',()=>{
  const prompt='A garden. Aspect ratio: 9:16; Resolution: 1080 × 1920; Camera lens: 85mm; Aperture: f/2.8; Lighting: Cool moonlight; Color palette: teal, silver; Camera movement: Static camera; Frame rate: 30 FPS; Video duration: 5–10 seconds; Motion strength: Low; Mood: Tense';
  const resolved=parameters.resolve(prompt,{lens:'50mm',aperture:'f/4',lighting:'Warm afternoon sunlight',palette:'Pink, gold',camera_movement:'Slow backward tracking',motion_strength:'Medium',mood:'Romantic',resolution:'720p',frame_rate:'24',seconds:3},16);
  assert.equal(resolved.values.lens,'85mm');assert.equal(resolved.values.aperture,'f/2.8');assert.equal(resolved.values.lighting,'Cool moonlight');assert.equal(resolved.values.palette,'teal, silver');assert.equal(resolved.values.camera_movement,'Static camera');assert.equal(resolved.values.motion_strength,'Low');assert.equal(resolved.values.mood,'Tense');
  assert.equal(resolved.values.seconds,10);assert.equal(resolved.output_fps,30);assert.equal(resolved.values.aspect_ratio,'9:16');assert.equal(resolved.values.resolution,'1080p');
  assert.equal(resolved.generation_prompt,prompt);assert.equal(resolved.defaults.lens,'50mm');
  const prose=parameters.resolve('Use an 85mm lens at f/2.8. The camera moves smoothly behind her. Cool moonlight.',{lens:'50mm',aperture:'f/4',lighting:'Warm sunlight',camera_movement:'Dolly in'});
  assert.ok(!prose.generation_prompt.includes('50mm'));assert.ok(!prose.generation_prompt.includes('Warm sunlight'));assert.ok(!prose.generation_prompt.includes('Dolly in'));
  const defaults=parameters.resolve('A garden',{lens:'50mm',lighting:'Warm afternoon sunlight'});assert.match(defaults.generation_prompt,/Camera lens: 50mm/);assert.match(defaults.generation_prompt,/Lighting: Warm afternoon sunlight/);
});
test('technical overrides reject unsupported or conflicting values and bound export dimensions',()=>{
  for(const prompt of ['FPS: 120','Resolution: 8K','Resolution: 4320p','Duration: 120 seconds','Aspect ratio: 4:3','Aspect ratio: 9:16; Resolution: 1920x1080'])assert.throws(()=>parameters.resolve(prompt),{status:400});
  assert.deepEqual(parameters.exportSize(832,468,'1080p'),[1920,1080]);assert.deepEqual(parameters.exportSize(720,1280,'2160p'),[2160,3840]);assert.deepEqual(parameters.exportSize(640,640,'1080p'),[1080,1080]);
  const narrow=parameters.exportSize(32,1280,'2160p');assert.ok(Math.max(...narrow)<=3840);
  assert.equal(parameters.resolve('FPS: native; Resolution: native',{frame_rate:'30',resolution:'1080p'},16).output_fps,16);
});
test('real video export scales once after native joining and produces the requested frame rate and duration',async t=>{
  const media=createVideoMedia();try{await media.ensureAvailable();}catch(_){t.skip('FFmpeg/FFprobe unavailable');return;}
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'video-export-parameters-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const source=path.join(directory,'native.mp4'),output=path.join(directory,'1080p-24fps.mp4');
  await run(process.env.FFMPEG_BIN||'ffmpeg',['-v','error','-nostdin','-y','-f','lavfi','-i','testsrc2=size=256x144:rate=16','-frames:v','33','-c:v','libx264','-pix_fmt','yuv420p',source]);
  const actual=await media.assemble([source],{width:1920,height:1080,assembly_width:256,assembly_height:144,fps:16,output_fps:24,target_frames:32,transition_frames:0,segments:[{frames:33}]},output);
  assert.equal(actual.width,1920);assert.equal(actual.height,1080);assert.equal(actual.fps,24);assert.equal(actual.frames,48);assert.ok(Math.abs(actual.duration-2)<.01);
  for(const output_fps of [12,25,30,60]){
    const info=await media.assemble([source],{width:320,height:180,assembly_width:256,assembly_height:144,fps:16,output_fps,target_frames:32,transition_frames:0,segments:[{frames:33}]},path.join(directory,`${output_fps}fps.mp4`));
    assert.equal(info.frames,2*output_fps);assert.equal(info.fps,output_fps);assert.ok(Math.abs(info.duration-2)<.01);
  }
});
