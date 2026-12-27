const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs/promises'),path=require('path'),os=require('os'),sharp=require('sharp');
const {createCover,coverDuration,coverScenes}=require('../utils/karaokeCover');
const {karaokeSettings}=require('../utils/karaoke');
test('cover preserves Vietnamese, escapes markup, fits TV frame and never moves the lyric timeline',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'cover-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const input=path.join(dir,'input.jpg'),output=path.join(dir,'cover.jpg');await sharp({create:{width:1280,height:720,channels:3,background:'#396080'}}).jpeg().toFile(input);
 const settings=karaokeSettings({title:'Ở NƠI NÀO EM CÒN NHỚ',height:720,cover_composer:'Nguyễn <Test> & Bạn',cover_performer:'Ca sĩ',cover_subtitle:'Một chiều mưa, một người đi',cues:[{start:8,end:10,text:'Một người đi'}]},12);
 await createCover(settings,input,output);const meta=await sharp(output).metadata();assert.equal(meta.width,1280);assert.equal(meta.height,720);
 assert.equal(coverDuration(settings),6);assert.equal(coverDuration({...settings,cues:[{start:0}]}),0);
 const scenes=[{start:0,end:4,path:'a'},{start:4,end:12,path:'b'}],result=coverScenes(scenes,output,6);assert.equal(result[0].start,0);assert.equal(result[1].start,6);assert.equal(result[1].path,'b');assert.equal(settings.cues[0].start,8);
 assert.throws(()=>karaokeSettings({cues:[{start:0,end:1,text:'x'}],cover_composer:'x'.repeat(161)},2),/160/);
});
