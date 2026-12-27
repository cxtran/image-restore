const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs/promises'),path=require('path'),os=require('os'),{promisify}=require('util'),exec=promisify(require('child_process').execFile),sharp=require('sharp');
const {karaokeSettings}=require('../utils/karaoke'),{createKaraokeRenderer}=require('../services/karaokeRenderer');
test('AI scene backgrounds change at storyboard boundaries and export aligned captions on the original audio clock',async t=>{
  try{await exec('ffmpeg',['-version']);}catch(_){t.skip('FFmpeg unavailable');return;}
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'karaoke-scenes-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));const audio=path.join(directory,'silence.wav');await exec('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-t','6','-y',audio],{windowsHide:true});
  const scenes=[];for(const [i,color]of ['#b01010','#1010b0','#10b010'].entries()){const file=path.join(directory,`scene-${i}.jpg`);await sharp({create:{width:i===0?960:1280,height:i===0?960:720,channels:3,background:color}}).jpeg().toFile(file);scenes.push({path:file,start:i*2,end:(i+1)*2,description:'Scene '+i});}
  const settings=karaokeSettings({video_style:'dynamic',word_timing:'aligned',scene_count:3,height:720,fps:12,waveform:false,cues:[{start:0,end:6,text:'Caption timing.'}]},6);
  const ai={prepare:async(settings)=>({...settings,method:'whisper-medium-forced-alignment',scenes,cues:[{start:.5,end:4,text:'Caption timing.',words:[{text:'Caption',start:.5,end:1,aligned:true,probability:.9},{text:'timing.',start:3,end:4,aligned:true,probability:.9}]}]})};
  const output=path.join(directory,'export'),renderer=createKaraokeRenderer({ai});await renderer.render(settings,{source:audio,backing:audio},output);
  const timing=JSON.parse(await fs.readFile(path.join(output,'word-timing.json'),'utf8'));assert.equal(timing.method,'whisper-medium-forced-alignment');assert.equal(timing.cues[0].words[1].start,3);assert.match(await fs.readFile(path.join(output,'lyrics.srt'),'utf8'),/00:00:00,500 --> 00:00:04,000/);
  const ass=await fs.readFile(path.join(output,'lyrics.ass'),'utf8');assert.match(ass,/\\fade\(255,0,255,2500,2500,3500,3500\)/);
  const values=[];for(const time of [.5,2.5,4.5]){const result=await exec('ffmpeg',['-nostdin','-v','error','-ss',String(time),'-i',path.join(output,'vocals-off.mp4'),'-frames:v','1','-vf','crop=2:2:640:718','-f','rawvideo','-pix_fmt','rgb24','pipe:1'],{encoding:'buffer',windowsHide:true});values.push([...result.stdout.subarray(0,3)]);}
  assert.ok(values[0][0]>values[0][1]*3&&values[1][2]>values[1][0]*3&&values[2][1]>values[2][2]*3,JSON.stringify(values));
  const coverAI={prepare:async settings=>({...settings,scenes,cover:{path:scenes[0].path},cues:[{start:4,end:5,text:'Caption timing.',words:[{text:'Caption',start:4,end:4.5,aligned:true},{text:'timing.',start:4.5,end:5,aligned:true}]}]})};
  const coverOutput=path.join(directory,'with-cover'),files=await createKaraokeRenderer({ai:coverAI}).render({...settings,title:'Ở Nơi Nào'}, {source:audio,backing:audio},coverOutput);
  assert.equal(files.cover,'cover.jpg');assert.equal((await sharp(path.join(coverOutput,files.cover)).metadata()).width,1280);
  assert.match(await fs.readFile(path.join(coverOutput,'lyrics.srt'),'utf8'),/00:00:04,000 --> 00:00:05,000/);
  assert.match(await fs.readFile(path.join(coverOutput,'lyrics.ass'),'utf8'),/Dialogue: 1,0:00:03.50,0:00:06.00,StageTitle/);

});
