// Model-specific schedules from the official ComfyUI ACE-Step templates.
const models = [
  {id:'ace-step-1.5',name:'ACE-Step 1.5 Turbo · original',unet:'acestep_v1.5_turbo.safetensors',encoder:'qwen_1.7b_ace15.safetensors',steps:8,cfg:1,description:'The existing lightweight cover engine. Melody, lyrics and pronunciation may vary.'},
  {id:'ace-step-1.5-xl-turbo',name:'ACE-Step 1.5 XL Turbo · fast',unet:'acestep_v1.5_xl_turbo_bf16.safetensors',encoder:'qwen_4b_ace15.safetensors',steps:8,cfg:1,description:'Larger XL engine with an eight-step schedule. Try a short source clip first; Vietnamese pronunciation and speed are not yet benchmarked on this server.'},
  {id:'ace-step-1.5-xl-sft',name:'ACE-Step 1.5 XL SFT · quality',unet:'acestep_v1.5_xl_sft_bf16.safetensors',encoder:'qwen_4b_ace15.safetensors',steps:50,cfg:7,description:'Quality-oriented XL engine with 50 steps and guidance. Slower than Turbo; improved Vietnamese pronunciation is not guaranteed.'}
];
function modelFor(id='ace-step-1.5') {
  const model=models.find(item=>item.id===id);
  if(!model)throw Object.assign(new Error('Choose a supported cover engine.'),{status:422});
  return model;
}
function installedModels(nodes) {
  const options=(type,field)=>{const value=nodes[type]?.input?.required?.[field];return Array.isArray(value?.[0])?value[0]:value?.[1]?.options||[];};
  const has=(type,field,name)=>options(type,field).includes(name);
  return models.filter(model=>['KSampler','TextEncodeAceStepAudio1.5','EmptyAceStep1.5LatentAudio','ConditioningZeroOut','ModelSamplingAuraFlow','VAEDecodeAudio','SaveAudioMP3'].every(type=>nodes[type])&&
    has('UNETLoader','unet_name',model.unet)&&has('DualCLIPLoader','clip_name1','qwen_0.6b_ace15.safetensors')&&
    has('DualCLIPLoader',nodes.DualCLIPLoader?.input?.required?.clip_name2?'clip_name2':'clip_name1',model.encoder)&&has('VAELoader','vae_name','ace_1.5_vae.safetensors'));
}
module.exports={models,modelFor,installedModels};
