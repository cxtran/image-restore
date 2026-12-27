const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs/promises'),path=require('path'),os=require('os'),{promisify}=require('util'),exec=promisify(require('child_process').execFile);
const {karaokeSettings,karaokeAss,karaokeSrt,splitTimedCues}=require('../utils/karaoke');
const {createKaraokeRenderer}=require('../services/karaokeRenderer');
const cues=[{start:0,end:1,text:'Tiếng Việt có dấu.'},{start:1,end:2,text:'Đọc rõ từng âm.'}];
test('karaoke exports validate timing and TV settings, preserve accents and neutralize subtitle markup',()=>{
  const settings=karaokeSettings({title:'Bài kiểm tra',height:1080,fps:12,cues},2),ass=karaokeAss(settings);
  assert.equal(settings.width,1920);assert.match(ass,/PlayResY: 1080/);assert.match(ass.replace(/\{[^}]*\}/g,''),/Tiếng Việt có dấu/);assert.match(karaokeSrt(settings),/00:00:01,000 --> 00:00:02,000/);
  assert.throws(()=>karaokeSettings({height:1000,cues},2),{status:422});assert.throws(()=>karaokeSettings({fps:60,cues},2),{status:422});assert.throws(()=>karaokeSettings({offset:-1,cues},2),{status:422});
  assert.equal(settings.video_style,'dynamic');assert.equal(settings.waveform,false);assert.equal(karaokeSettings({waveform:true,cues},2).waveform,true);assert.equal(settings.show_next,false);assert.equal(settings.line_mode,'single');assert.throws(()=>karaokeSettings({show_next:'false',cues},2),{status:422});assert.throws(()=>karaokeSettings({video_style:'../outside',cues},2),{status:422});assert.throws(()=>karaokeSettings({waveform:'false',cues},2),{status:422});
  assert.throws(()=>karaokeSettings({cues:[cues[0],{...cues[1],start:.5}]},2),{status:422});assert.throws(()=>karaokeSettings({cues:[{start:0,end:3,text:'Too long'}]},2),{status:422});
  const escaped=karaokeAss(karaokeSettings({title:'{\\pos(0,0)}',cues:[{start:0,end:2,text:'{\\p1} Tiếng Việt'}]},2));assert.ok(!escaped.includes('{\\p1}'));assert.ok(!escaped.includes('{\\pos(0,0)}'));const titleLines=karaokeAss(karaokeSettings({title:'Title\n[Events]\nDialogue: injected',cues},2));assert.equal(titleLines.split('[Events]\n').length,2);
});
test('paragraphs become sequential short karaoke lines without dropping words and preview only the next short line',()=>{
  const text='Tiếng Việt có dấu và những câu ngắn dễ đọc. Đọc rõ từng âm, giữ nguyên các từ trong câu. Một câu rất dài cần được chia thành các cụm từ ngắn để người xem đọc trên màn hình dễ dàng hơn.';
  const original={start:5,end:35,text},lines=splitTimedCues([original]);
  assert.ok(lines.length>=4);assert.equal(lines[0].start,5);assert.equal(lines.at(-1).end,35);
  assert.ok(lines.every((cue,index)=>Array.from(cue.text).length<=52&&cue.end>cue.start&&(!index||cue.start===lines[index-1].end)));
  assert.equal(lines.map(cue=>cue.text).join(' ').replace(/\s+/g,' '),text);assert.deepEqual(splitTimedCues(lines),lines);
  const settings=karaokeSettings({title:'Karaoke',show_next:true,cues:[original]},40),ass=karaokeAss(settings);
  assert.equal(settings.line_mode,'rolling');assert.equal(settings.line_timing_estimated,true);assert.equal(settings.cues.length,lines.length);
  assert.ok(ass.includes('Style: Next'));assert.ok(ass.includes(',Next,'));assert.ok(ass.includes(',Previous,'));assert.match(ass,/\\move\(/);assert.match(ass,/\\fad\(/);assert.match(ass,/\\kf\d+/);assert.ok(!ass.includes(text));
  assert.equal(karaokeSrt(settings).split('-->').length-1,lines.length);
});
test('real karaoke MP4s contain low-frame-rate H264, AAC, two switchable audio tracks and embedded text',async t=>{
  try{await exec(process.env.FFMPEG_BIN||'ffmpeg',['-version'],{windowsHide:true});}catch(_){t.skip('FFmpeg is not installed');return;}
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'karaoke-render-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const input=path.join(directory,'silence.wav');await exec(process.env.FFMPEG_BIN||'ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-t','2','-y',input],{windowsHide:true});
  const renderer=createKaraokeRenderer(),settings=karaokeSettings({title:'Kiểm tra phụ đề',video_style:'lounge',word_timing:'line',height:720,fps:6,cues},2),output=path.join(directory,'result'),progress=[];
  const files=await renderer.render(settings,{source:input,backing:input},output,value=>progress.push(value));assert.equal(progress.at(-1),100);
  const video=await renderer.probe(path.join(output,files.switchable));assert.equal(video.streams.filter(s=>s.codec_type==='audio').length,2);assert.equal(video.streams.find(s=>s.codec_type==='video').width,1280);assert.equal(video.streams.find(s=>s.codec_type==='video').r_frame_rate,'6/1');
  assert.match(await fs.readFile(path.join(output,files.lyrics),'utf8'),/Đọc rõ từng âm/);
  const raw=path.join(directory,'frame.gray');await exec(process.env.FFMPEG_BIN||'ffmpeg',['-nostdin','-v','error','-i',path.join(output,files.off),'-ss','0.5','-frames:v','1','-f','rawvideo','-pix_fmt','gray','-y',raw],{windowsHide:true});
  const bytes=await fs.readFile(raw);assert.ok(bytes.filter(value=>value>150).length>200,'Burned lyric/title pixels should be visible in the decoded video frame.');
  const rgb=path.join(directory,'frame.rgb');await exec(process.env.FFMPEG_BIN||'ffmpeg',['-nostdin','-v','error','-i',path.join(output,files.off),'-ss','0.5','-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','-y',rgb],{windowsHide:true});
  const pixels=await fs.readFile(rgb);let purple=0;for(let y=470;y<570;y++)for(let x=100;x<1180;x++){const i=(y*1280+x)*3;if(pixels[i]>70&&pixels[i+1]<100&&pixels[i+2]>110&&pixels[i+2]>pixels[i+1]*1.5)purple++;}assert.ok(purple<200,'Whole-line mode must not add a purple word box.');assert.ok(!(await fs.readFile(path.join(output,'lyrics.ass'),'utf8')).includes('Dialogue: 3,'));
  await renderer.render(karaokeSettings({title:'Plain',video_style:'plain',word_timing:'line',waveform:false,height:720,fps:6,cues},2),{source:input,backing:input},path.join(directory,'plain'));
});


test('word timing uses vocal activity, avoids leading/trailing silence, and falls back explicitly',()=>{
  const {estimateWordTiming}=require('../utils/karaokeWordTiming');
  const rate=8000,pcm=Buffer.alloc(rate*4*2);
  for(let i=rate;i<rate*3;i++)pcm.writeInt16LE(Math.round(Math.sin(i*.2)*12000),i*2);
  const cue={start:0,end:4,text:'Từng lời hát rõ'};
  const [timed]=estimateWordTiming([cue],pcm,rate);
  assert.equal(timed.word_timing,'vocal-activity-estimate');
  assert.ok(timed.words[0].start>=.98);assert.ok(timed.words.at(-1).end<=3.02);
  assert.equal(timed.words.map(w=>w.text).join(' '),cue.text);
  assert.ok(timed.words.every((w,i)=>w.end>w.start&&(!i||w.start===timed.words[i-1].end)));
  const [fallback]=estimateWordTiming([cue]);assert.equal(fallback.word_timing,'phrase-estimate');assert.equal(fallback.words[0].start,0);assert.equal(fallback.words.at(-1).end,4);
  const ass=karaokeAss({width:1920,height:1080,seconds:4,cues:[timed]});assert.match(ass,/\\k100/);assert.equal((ass.match(/\\kf\d+/g)||[]).length,4);
  assert.equal([...ass.matchAll(/\\kf(\d+)/g)].reduce((sum,m)=>sum+Number(m[1]),0),200);
});

test('lounge captions keep accents and all words, fit TV margins and spotlight each word only in its interval',async()=>{
  const {layoutStageCues,karaokeStageAss}=require('../utils/karaokeStage'),{estimateWordTiming}=require('../utils/karaokeWordTiming');
  const settings=karaokeSettings({title:'Hà Nội {\\p1}',show_next:true,cues:[{start:1,end:5,text:'Đọc rõ từng âm.'},{start:5,end:9,text:'Kiểm tra phụ đề tiếng Việt trên màn hình.'}]},10);
  settings.cues=estimateWordTiming(settings.cues);const layouts=await layoutStageCues(settings),ass=karaokeStageAss(settings,layouts);
  assert.equal(layouts[0].positions.map(w=>w.display).join(' '),'ĐỌC RÕ TỪNG ÂM.');
  assert.ok(layouts.every(c=>c.positions.every(w=>w.x>=settings.width*.08&&w.x+w.width<=settings.width*.92+2)));
  const highlights=ass.split('\n').filter(line=>line.startsWith('Dialogue:')&&line.includes(',WordHighlight,'));assert.equal(highlights.length,settings.cues.reduce((n,c)=>n+c.words.length,0));
  assert.match(highlights[0],/\\fade\(255,0,255,0,0,1000,1000\)/);assert.match(highlights[1],/\\fade\(255,0,255,1000,1000,2000,2000\)/);
  assert.ok(ass.includes(',Next,'));assert.ok(ass.includes(',Previous,'));assert.ok(!ass.includes('{\\p1}'));assert.match(ass,/Style: StageTitle,Source Serif 4/);
  const single=karaokeStageAss({...settings,show_next:false},layouts),singlePlain=karaokeAss({...settings,show_next:false});
  for(const captions of [single,singlePlain]){assert.ok(!captions.includes(',Next,'));assert.ok(!captions.includes(',Previous,'));assert.ok(!captions.includes('\\move('));assert.match(captions,/\\fad\(120,120\)/);}
  assert.equal(single.split(',WordHighlight,').length,ass.split(',WordHighlight,').length,'Hiding the preview must preserve all word highlights.');
});
