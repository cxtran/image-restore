// These graphs invoke the user's explicitly selected, installed audio models.
// Reference: Comfy-Org/workflow_templates audio_ace_step_1_5_split.json.
const definitions = [
  { id: 'ace-step-1.5', name: 'ACE-Step 1.5 Turbo', kinds: ['song', 'instrumental'], max_seconds: 600 },
  { id: 'stable-audio-open', name: 'Stable Audio Open 1.0', kinds: ['effect', 'ambience'], max_seconds: 47 }
];
const languages = [...Object.keys(require('./audioLanguages').audioLanguages), 'unknown'];
const keys = ['C major','D major','E major','F major','G major','A major','B major','C minor','D minor','E minor','F minor','G minor','A minor','B minor'];
function installedAudioModels(nodes) {
  const has = (...names) => names.every(name => nodes[name]);
  const lists = (node, field) => nodes[node]?.input?.required?.[field]?.[0] || [];
  return definitions.filter(model => {
    if (!has('KSampler', 'VAEDecodeAudio', 'SaveAudioMP3')) return false;
    if (model.id === 'ace-step-1.5') return has('TextEncodeAceStepAudio1.5', 'EmptyAceStep1.5LatentAudio', 'ConditioningZeroOut', 'ModelSamplingAuraFlow') &&
      lists('UNETLoader','unet_name').includes('acestep_v1.5_turbo.safetensors') &&
      ['qwen_0.6b_ace15.safetensors','qwen_1.7b_ace15.safetensors'].every(name => lists('DualCLIPLoader','clip_name1').includes(name)) &&
      lists('VAELoader','vae_name').includes('ace_1.5_vae.safetensors');
    return has('CLIPTextEncode','ConditioningStableAudio','EmptyLatentAudio') &&
      lists('CheckpointLoaderSimple','ckpt_name').includes('stable-audio-open-1.0.safetensors') &&
      lists('CLIPLoader','clip_name').includes('t5-base.safetensors');
  });
}
function buildAudioWorkflow(settings, id) {
  const { prompt, lyrics, seconds, seed, kind, bpm, language, key } = settings;
  const voice = require('./vocalStyle').vocalInstructions(settings);
  const songPrompt = settings.duration_mode === 'auto' ? `${prompt}\nSing every supplied lyric line in order, including repeated sections. Pace the singing across the requested duration; do not skip lines or end before the lyrics are complete.` : prompt;
  const node = (class_type, inputs) => ({ class_type, inputs });
  if (!/^[a-f0-9-]{36}$/i.test(id)) throw new Error('Invalid audio job ID');
  let graph;
  if (settings.model === 'ace-step-1.5') {
    graph = {
      '1': node('UNETLoader', { unet_name: 'acestep_v1.5_turbo.safetensors', weight_dtype: 'default' }),
      '2': node('DualCLIPLoader', { clip_name1: 'qwen_0.6b_ace15.safetensors', clip_name2: 'qwen_1.7b_ace15.safetensors', type: 'ace', device: 'default' }),
      '3': node('VAELoader', { vae_name: 'ace_1.5_vae.safetensors' }),
      '4': node('TextEncodeAceStepAudio1.5', { clip: ['2',0], tags: kind === 'instrumental' ? `${prompt}, instrumental, no vocals` : voice ? `${songPrompt}\nVocal style: ${voice}.` : songPrompt,
        lyrics: kind === 'instrumental' ? '[Instrumental]' : lyrics, seed, bpm, duration: seconds, timesignature: '4', language: kind === 'instrumental' ? 'unknown' : language,
        keyscale: key, generate_audio_codes: true, cfg_scale: 2, temperature: 0.85, top_p: 0.9, top_k: 0, min_p: 0 }),
      '5': node('ConditioningZeroOut', { conditioning: ['4',0] }),
      '6': node('EmptyAceStep1.5LatentAudio', { seconds, batch_size: 1 }),
      '7': node('ModelSamplingAuraFlow', { model: ['1',0], shift: 3 }),
      '8': node('KSampler', { model: ['7',0], seed, steps: 8, cfg: 1, sampler_name: 'euler', scheduler: 'simple', positive: ['4',0], negative: ['5',0], latent_image: ['6',0], denoise: 1 })
    };
  } else if (settings.model === 'stable-audio-open') {
    graph = {
      '1': node('CheckpointLoaderSimple', { ckpt_name: 'stable-audio-open-1.0.safetensors' }),
      '2': node('CLIPLoader', { clip_name: 't5-base.safetensors', type: 'stable_audio', device: 'default' }),
      '4': node('CLIPTextEncode', { clip: ['2',0], text: prompt }),
      '5': node('CLIPTextEncode', { clip: ['2',0], text: 'music, speech, singing, distortion, low quality' }),
      '6': node('EmptyLatentAudio', { seconds, batch_size: 1 }),
      '7': node('ConditioningStableAudio', { positive: ['4',0], negative: ['5',0], seconds_start: 0, seconds_total: seconds }),
      '8': node('KSampler', { model: ['1',0], seed, steps: 50, cfg: 7, sampler_name: 'dpmpp_3m_sde', scheduler: 'exponential', positive: ['7',0], negative: ['7',1], latent_image: ['6',0], denoise: 1 })
    };
  } else throw new Error('Unsupported audio model');
  if(settings.referenceAudio){
    if(kind!=='song'||settings.model!=='ace-step-1.5'||!/^studio-voice-[a-f0-9-]{36}\.wav$/.test(settings.referenceAudio))throw new Error('Invalid voice reference');
    graph['11']=node('LoadAudio',{audio:settings.referenceAudio});
    graph['12']=node('VAEEncodeAudio',{audio:['11',0],vae:['3',0]});
    graph['13']=node('ReferenceTimbreAudio',{conditioning:['4',0],latent:['12',0]});
    graph['8'].inputs.positive=['13',0];
    graph['4'].inputs.generate_audio_codes=false;
  }
  graph['9'] = node('VAEDecodeAudio', { samples: ['8',0], vae: [settings.model === 'ace-step-1.5' ? '3' : '1', settings.model === 'ace-step-1.5' ? 0 : 2] });
  graph['10'] = node('SaveAudioMP3', { audio: ['9',0], filename_prefix: `audio/studio-${id}`, quality: '320k' });
  return graph;
}
module.exports = { definitions, languages, keys, installedAudioModels, buildAudioWorkflow };
