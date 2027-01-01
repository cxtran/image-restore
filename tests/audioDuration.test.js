const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { estimate } = require('../public/audio-duration');
const { validate } = require('../controllers/audioController');
const { buildAudioWorkflow } = require('../utils/audioWorkflow');

test('auto length allows phrasing, repeats and instrumental space across writing systems', () => {
  assert.equal(estimate('[Verse]\n[Chorus]', 120), null);
  const line = 'Morning sunlight warms the garden';
  assert.ok(estimate(line, 60) > estimate(line, 120));
  assert.ok(estimate(`${line}\n${line}`, 120) > estimate(line, 120));
  assert.ok(estimate(`[Chorus x3]\n${line}`, 120) > estimate(`[Chorus]\n${line}`, 120));
  for (const [lang, lyrics] of [['vi','Nắng lên bên thềm nhà'],['zh','雨后的天空格外清亮'],['ja','雨上がりの優しい光'],['ko','새로운 날이 시작되네'],['hi','नया दिन शुरू होता है'],['ar','تشرق الشمس على الأفق']]) {
    assert.ok(estimate(lyrics, 90, lang) >= 30);
  }
});

test('server computes auto duration and passes the same duration to both audio nodes', () => {
  const body = { kind:'song', prompt:'Gentle original acoustic song', lyrics:'Morning sunlight warms the garden\nHope returns with every new day', bpm:90, language:'en', duration_mode:'auto', seconds:10, request_key:crypto.randomUUID() };
  const settings = validate(body);
  assert.equal(settings.seconds, estimate(body.lyrics, 90, 'en'));
  assert.equal(settings.duration_mode, 'auto');
  const graph = buildAudioWorkflow({...settings,seed:1},crypto.randomUUID());
  assert.equal(graph['4'].inputs.duration,settings.seconds);
  assert.equal(graph['6'].inputs.seconds,settings.seconds);
  assert.match(graph['4'].inputs.tags,/Sing every supplied lyric line in order/);
  assert.throws(()=>validate({...body,lyrics:Array(90).fill(body.lyrics).join('\n')}),{status:422});
  assert.throws(()=>validate({...body,kind:'instrumental'}),{status:400});
  assert.throws(()=>validate({...body,duration_mode:'bad'}),{status:400});
  assert.equal(validate({...body,duration_mode:'manual',seconds:180}).seconds,180);
});
