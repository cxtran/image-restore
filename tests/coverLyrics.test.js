const test=require('node:test'),assert=require('node:assert/strict');
const {normalizeLyrics,transcriptLyrics,coverWindows,estimatedLineWindows}=require('../utils/coverLyrics');
const {buildArrangementWorkflow}=require('../utils/remixArrangementWorkflow');
const words=['Tiếng Việt có dấu.','Đọc rõ từng âm.','Giữ nguyên chữ viết.','Không thêm từ mới.','Dòng cuối để kiểm tra.'];
const segments=words.map((text,i)=>({start:i*30,end:Math.min(130,(i+1)*30),text}));
test('timed Vietnamese lyrics retain accents, corrected lines and their source audio windows',()=>{
  const lyrics=words.join('\n').normalize('NFD'),matched=transcriptLyrics(lyrics,{segments,timing:'chunk'},130);
  assert.equal(normalizeLyrics('Đọc\u200Brõ từng âm.'),'Đọc rõ từng âm.');assert.equal(matched.timing,'transcript-windows');assert.equal(normalizeLyrics(lyrics),words.join('\n'));
  const windows=coverWindows(130,lyrics,matched.segments);
  assert.deepEqual(windows.map(w=>[w.start,w.seconds,w.overlap]),[[0,60,0],[60,60,0],[120,10,0]]);
  assert.deepEqual(windows.map(w=>w.lyrics),[words.slice(0,2).join('\n'),words.slice(2,4).join('\n'),words[4]]);
  const corrected=words.map((text,i)=>i===0?text.replace('dấu','dậu'):text).join('\n');
  assert.equal(transcriptLyrics(corrected,{segments},130).segments[0].text,'Tiếng Việt có dậu.');
  assert.equal(transcriptLyrics('Entirely different words',{segments},130),null);
});
test('invalid timing is rejected and silent intervals do not acquire unrelated lyric text',()=>{
  assert.equal(transcriptLyrics(words.join('\n'),{segments:[{start:20,end:10,text:words[0]}]},130),null);
  assert.equal(transcriptLyrics(words.join('\n'),{segments:[{start:0,end:140,text:words[0]}]},130),null);
  const phrase=[{start:70,end:75,text:words[0]},{start:100,end:105,text:words[1]}];
  const windows=coverWindows(150,words.slice(0,2).join('\n'),phrase);
  assert.equal(windows[0].lyrics,'');assert.ok(windows.every(w=>w.seconds>0&&w.seconds<=60));
  assert.equal(windows.reduce((sum,w)=>sum+w.seconds,0),150);
  assert.equal(windows.map(w=>w.lyrics).filter(Boolean).join('\n'),words.slice(0,2).join('\n'));
  assert.equal(estimatedLineWindows(130,words.join('\n')).map(w=>w.lyrics).join('\n'),words.join('\n'));
});
test('lyric-timed cover graphs use source-time windows and preserve the full song duration',()=>{
  const id='11111111-1111-4111-a111-111111111111';
  const graph=buildArrangementWorkflow({mode:'cover',workflow_version:8,language:'vi',cleanup:'preserve',seconds:130,change:'balanced',brief:'Clear vocals',lyrics:words.join('\n'),lyrics_segments:segments,seed:12,vocal_db:0,backing_db:0,vocalsAudio:`studio-arrange-${id}-vocals.mp3`,backingAudio:`studio-arrange-${id}-backing.mp3`},id);
  const nodes=Object.values(graph),texts=nodes.filter(n=>n.class_type==='PhotoStudioCoverText');
  assert.deepEqual(texts.map(n=>n.inputs.lyrics),[words.slice(0,2).join('\n'),words.slice(2,4).join('\n'),words[4]]);
  assert.ok(texts.every(n=>n.inputs.language==='vi'&&n.inputs.description.includes('Native Vietnamese diction')));
  assert.ok(nodes.filter(n=>n.class_type==='PhotoStudioCrossfadeAudio').every(n=>n.inputs.seconds===0));
  assert.deepEqual(nodes.filter(n=>n.class_type==='TrimAudioDuration').map(n=>[n.inputs.start_index,n.inputs.duration]),[[0,60],[60,60],[120,10]]);
});
