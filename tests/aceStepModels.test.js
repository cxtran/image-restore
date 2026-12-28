const test=require('node:test'),assert=require('node:assert/strict');
const {models,modelFor,installedModels}=require('../utils/aceStepModels');
const {buildArrangementWorkflow}=require('../utils/remixArrangementWorkflow');
const id='11111111-1111-4111-a111-111111111111';

test('XL availability requires its exact diffusion weights and 4B encoder',()=>{
  const nodes=Object.fromEntries(['KSampler','TextEncodeAceStepAudio1.5','EmptyAceStep1.5LatentAudio','ConditioningZeroOut','ModelSamplingAuraFlow','VAEDecodeAudio','SaveAudioMP3'].map(name=>[name,{}]));
  nodes.UNETLoader={input:{required:{unet_name:['COMBO',{options:models.map(model=>model.unet)}]}}};
  nodes.DualCLIPLoader={input:{required:{clip_name1:[['qwen_0.6b_ace15.safetensors']],clip_name2:[['qwen_1.7b_ace15.safetensors']]}}};
  nodes.VAELoader={input:{required:{vae_name:[['ace_1.5_vae.safetensors']]}}};
  assert.deepEqual(installedModels(nodes).map(model=>model.id),['ace-step-1.5']);
  nodes.DualCLIPLoader.input.required.clip_name2[0].push('qwen_4b_ace15.safetensors');
  assert.equal(installedModels(nodes).length,3);
  nodes.UNETLoader.input.required.unet_name[1].options.splice(2,1);
  assert.deepEqual(installedModels(nodes).map(model=>model.id),['ace-step-1.5','ace-step-1.5-xl-turbo']);
  assert.equal(modelFor().id,'ace-step-1.5');
  assert.throws(()=>modelFor('wrong'),{status:422});
});

test('XL covers use template-specific schedules without changing legacy jobs or source words',()=>{
  const settings={workflow_version:8,mode:'cover',language:'vi',cleanup:'preserve',seconds:20,change:'balanced',brief:'Acoustic instruments',lyrics:'Reviewed words',seed:51,vocal_db:0,backing_db:0,vocalsAudio:`studio-arrange-${id}-vocals.mp3`,backingAudio:`studio-arrange-${id}-backing.mp3`};
  for(const model of models){
    const graph=buildArrangementWorkflow({...settings,model:model.id},id);
    assert.equal(graph['1'].inputs.unet_name,model.unet);
    assert.equal(graph['2'].inputs.clip_name2,model.encoder);
    const sampler=Object.values(graph).find(node=>node.class_type==='KSampler');
    assert.equal(sampler.inputs.steps,model.id==='ace-step-1.5'?16:model.steps);
    assert.equal(sampler.inputs.cfg,model.cfg);
    assert.equal(sampler.inputs.denoise,.35);
    assert.equal(graph[sampler.inputs.latent_image[0]].class_type,'VAEEncodeAudio');
    const text=Object.values(graph).find(node=>node.class_type==='PhotoStudioCoverText');
    assert.equal(text.inputs.lyrics,settings.lyrics);assert.equal(text.inputs.language,'vi');
    assert.ok(!Object.values(graph).some(node=>node.class_type==='PhotoStudioArrangementMix'));
  }
  assert.deepEqual(buildArrangementWorkflow(settings,id),buildArrangementWorkflow({...settings,model:'ace-step-1.5'},id));
  assert.throws(()=>buildArrangementWorkflow({...settings,model:'bad'},id),{status:422});
});
