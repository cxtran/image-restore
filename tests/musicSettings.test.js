const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { suggest, compose, styleIds } = require('../public/music-settings');
const { validate } = require('../controllers/audioController');
const { createAudioLyricsController } = require('../controllers/audioLyricsController');
const vm = require('vm'), fs = require('fs');

const body = () => ({kind:'song',content:'A sad story about returning home.',style_prompt:'Traditional Vietnamese bolero with nylon guitar.',style_id:'bolero',lyrics:'Original user lyrics',seconds:60,language:'vi',request_key:crypto.randomUUID()});

test('every preset has automatic musical suggestions and content can change mood or energy', () => {
  const ctx={window:{}};vm.runInNewContext(fs.readFileSync(require.resolve('../public/music-templates.js'),'utf8'),ctx);
  assert.deepEqual(ctx.window.PhotokiaMusicTemplates.styles.map(style=>style.id).sort().join(','),styleIds.slice().sort().join(','));
  assert.deepEqual(suggest('bolero','','A sad story'),{bpm:70,key:'A minor'});
  assert.deepEqual(suggest('bolero','','A happy celebration'),{bpm:70,key:'C major'});
  assert.equal(suggest('pop','','An energetic dance party').bpm,118);
  assert.equal(suggest('pop','','A gentle lullaby').bpm,104);
  assert.deepEqual(suggest('custom','Gentle piano at 82 BPM in D minor','A quiet memory'),{bpm:82,key:'D minor'});
  for (const content of ['Nỗi buồn chia tay','Une triste histoire','Una historia triste','Eine traurige Geschichte','失恋的故事','失恋の歌','이별 이야기','विरह का गीत','قصة حزن']) {
    assert.equal(suggest('pop','',content).key,'A minor');
  }
});

test('structured style and content are preserved separately and server computes automatic settings', () => {
  const input=body(),settings=validate({...input,bpm:240,key:'G major'});
  assert.equal(settings.bpm,70);assert.equal(settings.key,'A minor');
  assert.equal(settings.style_prompt,input.style_prompt);assert.equal(settings.content,input.content);
  assert.equal(settings.prompt,compose(input.style_prompt,input.content));
  const changed=validate({...input,style_id:'french-pop',style_prompt:'French pop with piano'});
  assert.equal(changed.content,input.content);assert.equal(changed.lyrics,input.lyrics);assert.equal(changed.bpm,94);
  const manual=validate({...input,tempo_mode:'manual',key_mode:'manual',bpm:84,key:'D major'});
  assert.equal(manual.bpm,84);assert.equal(manual.key,'D major');
  assert.equal(validate({...input,content:'x'.repeat(2000),style_prompt:'y'.repeat(2000)}).content.length,2000);
  assert.throws(()=>validate({...input,style_prompt:'x'.repeat(2001)}),{status:400});
  assert.throws(()=>validate({...input,tempo_mode:'invalid'}),{status:400});
});

test('lyrics request receives both content and style without losing selected language', async () => {
  let sent;
  const handler=createAudioLyricsController({client:{post:async(_url,body)=>{sent=body;return {data:{message:{content:'Original lyric'}}};}}});
  const input=body();
  const res={status(code){throw Error(`Unexpected ${code}`);},json(body){return body;}};
  await handler({user:{id:1},body:input},res);
  assert.equal(sent.messages[1].content,compose(input.style_prompt,input.content));
  assert.match(sent.messages[0].content,/language code vi/);
});
