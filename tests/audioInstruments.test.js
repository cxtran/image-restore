const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('crypto');
const instruments=require('../public/audio-instruments');
const {validate}=require('../controllers/audioController');
const {buildAudioWorkflow}=require('../utils/audioWorkflow');
test('instrument selections override the style palette and survive validation into the audio workflow',()=>{
  const body={kind:'song',content:'Returning home',style_prompt:'Bolero with guitar and strings',style_id:'bolero',lyrics:'Original lyric',seconds:60,language:'vi',request_key:crypto.randomUUID(),instrument_mode:'custom',instruments:['dan-bau','piano']};
  const settings=validate(body);
  assert.deepEqual(settings.instruments,['piano','dan-bau']);assert.equal(settings.instrument_mode,'custom');assert.equal(settings.content,body.content);
  const graph=buildAudioWorkflow({...settings,seed:1},crypto.randomUUID());
  assert.match(graph['4'].inputs.tags,/Main instrument selection: Acoustic piano, Đàn bầu/);
  assert.match(graph['4'].inputs.tags,/priority over conflicting/);
  const automatic=validate({...body,instrument_mode:'style'});assert.ok(!automatic.prompt.includes('Main instrument selection:'));
  const legacy=validate({kind:'instrumental',prompt:'Quiet piano',seconds:60,request_key:crypto.randomUUID(),instrument_mode:'custom',instruments:['piano']});assert.match(legacy.prompt,/Acoustic piano/);
});
test('invalid, empty and excessive custom selections are rejected and ordering is canonical',()=>{
  assert.equal(instruments.catalog.length,28);assert.equal(new Set(instruments.catalog.map(item=>item.id)).size,28);
  assert.throws(()=>instruments.normalize('custom',[]));
  assert.throws(()=>instruments.normalize('custom',['unknown']));
  assert.throws(()=>instruments.normalize('custom','piano'));
  assert.throws(()=>instruments.normalize('custom',instruments.catalog.slice(0,9).map(item=>item.id)));
  assert.deepEqual(instruments.normalize('custom',['piano','nylon-guitar','piano']).instruments,['nylon-guitar','piano']);
});
