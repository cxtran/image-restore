const test=require('node:test'),assert=require('node:assert/strict');
const {budget,fit}=require('../utils/lyricLengthBudget');
const {createAudioLyricsController}=require('../controllers/audioLyricsController');
test('fixed duration lyric budgets scale with length and tempo, reserving instrumental time',()=>{
  assert.ok(budget(30,70).maxUnits<budget(120,70).maxUnits);
  assert.ok(budget(120,70).maxUnits<budget(120,140).maxUnits);
  for(const seconds of [10,30,60,120,600])for(const bpm of [40,70,120,240]){
    const limit=budget(seconds,bpm),result=fit('[Verse]\n'+Array(1000).fill('Light shines').join('\n'),'en',limit);
    assert.ok(result.lyrics);assert.ok(result.estimatedSeconds<=seconds);assert.ok(result.sungLines<=limit.maxLines);
    assert.ok(!result.lyrics.endsWith('[Verse]'));
  }
});
test('native-script lyrics are limited at whole lines and never cut inside a word',()=>{
  for(const [language,line] of [['vi','Nắng lên bên thềm nhà'],['zh','阳光洒满窗台'],['ja','優しい朝の光'],['ko','새로운 아침'],['hi','नया दिन'],['ar','نور الصباح']]){
    const result=fit('[Verse]\n'+Array(50).fill(line).join('\n'),language,budget(60,90));
    assert.ok(result.lyrics);assert.equal(result.trimmed,true);assert.ok(result.estimatedSeconds<=60);
    assert.equal(result.lyrics.split('\n').at(-1),line);
  }
});
test('lyrics controller enforces selected length and keeps overlong first-line failures actionable',async()=>{
  let sent;
  const handler=createAudioLyricsController({client:{post:async(_url,body)=>{sent=body;return {data:{message:{content:'[Verse]\n'+Array(20).fill('Nắng lên bên thềm nhà').join('\n')}}};}}});
  const response=()=>({code:200,status(n){this.code=n;return this;},json(body){this.body=body;return this;}});
  const input={prompt:'A hopeful sunrise',seconds:30,bpm:70,language:'vi',fit_to_length:true};
  let res=response();await handler({user:{id:1},body:input},res);
  assert.equal(res.code,200);assert.equal(res.body.fit_to_length,true);assert.equal(res.body.target_seconds,30);assert.ok(res.body.estimatedSeconds<=30);assert.equal(res.body.trimmed,true);
  assert.match(sent.messages[0].content,/Hard maximum/);assert.match(sent.messages[0].content,/30 seconds at 70 BPM/);
  res=response();await handler({user:{id:1},body:{...input,fit_to_length:false}},res);assert.equal(res.body.fit_to_length,undefined);assert.equal(res.body.lyrics.split('\n').length,21);
  const tooLong=createAudioLyricsController({client:{post:async()=>({data:{message:{content:'[Verse]\n'+Array(100).fill('sunshine').join(' ')}}})}});
  res=response();await tooLong({user:{id:1},body:{...input,seconds:10}},res);assert.equal(res.code,502);assert.match(res.body.message,/existing lyrics are unchanged/);
});
