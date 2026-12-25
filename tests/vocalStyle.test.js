const test=require('node:test'),assert=require('node:assert/strict');
const {validateVocalStyle,vocalInstructions}=require('../utils/vocalStyle');
const {validate}=require('../controllers/audioController');
const {buildAudioWorkflow}=require('../utils/audioWorkflow');
test('vocal controls are validated, persisted and applied only to songs',()=>{
  const body={request_key:'11111111-1111-4111-a111-111111111111',kind:'song',prompt:'Warm acoustic folk',lyrics:'Original test words',seconds:30,vocal_range:'low_male',vocal_tone:'husky',vocal_delivery:'gentle'};
  const settings=validate(body),graph=buildAudioWorkflow({...settings,seed:14},'22222222-2222-4222-a222-222222222222');
  assert.equal(settings.vocal_range,'low_male');assert.match(graph['4'].inputs.tags,/Low male vocals/);assert.match(graph['4'].inputs.tags,/husky/);assert.match(graph['4'].inputs.tags,/Gentle/);assert.equal(graph['4'].inputs.lyrics,body.lyrics);
  assert.throws(()=>validate({...body,vocal_tone:'unsupported singer'}),{status:400});
  assert.deepEqual(validateVocalStyle({kind:'song'}),{});assert.deepEqual(validateVocalStyle({...body,kind:'instrumental'}),{});assert.equal(vocalInstructions({...settings,kind:'ambience'}),'');
});
